<?php
/**
 * Keep feed metadata while suppressing replaced automatic legacy players.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Undoing a swap undoes this behaviour too: no migration marker means no suppression. */
final class Migration_Legacy {
	/** Register local-only filters, without loading either legacy plugin. */
	public static function register(): void {
		add_filter( 'ssp_show_media_player_in_content', array( self::class, 'ssp' ), 10, 2 );
		add_filter( 'option_powerpress_general', array( self::class, 'powerpress' ) );
		// PowerPress runs on its defaults until its settings are first saved. WordPress then
		// has no stored option to filter, and asks this filter for the default instead.
		add_filter( 'default_option_powerpress_general', array( self::class, 'powerpress' ) );
	}

	/**
	 * Suppress SSP's automatic content player only for its migrated audio file.
	 *
	 * @param mixed $show Whether SSP would show a player.
	 * @param mixed $post Content post.
	 * @return mixed
	 */
	public static function ssp( $show, $post ) {
		try {
			return $post instanceof \WP_Post && self::replaced( $post, 'audio_file' ) ? false : $show;
		} catch ( \RuntimeException $error ) {
			return $show;
		}
	}

	/**
	 * Disable PowerPress's automatic content insertion for migrated enclosures only.
	 * Shortcodes, feeds, settings and unrelated posts keep their normal behaviour.
	 *
	 * @param mixed $settings PowerPress settings; or, where none are stored, the default the
	 *                        caller asked for, which is an array when PowerPress asks.
	 * @return mixed
	 */
	public static function powerpress( $settings ) {
		global $post;
		try {
			if ( is_array( $settings ) && doing_filter( 'the_content' ) && ! is_feed() && $post instanceof \WP_Post && self::replaced( $post, 'enclosure' ) ) {
				$settings['disable_appearance'] = 1;
			}
		} catch ( \RuntimeException $error ) {
			return $settings;
		}
		return $settings;
	}

	/**
	 * Where the old plugin is set to show its automatic player: `above` or `below` the
	 * content. The replacement block for a metadata-only player goes in the same place. Only
	 * the local option is read, and neither plugin needs to be active.
	 *
	 * - Seriously Simple Podcasting: `ss_podcasting_player_content_location` is `above` (its
	 *   default) or `below`.
	 * - PowerPress: `display_player` in `powerpress_general` is 1 for below (its default),
	 *   2 for above and 0 for no automatic player, which leaves the block at the end.
	 *
	 * @param string $host Legacy provider: `ssp` or `powerpress`.
	 */
	public static function placement( string $host ): string {
		if ( 'ssp' === $host ) {
			return 'below' === get_option( 'ss_podcasting_player_content_location', 'above' ) ? 'below' : 'above';
		}
		$general = get_option( 'powerpress_general', array() );
		$display = is_array( $general ) && is_scalar( $general['display_player'] ?? null ) ? (int) $general['display_player'] : 1;
		return 2 === $display ? 'above' : 'below';
	}

	/**
	 * Whether the old plugin shows its automatic player in this post's content, and to whom:
	 * `all`, `members` (signed-in members only) or `none`. Migrate offers a swap only for
	 * `all`: it never adds a player where the old plugin showed none, and never puts a public
	 * player where the old one was for members. Only local options and the metadata value are
	 * read, and neither plugin needs to be active.
	 *
	 * Seriously Simple Podcasting shows it when the post's type is one of its episode types
	 * (`podcast`, plus `ss_podcasting_use_post_types`), `ss_podcasting_player_locations`
	 * includes `content` (its default), and, for `members`,
	 * `ss_podcasting_player_content_visibility` is `membersonly`.
	 *
	 * PowerPress, from `powerpress_general`, shows none when `disable_appearance` is set,
	 * `display_player` is neither 1 nor 2, `player_function` is 0 or 3 (links only), the
	 * `podcast` feed is in `disable_player`, or the episode itself is saved with `no_player`.
	 * With `posttype_podcasting`, a custom post type whose settings leave out the `podcast`
	 * feed shows none (posts and pages always keep it), and any type but `post` whose
	 * `podcast` feed has a `premium` capability, with `premium_caps` on, is for members.
	 *
	 * @param string   $host  Legacy provider: `ssp` or `powerpress`.
	 * @param \WP_Post $post  Post.
	 * @param mixed    $value The metadata value: the audio file, or PowerPress's enclosure.
	 */
	public static function audience( string $host, \WP_Post $post, $value ): string {
		if ( 'ssp' === $host ) {
			if ( ! self::episode( $post ) || ! in_array( 'content', (array) get_option( 'ss_podcasting_player_locations', array( 'content' ) ), true ) ) {
				return 'none';
			}
			return 'membersonly' === get_option( 'ss_podcasting_player_content_visibility', 'all' ) ? 'members' : 'all';
		}
		$general = get_option( 'powerpress_general', array() );
		$general = is_array( $general ) ? $general : array();
		$number  = static function ( string $key ) use ( $general ): int {
			if ( ! isset( $general[ $key ] ) ) {
				return 1;
			}
			return is_numeric( $general[ $key ] ) ? (int) $general[ $key ] : -1;
		};
		if ( ! empty( $general['disable_appearance'] ) || ! in_array( $number( 'display_player' ), array( 1, 2 ), true ) || in_array( $number( 'player_function' ), array( 0, 3 ), true ) ) {
			return 'none';
		}
		if ( is_array( $general['disable_player'] ?? null ) && isset( $general['disable_player']['podcast'] ) ) {
			return 'none';
		}
		// The episode's own "no player" tick sits in the serialised fourth line of the
		// enclosure. It is read as text: metadata is never unserialised into objects here.
		$extra = is_string( $value ) ? (string) ( explode( "\n", $value, 4 )[3] ?? '' ) : '';
		if ( 1 === preg_match( '~s:9:"no_player";(?:i:-?[1-9]|b:1|d:[^0;]|s:[1-9]\d*:"(?!0";))~', $extra ) ) {
			return 'none';
		}
		// PowerPress reads a post type's own settings for every type but `post`.
		if ( ! empty( $general['posttype_podcasting'] ) && 'post' !== $post->post_type ) {
			$feeds = get_option( 'powerpress_posttype_' . $post->post_type, array() );
			if ( is_array( $feeds ) && $feeds ) {
				// A page keeps the default feed whatever its settings leave out.
				if ( 'page' !== $post->post_type && empty( $feeds['podcast'] ) ) {
					return 'none';
				}
				if ( ! empty( $general['premium_caps'] ) && is_array( $feeds['podcast'] ?? null ) && ! empty( $feeds['podcast']['premium'] ) ) {
					return 'members';
				}
			}
		}
		return 'all';
	}

