<?php
/**
 * Surgical content replacement, with an exact copy saved first as the undo.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Uses stored candidates only; unmatched items cannot be chosen. */
final class Migration_Swap {
	/**
	 * Apply a reviewed post report, returning the report with its revision link.
	 *
	 * @param Connection          $connection Connection.
	 * @param array<string,mixed> $report     Stored post report.
	 * @param array<int,string>   $choices    Embed number to candidate episode UUID.
	 * @param string[]|null       $post_types The post types the reviewed run covers. The engine
	 *                                        passes the run's stored list; null means the types
	 *                                        Migrate covers now.
	 * @return array<string,mixed>|\WP_Error
	 */
	public static function apply( Connection $connection, array $report, array $choices = array(), ?array $post_types = null ) {
		$post = Migration_Scanner::fresh( $report['post_id'] );
		// A post type that is no longer registered has no capabilities to check: it is refused
		// below as unavailable, without asking WordPress to map `edit_post` for it.
		$registered = $post && post_type_exists( $post->post_type );
		if ( ! current_user_can( 'manage_options' ) || ( ( ! $post || $registered ) && ! current_user_can( 'edit_post', $report['post_id'] ) ) ) {
			return new \WP_Error( 'showfm_forbidden', __( 'Use a site administrator who can edit this post.', 'showfm' ) );
		}
		if ( ! $connection->is_connected() ) {
			return new \WP_Error( 'showfm_not_connected', __( 'Connect this site to show.fm before migrating embeds.', 'showfm' ) );
		}
		// A type the dry run never reviewed is out of reach, and so is one whose plugin has
		// gone: its save hooks went with it.
		$post_types = null === $post_types ? Migration_Post_Types::covered() : $post_types;
		if ( ! $post || 'publish' !== $post->post_status || ! in_array( $post->post_type, $post_types, true ) || ! $registered ) {
			return new \WP_Error( 'showfm_post_unavailable', __( 'This post is no longer published, or its post type isn’t one this scan covered. It wasn’t changed.', 'showfm' ) );
		}
		if ( ! $choices && isset( $report['applied_hash'] ) && hash_equals( $report['applied_hash'], Migration_Scanner::hash( $post ) ) ) {
			return $report;
		}
		if ( 'scanned' !== $report['status'] || ! isset( $report['evidence'] ) ) {
			return new \WP_Error( 'showfm_unsafe_report', __( 'This post has no safe, reviewed embed ranges. Start a new scan.', 'showfm' ) );
		}
		// The swap this report describes may already be in the post: a save callback failed,
		// or the request ran out of time, after the write and before the report was stored.
		// The post was changed, so the report says so, and its Undo is offered. The save
		// callbacks are not run a second time: one of them is what stopped the first run.
		$written = Migration_Undo::written( $post, (string) $report['hash'] );
		if ( null !== $written ) {
			$report['applied_hash'] = Migration_Scanner::hash( $post );
			return self::finished( $report, $post, $written, __( 'This post was changed, but the request stopped before other plugins had finished saving it. Check the post.', 'showfm' ) );
		}
		// Since this version a player that exists only as post metadata records where its block
		// goes. A report saved before that can't be checked against the post, whatever it holds.
		foreach ( $report['evidence'] as $found ) {
			if ( is_array( $found ) && 'content' !== ( $found['source'] ?? 'content' ) && ! isset( $found['placement'] ) ) {
				return new \WP_Error( 'showfm_stale_report', __( 'This report was saved by an earlier version of the plugin, so it can’t be used for this post. Start a new scan.', 'showfm' ) );
			}
		}
		if ( ! self::unchanged( $post, $report ) ) {
			return new \WP_Error( 'showfm_stale_report', __( 'The post or source player changed after scanning. Start a new scan.', 'showfm' ) );
		}
		$occupied = array();
		foreach ( $report['items'] as $index => $item ) {
			if ( ! isset( $report['evidence'][ $index ] ) || ! is_array( $report['evidence'][ $index ] ) ) {
				return new \WP_Error( 'showfm_unsafe_report', __( 'This embed has no matching scan evidence. Start a new scan.', 'showfm' ) );
			}
			if ( $item['offset'] < 0 || $item['length'] < 0 || $item['offset'] + $item['length'] > strlen( $post->post_content ) || ! hash_equals( $item['range_hash'], hash( 'sha256', substr( $post->post_content, $item['offset'], $item['length'] ) ) ) || Migration_Tokens::overlap( $item, $occupied ) || ! empty( $item['range_ambiguous'] ) ) {
				return new \WP_Error( 'showfm_unsafe_ranges', __( 'The embed ranges overlap or changed. This post needs manual review.', 'showfm' ) );
			}
			$occupied[] = $item;
		}
		$replacements = array();
		foreach ( $report['items'] as $index => $item ) {
			$episode = null;
			if ( 'matched' === $item['status'] ) {
				$episode = $item['candidates'][0];
			} elseif ( 'ambiguous' === $item['status'] && isset( $choices[ $item['embed'] ] ) ) {
				foreach ( $item['candidates'] as $candidate ) {
					if ( $choices[ $item['embed'] ] === $candidate['id'] ) {
						$episode = $candidate;
					}
				}
			}
			if ( isset( $choices[ $item['embed'] ] ) && ( 'ambiguous' !== $item['status'] || null === $episode ) ) {
				return new \WP_Error( 'showfm_invalid_choice', __( 'Choose an episode from this ambiguous embed\'s candidates.', 'showfm' ) );
			}
			unset( $choices[ $item['embed'] ] );
			if ( null !== $episode ) {
				if ( '' === Attributes::uuid( $episode['id'] ) || '' === Attributes::uuid( $episode['podcast_id'] ) ) {
					return new \WP_Error( 'showfm_invalid_episode', __( 'The episode identifiers are invalid. Start a new scan.', 'showfm' ) );
				}
				$item['block'] = get_comment_delimited_block_content(
					'showfm/player',
					array(
						'episode'  => $episode['id'],
						'podcast'  => $episode['podcast_id'],
						'snapshot' => Attributes::snapshot(
							array(
								'title'             => $episode['title'],
								'legacyHost'        => $item['host'],
								'legacyAudioSha256' => Migration_Url::fingerprint( Migration_Url::normalise( $item['audio_url'] ?? null ) ),
							)
						),
					),
					''
				);
				// Keep the Player editable and caption fragments out of Classic blocks.
				$evidence = $report['evidence'][ $index ];
				if ( isset( $evidence['prefix'], $evidence['suffix'] ) ) {
					$item['block'] = get_comment_delimited_block_content( 'core/html', array(), $evidence['prefix'] )
						. $item['block']
						. get_comment_delimited_block_content( 'core/html', array(), $evidence['suffix'] );
				}
				$replacements[] = $item;
			}
		}
		if ( $choices ) {
			return new \WP_Error( 'showfm_invalid_choice', __( 'The chosen embed does not exist in this report.', 'showfm' ) );
		}
		if ( ! $replacements ) {
			return $report;
		}
		$content = $post->post_content;
		// From the end backwards, so earlier offsets stay true. Where a metadata-only player
		// shares offset zero with a player in the content, the content's range goes first.
		usort(
			$replacements,
			static function ( $a, $b ) {
				return array( $b['offset'], $b['length'], $b['embed'] ) <=> array( $a['offset'], $a['length'], $a['embed'] );
			}
		);
		foreach ( $replacements as $replacement ) {
			$block = $replacement['block'];
			if ( 0 === $replacement['length'] ) {
				// A metadata-only player goes where the old plugin showed its own.
				$block = 'above' === ( $replacement['placement'] ?? 'below' ) ? $block . "\n\n" : "\n\n" . $block;
			}
			$content = substr_replace( $content, $block, $replacement['offset'], $replacement['length'] );
		}
		// Force a byte-exact pre-edit revision, even if core's whitespace comparison sees no change.
		$original = static function ( $data ) use ( $post ) {
			if ( 'revision' === $data['post_type'] && (int) $data['post_parent'] === $post->ID ) {
				$data['post_content'] = wp_slash( $post->post_content );
			}
			return $data;
		};
		add_filter( 'wp_insert_post_data', $original, PHP_INT_MAX );
		try {
			$revision = _wp_put_post_revision( $post );
		} finally {
			remove_filter( 'wp_insert_post_data', $original, PHP_INT_MAX );
		}
		if ( is_wp_error( $revision ) || ! $revision ) {
			return new \WP_Error( 'showfm_revision_failed', __( 'Could not save a copy of the post to undo to. The post has not been changed.', 'showfm' ) );
		}
		// Where WordPress keeps no revisions, nothing would ever show or prune a copy left
		// behind by a refused swap, so it goes when the swap doesn't happen.
		$visible = wp_revisions_enabled( $post );
		$discard = static function () use ( $revision, $visible ): void {
			if ( ! $visible ) {
				wp_delete_post_revision( $revision );
			}
		};
		$fresh   = Migration_Scanner::fresh( $post->ID );
		if ( ! $fresh || ! self::unchanged( $fresh, $report ) ) {
			$discard();
			return new \WP_Error( 'showfm_stale_report', __( 'The post or source player changed during migration. Start a new scan.', 'showfm' ) );
		}
		// Written before the post, so a swapped post always has its undo record.
		$undo_row = Migration_Undo::record( $post, (int) $revision, $content, (string) $report['hash'], array_column( $replacements, 'embed' ) );
		if ( null === $undo_row ) {
			$discard();
			return new \WP_Error( 'showfm_revision_failed', __( 'Could not save a copy of the post to undo to. The post has not been changed.', 'showfm' ) );
		}
		global $wpdb;
		// Atomic comparison at the write, not a cached read followed by an unconditional update.
        // phpcs:ignore WordPress.DB.DirectDatabaseQuery -- Compare-and-swap protects concurrent editor writes; caches are cleaned below.
		$changed = $wpdb->query( $wpdb->prepare( "UPDATE {$wpdb->posts} SET post_content = %s, post_modified = %s, post_modified_gmt = %s WHERE ID = %d AND BINARY post_content = BINARY %s AND BINARY post_title = BINARY %s AND BINARY post_excerpt = BINARY %s AND post_status = %s AND post_date_gmt = %s AND post_modified_gmt = %s", $content, current_time( 'mysql' ), current_time( 'mysql', true ), $post->ID, $post->post_content, $post->post_title, $post->post_excerpt, $post->post_status, $post->post_date_gmt, $post->post_modified_gmt ) );
		if ( 1 !== $changed ) {
			Migration_Undo::forget( $undo_row );
			$discard();
			return new \WP_Error( 'showfm_stale_report', __( 'The post changed at write time. The migration was refused.', 'showfm' ) );
		}
		clean_post_cache( $post->ID );
		$updated = Migration_Scanner::fresh( $post->ID );
		// Core and third-party save callbacks may prune revisions while notifying integrations;
		// Migration_Undo::keep() holds the copy back, because its record is already written.
		if ( $updated ) {
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'post_updated', $post->ID, $updated, $post );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( "save_post_{$post->post_type}", $post->ID, $updated, true );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'save_post', $post->ID, $updated, true );
			// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Core post-update notifications after the atomic write.
			do_action( 'wp_insert_post', $post->ID, $updated, true );
			$report['applied_hash'] = Migration_Scanner::hash( $updated );
		}
		return self::finished( $report, $post, $undo_row );
	}

	/**
	 * The report of a post the swap has changed. It is `swapped` whatever happened after the
	 * write, because the post was changed. Where the saved copy has gone or been altered by
	 * another save callback, the post can't be changed back: the record goes, so no Undo is
	 * offered, and the report carries a warning that says so.
	 *
	 * @param array<string,mixed>                                   $report  Report.
	 * @param \WP_Post                                              $post    The post.
	 * @param array{id:int,revision:int,before:string,embeds:int[]} $row     The swap's undo record.
	 * @param string                                                $warning What the admin should know, if anything.
	 * @return array<string,mixed>
	 */
	private static function finished( array $report, \WP_Post $post, array $row, string $warning = '' ): array {
		$report['revision_id']  = $row['revision'];
		$report['revision_url'] = '';
		if ( ! Migration_Undo::intact( $post->ID, $row ) ) {
			Migration_Undo::forget( $row );
			$report['revision_id'] = 0;
			$warning               = __( 'This post was changed, but another plugin removed or altered the copy saved before the swap, so it can’t be changed back from here. Review the post.', 'showfm' );
		} elseif ( wp_revisions_enabled( $post ) ) {
			// WordPress opens its revision screen only where revisions are on for this post.
			// The plugin's own Undo (see Migration_Undo) works everywhere.
			$report['revision_url'] = admin_url( 'revision.php?revision=' . $row['revision'] );
		}
		$report['status']  = 'swapped';
		$report['swapped'] = $row['embeds'];
		unset( $report['warning'] );
		if ( '' !== $warning ) {
			$report['warning'] = $warning;
		}
		return $report;
	}

	/**
	 * Compare the complete evidence, including fields that have disappeared.
	 *
	 * @param \WP_Post            $post Fresh database row.
	 * @param array<string,mixed> $report Original report.
	 */
	private static function unchanged( \WP_Post $post, array $report ): bool {
		return hash_equals( $report['hash'], Migration_Scanner::hash( $post ) ) && Migration_Detectors::detect( $post ) === $report['evidence'];
	}
}
