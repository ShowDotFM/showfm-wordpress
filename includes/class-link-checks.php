<?php
/**
 * Keeps WordPress's link checks to the links an author wrote.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * When a post is published, or saved while published, WordPress reads its content for
 * addresses and checks each one: it asks for the address's headers to see whether it is an
 * audio or video file (and stores it on the post as an `enclosure`, which the feed prints),
 * and, with pingbacks on, asks the address whether it takes pingbacks.
 *
 * WordPress reads the whole content, block comments included. A show.fm block saves the
 * addresses it falls back on in its comment, so WordPress read those too. A block that
 * saves an episode's page and its audio file side by side was read as one address, made of
 * both with the comment's punctuation between them. WordPress asked the show's host for
 * that, and stored it as an `enclosure` because it ends like an audio file.
 *
 * This class takes the addresses that come from the plugin's own blocks and shortcodes out
 * of both checks, and removes the `enclosure` entries WordPress stored for them before. A
 * link the author wrote elsewhere in the post is still WordPress's to check, also when it
 * is the same address as a block's. Saved content is never changed.
 */
final class Link_Checks {

	/** WP-Cron hook that removes stored entries from existing posts, some rows at a time. */
	const CLEANUP_HOOK = 'showfm_enclosure_cleanup';

	/**
	 * Option holding how far that has got: the id of the last `enclosure` row looked at,
	 * or "done". While it is absent the site has not been looked at yet.
	 */
	const CLEANUP_OPTION = 'showfm_enclosure_cleanup';

	/** What the option holds once every row has been looked at. */
	const DONE = 'done';

	/** How many `enclosure` rows one run looks at. */
	const ROWS_PER_RUN = 200;

	/** Seconds between one run and the next. */
	const PAUSE = 60;

	/**
	 * An opening or self-closing comment of one of the plugin's blocks, with its attributes:
	 * from the first brace to the last one before the comment's end. A comment ends at its
	 * first `-->`, and the editor never saves one inside a block's attributes (it writes two
	 * hyphens as `\u002d\u002d`). So a comment changed by hand, whose attributes are not
	 * closed where it ends or have `-->` inside them, is not taken for one of the plugin's:
	 * WordPress checks what it reads there, and what follows it is never taken along.
	 */
	const BLOCK_COMMENT = '~<!--\s+wp:showfm/[a-z][a-z0-9_-]*\s+(?:\{(?:[^}-]++|-(?!->)|\}(?!\s+/?-->))*+\}\s+)?/?-->~s';

	/**
	 * Registers the hooks.
	 */
	public static function register(): void {
		add_action( 'pre_ping', array( self::class, 'pings' ), 10, 3 );
		add_filter( 'enclosure_links', array( self::class, 'enclosures' ), 10, 2 );
		add_action( 'wp_after_insert_post', array( self::class, 'post_saved' ), 10, 1 );
		add_action( 'init', array( self::class, 'schedule' ) );
		add_action( self::CLEANUP_HOOK, array( self::class, 'scheduled_run' ), 10, 0 );
	}

	/**
	 * The addresses WordPress reads from a post's content only because of the plugin's own
	 * blocks and shortcodes: what its link finder reads from the whole content, less what it
	 * reads once those blocks' comments and those shortcodes are taken away. An address that
	 * is also written elsewhere in the content is therefore not in the list.
	 *
	 * @param string $content Post content.
	 * @return string[]
	 */
	public static function own( string $content ): array {
		if ( false === strpos( $content, 'wp:showfm/' ) && false === strpos( $content, '[showfm' ) ) {
			return array();
		}
		$rest = self::without_own_markup( $content );
		if ( null === $rest || $rest === $content ) {
			return array();
		}
		return array_values( array_diff( wp_extract_urls( $content ), wp_extract_urls( $rest ) ) );
	}

	/**
	 * `pre_ping`: the links WordPress is about to ask about pingbacks, less the plugin's own.
	 *
	 * @param mixed $links   Links found in the post, by reference.
	 * @param mixed $pung    Links already pinged, by reference. Not changed.
	 * @param mixed $post_id Post id.
	 */
	public static function pings( &$links, &$pung, $post_id ): void {
		$links = self::enclosures( $links, $post_id );
	}