	/**
	 * Whether Seriously Simple Podcasting treats this post as an episode: its own `podcast`
	 * type, or a type ticked in its settings. Its `ssp_podcast_post_types` filter is applied
	 * as the plugin applies it, so types added in code count too.
	 *
	 * An episode's `enclosure` field is that plugin's own copy of the audio file, so
	 * PowerPress is never credited with it.
	 *
	 * @param \WP_Post $post Post.
	 */
	public static function episode( \WP_Post $post ): bool {
		$types   = get_option( 'ss_podcasting_use_post_types', array() );
		$types   = is_array( $types ) ? $types : array();
		$types[] = 'podcast';
		// phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- Seriously Simple Podcasting's own filter, applied as that plugin applies it.
		$types = apply_filters( 'ssp_podcast_post_types', $types, true );
		return is_array( $types ) && in_array( $post->post_type, $types, true );
	}

	/**
	 * All current metadata URLs must be covered. An unmatched player is never suppressed.
	 *
	 * @param \WP_Post $post Content post.
	 * @param string   $key  Metadata key.
	 */
	private static function replaced( \WP_Post $post, string $key ): bool {
		if ( ! Migration_Scanner::already( $post->post_content ) ) {
			return false;
		}
		// Either plugin's player for an audio file the post's block already replaces.
		$urls = self::covered( $post );
		$meta = get_post_meta( $post->ID, $key, false );
		if ( ! $meta ) {
			return false;
		}
		foreach ( $meta as $value ) {
			$url = is_string( $value ) ? Migration_Url::fingerprint( Migration_Url::normalise( (string) strtok( $value, "\r\n" ) ) ) : null;
			if ( null === $url || ! in_array( $url, $urls, true ) ) {
				return false;
			}
		}
		return true;
	}

	/**
	 * The audio files this post's migrated blocks replace, whichever plugin played them: an
	 * episode's file is in both plugins' fields where both have been used, and one block
	 * stands for both players.
	 *
	 * @param \WP_Post $post Post.
	 * @return string[]
	 */
	public static function covered( \WP_Post $post ): array {
		return array_merge( self::coverage( $post, 'ssp' ), self::coverage( $post, 'powerpress' ) );
	}

	/**
	 * Parsed content for this request.
	 *
	 * @var array<string,array<string,string[]>>
	 */
	private static $parsed = array();

	/**
	 * Parse each post/content version once, shared by detection and both filters.
	 *
	 * @param \WP_Post $post Post.
	 * @param string   $host Provider.
	 * @return string[]
	 */
	public static function coverage( \WP_Post $post, string $host ): array {
		if ( ! Migration_Scanner::already( $post->post_content ) ) {
			return array();
		}
		$key = get_current_blog_id() . ':' . $post->ID . ':' . hash( 'sha256', $post->post_content );
		if ( ! isset( self::$parsed[ $key ] ) ) {
			if ( count( self::$parsed ) >= Migration_Scanner::BATCH_SIZE ) {
				array_shift( self::$parsed );
			}
			$blocks               = parse_blocks( $post->post_content );
			self::$parsed[ $key ] = array(
				'powerpress' => self::markers( $blocks, 'powerpress' ),
				'ssp'        => self::markers( $blocks, 'ssp' ),
			);
		}
		return self::$parsed[ $key ][ $host ] ?? array();
	}

	/**
	 * Read only migration snapshots, including players nested in core layout blocks.
	 *
	 * @param array<int,array<string,mixed>> $blocks Parsed blocks.
	 * @param string                         $host   Provider.
	 * @return string[]
	 */
	private static function markers( array $blocks, string $host ): array {
		$urls = array();
		foreach ( $blocks as $block ) {
			$snapshot = $block['attrs']['snapshot'] ?? array();
			if ( 'showfm/player' === $block['blockName'] && ( $snapshot['legacyHost'] ?? '' ) === $host && is_string( $snapshot['legacyAudioSha256'] ?? null ) ) {
				$urls[] = $snapshot['legacyAudioSha256'];
			}
			$urls = array_merge( $urls, self::markers( $block['innerBlocks'] ?? array(), $host ) );
		}
		return $urls;
	}
}
