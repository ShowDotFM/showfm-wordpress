<?php
/**
 * The plugin's own undo for a swapped post.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Puts a swapped post back exactly as it was, on any post type.
 *
 * The saved copy is the revision row the swap writes with `_wp_put_post_revision()`. That
 * call doesn't need the post type to support revisions, and WordPress neither prunes nor
 * shows such a row where revisions are off, so its own revision screen can't be the undo
 * there. Each swap also adds one private post meta row (`META`) naming the copy and holding
 * SHA-256 hashes of the content before and after the swap.
 *
 * Undo restores the copy only while the post still holds exactly what the swap wrote. An
 * edit since then is never overwritten: Undo refuses and says so. The record belongs to the
 * post, not to a scan, so Undo still works after a new scan has replaced the report. Two
 * swaps of one post undo one at a time, latest first.
 */
final class Migration_Undo {

	/** Post meta: one row per swap that can still be undone. Removed on uninstall. */
	const META = '_showfm_migrate_undo';

	/**
	 * Records the saved copy and the content the swap is about to write. Call it before the
	 * write, so a swapped post always has its record. Rows from earlier swaps are kept only
	 * while the post still holds what they wrote; one that can no longer be undone goes, and
	 * so does its copy where WordPress would never show it.
	 *
	 * @param \WP_Post $post     The post as it is now, before the swap.
	 * @param int      $revision The revision row holding the exact copy.
	 * @param string   $content  The content the swap will write.
	 * @return array{id:int,revision:int,before:string,after:string}|null Null when it couldn't be saved.
	 */
	public static function record( \WP_Post $post, int $revision, string $content ): ?array {
		$before = hash( 'sha256', $post->post_content );
		foreach ( self::rows( $post->ID ) as $row ) {
			if ( ! hash_equals( $row['after'], $before ) ) {
				self::forget( $row );
				self::discard( $post, $row['revision'] );
			}
		}
		$id = add_post_meta(
			$post->ID,
			self::META,
			array(
				'revision' => $revision,
				'before'   => $before,
				'after'    => hash( 'sha256', $content ),
			)
		);
		if ( ! $id ) {
			return null;
		}
		return array(
			'id'       => (int) $id,
			'revision' => $revision,
			'before'   => $before,
			'after'    => hash( 'sha256', $content ),
		);
	}

	/**
	 * Removes one record.
	 *
	 * @param array{id:int,revision:int,before:string,after:string} $row Record.
	 */
	public static function forget( array $row ): void {
		delete_metadata_by_mid( 'post', $row['id'] );
	}

	/**
	 * Whether a post has a record, so the Migrate tab can offer Undo. Undo itself checks
	 * the content and the copy.
	 *
	 * @param int $post_id Post ID.
	 */
	public static function has( int $post_id ): bool {
		return array() !== self::rows( $post_id );
	}