	/**
	 * `enclosure_links`: the links WordPress is about to ask for their headers, less the
	 * plugin's own.
	 *
	 * @param mixed $links   Links found in the post.
	 * @param mixed $post_id Post id.
	 * @return mixed
	 */
	public static function enclosures( $links, $post_id ) {
		if ( ! is_array( $links ) || array() === $links ) {
			return $links;
		}
		$own = self::own_of( $post_id );
		return array() === $own ? $links : array_values( array_diff( $links, $own ) );
	}

	/**
	 * `wp_after_insert_post`: removes the entries WordPress stored for this post's blocks.
	 *
	 * @param mixed $post_id Post id.
	 */
	public static function post_saved( $post_id ): void {
		if ( is_numeric( $post_id ) && ! wp_is_post_revision( (int) $post_id ) ) {
			self::clean( (int) $post_id );
		}
	}

	/**
	 * Removes a post's `enclosure` entries that WordPress stored for the plugin's blocks,
	 * and no other. Returns how many it removed.
	 *
	 * @param int $post_id Post id.
	 */
	public static function clean( int $post_id ): int {
		$entries = get_post_meta( $post_id, 'enclosure', false );
		$entries = array_filter( is_array( $entries ) ? $entries : array(), 'is_string' );
		if ( array() === array_filter( $entries, array( self::class, 'could_be_stored_for_a_block' ) ) ) {
			return 0;
		}
		$own = self::own_of( $post_id );
		if ( array() === $own ) {
			return 0;
		}

		// Each entry is removed by its own row, as the scheduled run removes one.
		$removed = 0;
		foreach ( self::rows_of( $post_id ) as $row ) {
			if ( self::stored_for_a_block( (string) $row->meta_value, $own ) && delete_metadata_by_mid( 'post', (int) $row->meta_id ) ) {
				++$removed;
			}
		}
		return $removed;
	}

	/**
	 * Whether an `enclosure` entry is one WordPress stored for one of the post's blocks. Two
	 * things must both hold. Its address, the entry's first line, has a double quote in it:
	 * no single address has one, and the address WordPress made of a block's two has. And
	 * that address is, character for character, one that WordPress reads from this post
	 * only because of the plugin's blocks, as WordPress stores it: without its fragment, and
	 * without the backslashes a block comment writes in an address (before a slash, or in
	 * `\u0026` for an ampersand), which WordPress read as part of the address and dropped
	 * when it stored the entry. Anything else is left: an entry another plugin or the author
	 * put there, and an entry whose block is no longer in the post.
	 *
	 * @param string   $entry An `enclosure` value: address, length and type on three lines.
	 * @param string[] $own   What own() gives for the post's content.
	 */
	public static function stored_for_a_block( string $entry, array $own ): bool {
		if ( ! self::could_be_stored_for_a_block( $entry ) ) {
			return false;
		}
		$address = self::address( $entry );
		foreach ( $own as $read ) {
			$kept = strip_fragment_from_url( $read );
			if ( in_array( $address, array( $read, $kept, stripslashes( $read ), stripslashes( $kept ) ), true ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * `init`: has WP-Cron look at the site's stored entries, once. The first time, one
	 * query looks for a row that could be one to remove: a site with none is done there and
	 * then, and nothing is scheduled for it.
	 */
	public static function schedule(): void {
		$state = get_option( self::CLEANUP_OPTION );
		if ( self::DONE === $state || wp_installing() ) {
			return;
		}
		if ( false === $state ) {
			if ( array() === self::rows( 0, 1 ) ) {
				update_option( self::CLEANUP_OPTION, self::DONE, true );
				return;
			}
			update_option( self::CLEANUP_OPTION, 0, true );
		}
		if ( ! wp_next_scheduled( self::CLEANUP_HOOK ) ) {
			wp_schedule_single_event( time(), self::CLEANUP_HOOK );
		}
	}

	/**
	 * WP-Cron callback.
	 */
	public static function scheduled_run(): void {
		self::run();
	}

	/**
	 * Looks at the next rows, removes those stored for a block, notes how
	 * far it got and, while rows remain, asks to be run again. Returns how many it removed.
	 * Running it again, or twice at once, removes nothing more: a row is removed by its id.
	 */
	public static function run(): int {
		$state = get_option( self::CLEANUP_OPTION, 0 );
		if ( self::DONE === $state ) {
			return 0;
		}
		$after = is_numeric( $state ) ? max( 0, (int) $state ) : 0;
		$rows  = self::rows( $after, self::ROWS_PER_RUN );

		$removed = 0;
		foreach ( $rows as $row ) {
			$after = (int) $row->meta_id;
			$entry = (string) $row->meta_value;
			if ( self::could_be_stored_for_a_block( $entry ) && self::stored_for_a_block( $entry, self::own_of( (int) $row->post_id ) ) && delete_metadata_by_mid( 'post', $after ) ) {
				++$removed;
			}
		}

		if ( count( $rows ) < self::ROWS_PER_RUN ) {
			update_option( self::CLEANUP_OPTION, self::DONE, true );
			return $removed;
		}
		update_option( self::CLEANUP_OPTION, $after, true );
		if ( ! wp_next_scheduled( self::CLEANUP_HOOK ) ) {
			wp_schedule_single_event( time() + self::PAUSE, self::CLEANUP_HOOK );
		}
		return $removed;
	}

	/**
	 * The next `enclosure` rows that could be ones to remove: those with a double quote
	 * somewhere in them, by row id, so that a run never looks at the rows of the run before.
	 *
	 * @param int $after Id of the last row looked at.
	 * @param int $limit How many rows at most.
	 * @return object[]
	 */
	private static function rows( int $after, int $limit ): array {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Read once per run, by row id; the metadata API cannot page through one key's rows.
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT meta_id, post_id, meta_value FROM {$wpdb->postmeta} WHERE meta_key = 'enclosure' AND meta_id > %d AND meta_value LIKE %s ORDER BY meta_id ASC LIMIT %d",
				$after,
				'%' . $wpdb->esc_like( '"' ) . '%',
				$limit
			)
		);
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * One post's `enclosure` rows that could be ones to remove, by row id.
	 *
	 * @param int $post_id Post id.
	 * @return object[]
	 */
	private static function rows_of( int $post_id ): array {
		global $wpdb;

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- Read only for a post that has such an entry, for the rows' ids; the metadata API gives the values without them.
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				"SELECT meta_id, post_id, meta_value FROM {$wpdb->postmeta} WHERE post_id = %d AND meta_key = 'enclosure' AND meta_value LIKE %s ORDER BY meta_id ASC",
				$post_id,
				'%' . $wpdb->esc_like( '"' ) . '%'
			)
		);
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * What own() gives for a post, or nothing when there is no such post.
	 *
	 * @param mixed $post_id Post id.
	 * @return string[]
	 */
	private static function own_of( $post_id ): array {
		$post = is_numeric( $post_id ) ? get_post( (int) $post_id ) : null;
		return $post instanceof \WP_Post ? self::own( $post->post_content ) : array();
	}

	/**
	 * The address of an `enclosure` entry: its first line, as stored.
	 *
	 * @param string $entry Entry.
	 */
	private static function address( string $entry ): string {
		return explode( "\n", $entry, 2 )[0];
	}

	/**
	 * Whether an entry's address has a double quote in it, so is not one address.
	 *
	 * @param string $entry Entry.
	 */
	private static function could_be_stored_for_a_block( string $entry ): bool {
		return false !== strpos( self::address( $entry ), '"' );
	}

	/**
	 * Content with the plugin's block comments and shortcodes taken away, or null when it
	 * could not be worked out (and then nothing is treated as the plugin's own).
	 *
	 * @param string $content Post content.
	 */
	private static function without_own_markup( string $content ): ?string {
		$content = preg_replace( self::BLOCK_COMMENT, ' ', $content );
		if ( null === $content || false === strpos( $content, '[showfm' ) ) {
			return $content;
		}
		return preg_replace_callback(
			'/' . get_shortcode_regex( array( 'showfm' ) ) . '/',
			static function ( array $found ): string {
				// [[showfm …]] is the shortcode written out for a reader, not used: it stays.
				if ( '[' === $found[1] && ']' === $found[6] ) {
					return $found[0];
				}
				// What stands between an opening and a closing tag is the author's.
				return ' ' . $found[5] . ' ';
			},
			$content
		);
	}
}