	/**
	 * Restores the copy saved before the post's latest swap, byte for byte.
	 *
	 * The caller holds the per-site migration lock. A site administrator who can edit the
	 * post may undo; a connection to show.fm isn't needed.
	 *
	 * @param int $post_id Post ID.
	 * @return array{post_id:int,revision_id:int}|\WP_Error
	 */
	public static function restore( int $post_id ) {
		if ( ! current_user_can( 'manage_options' ) ) {
			return new \WP_Error( 'showfm_forbidden', __( 'Use a site administrator who can edit this post.', 'showfm' ) );
		}
		$post = Migration_Scanner::fresh( $post_id );
		if ( ! $post || 'revision' === $post->post_type || ! post_type_exists( $post->post_type ) ) {
			return new \WP_Error( 'showfm_undo_missing', __( 'This post no longer exists, or its post type is no longer registered, so it can’t be changed back.', 'showfm' ) );
		}
		if ( ! current_user_can( 'edit_post', $post_id ) ) {
			return new \WP_Error( 'showfm_forbidden', __( 'Use a site administrator who can edit this post.', 'showfm' ) );
		}
		$rows = self::rows( $post_id );
		if ( ! $rows ) {
			return new \WP_Error( 'showfm_undo_missing', __( 'This post has no copy saved by a swap, so there is nothing to undo.', 'showfm' ) );
		}
		$now = hash( 'sha256', $post->post_content );
		$row = null;
		foreach ( array_reverse( $rows ) as $candidate ) {
			if ( hash_equals( $candidate['after'], $now ) ) {
				$row = $candidate;
				break;
			}
		}
		if ( null === $row ) {
			return self::edited();
		}
		$copy = Migration_Scanner::fresh( $row['revision'] );
		if ( ! $copy || 'revision' !== $copy->post_type || $copy->post_parent !== $post_id || ! hash_equals( $row['before'], hash( 'sha256', $copy->post_content ) ) ) {
			return new \WP_Error( 'showfm_undo_missing', __( 'The copy saved before the swap no longer exists, so this post can’t be changed back. Nothing was changed.', 'showfm' ) );
		}
		global $wpdb;
		// The same compare-and-swap as the swap: an edit that lands now is never overwritten.
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- Compare-and-swap protects concurrent editor writes; caches are cleaned below.
		$changed = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->posts} SET post_content = %s, post_modified = %s, post_modified_gmt = %s WHERE ID = %d AND BINARY post_content = BINARY %s", $copy->post_content, current_time( 'mysql' ), current_time( 'mysql', true ), $post_id, $post->post_content ) );
		if ( 1 !== $changed ) {
			return self::edited();
		}
		self::forget( $row );
		clean_post_cache( $post_id );
		$updated = Migration_Scanner::fresh( $post_id );
		if ( $updated ) {
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'post_updated', $post_id, $updated, $post );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( "save_post_{$post->post_type}", $post_id, $updated, true );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'save_post', $post_id, $updated, true );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'wp_insert_post', $post_id, $updated, true );
		}
		// The post now holds the same bytes as the copy.
		self::discard( $post, $copy->ID );
		return array(
			'post_id'     => $post_id,
			'revision_id' => $copy->ID,
		);
	}

	/**
	 * Deletes a saved copy nothing can use any more, where WordPress keeps no revisions for
	 * the post: it would never show or prune the row. Elsewhere the copy is ordinary history
	 * and stays.
	 *
	 * @param \WP_Post $post     The post.
	 * @param int      $revision The copy's revision ID.
	 */
	private static function discard( \WP_Post $post, int $revision ): void {
		if ( wp_revisions_enabled( $post ) ) {
			return;
		}
		$copy = Migration_Scanner::fresh( $revision );
		if ( $copy && 'revision' === $copy->post_type && $copy->post_parent === $post->ID ) {
			wp_delete_post_revision( $copy->ID );
		}
	}

	/** The post no longer holds what the swap wrote. */
	private static function edited(): \WP_Error {
		return new \WP_Error( 'showfm_undo_edited', __( 'This post was edited after the swap, so undoing would overwrite that edit. It wasn’t changed.', 'showfm' ) );
	}

	/**
	 * A post's well-formed records, oldest first, read from the database.
	 *
	 * @param int $post_id Post ID.
	 * @return array<int,array{id:int,revision:int,before:string,after:string}>
	 */
	private static function rows( int $post_id ): array {
		global $wpdb;
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- An undo decision cannot trust cached metadata.
		$found = $wpdb->get_results( $wpdb->prepare( "SELECT meta_id, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = %s ORDER BY meta_id", $post_id, self::META ) );
		$rows  = array();
		foreach ( $found as $meta ) {
			$value = maybe_unserialize( $meta->meta_value );
			if ( is_array( $value ) && is_int( $value['revision'] ?? null ) && is_string( $value['before'] ?? null ) && is_string( $value['after'] ?? null ) ) {
				$rows[] = array(
					'id'       => (int) $meta->meta_id,
					'revision' => $value['revision'],
					'before'   => $value['before'],
					'after'    => $value['after'],
				);
			}
		}
		return $rows;
	}
}
