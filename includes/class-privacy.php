<?php
/**
 * Suggested text for the site's privacy policy.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Adds a section to Settings, Privacy, Policy Guide that says what the plugin sends to
 * show.fm. Runs on `admin_init`.
 */
final class Privacy {

	/**
	 * Registers the suggested text.
	 */
	public static function register(): void {
		if ( ! function_exists( 'wp_add_privacy_policy_content' ) ) {
			return;
		}
		wp_add_privacy_policy_content( __( 'show.fm Podcast Player', 'showfm' ), wp_kses_post( wpautop( self::text(), false ) ) );
	}

	/**
	 * The suggested text, plain.
	 */
	public static function text(): string {
		// The hosts in use: production's, or those of the environment the site selected. A
		// video comes from the address in the episode's details: production's host is known.
		$environment = Environment::get();
		$api         = (string) wp_parse_url( $environment['api'], PHP_URL_HOST );
		$media       = Environment::is_production()
			? __( 'm.cdn.media, or media.podcasterplus.com for some older episodes', 'showfm' )
			: wp_sprintf_l( '%l', Environment::media_hosts() );
		$video       = Environment::is_production()
			? 'v.cdn.media'
			: __( 'the host named in the episode\'s details', 'showfm' );
		$paragraphs  = array(
			__( 'This site uses the show.fm Podcast Player plugin to show podcast episodes. show.fm is a podcast hosting service run by show.fm Ltd.', 'showfm' ),
			sprintf(
				/* translators: 1: show.fm API host, such as api.show.fm. 2: show.fm media hosts, such as "m.cdn.media, or media.podcasterplus.com for some older episodes". 3: show.fm video host, such as v.cdn.media, or "the host named in the episode's details". */
				__( 'This site\'s show.fm blocks ask the visitor\'s browser to request files from show.fm. One kind of file, a speaker\'s photo, can come from another host, as described below. The Player loads the episode\'s details from %1$s and its artwork as soon as it appears, the audio when the visitor plays it, and the transcript file when the visitor opens the transcript (or as soon as it appears, if the transcript is set to open). With the transcript set to open as a full-screen reader, opening it also loads a photo of each of the episode\'s credited speakers, unless speakers\' photos are turned off. When an episode has a video, the standard-size Player plays the video: it loads the video\'s poster image as soon as it appears, the video\'s playlist and segments when the visitor plays it, and its caption files while captions are on. A compact Player plays the audio. The Player has a "More options" button with a "Report this episode" link. It loads nothing until the visitor chooses it, and then opens show.fm\'s report form for that episode in a new tab. The Episode list loads the show\'s episode details from %1$s and each episode\'s artwork as soon as it appears, the audio when the visitor plays an episode, and that episode\'s transcript file when the visitor opens its transcript. The Play button loads the episode\'s details from %1$s as soon as it appears, and the audio and artwork when the visitor plays it. The Transcript loads the episode\'s details from %1$s and the transcript file as soon as it appears. Artwork, audio and transcript files come from %2$s. A speaker\'s photo is loaded from the address in the episode\'s credits. That is usually show.fm\'s media host, but it can be another host, and that host then sees the visitor\'s IP address and browser details. With speakers\' photos turned off, none is loaded. A video\'s poster, playlist, segments and captions come from %3$s. The blocks set no cookies. They keep one thing in the visitor\'s browser, and only when the visitor presses it: a video\'s Captions button remembers whether captions are on, in the browser\'s local storage for this site, under the name showfm.captions. With "Load players only after a visitor clicks" turned on, each block first shows a button ("Play podcast episode", "Load episodes" or "Load transcript"), and nothing is requested from show.fm until the visitor presses it. The block then makes the requests above. show.fm then sees the visitor\'s IP address and browser details, as with any file on the web. This site\'s server sends no visitor data to show.fm.', 'showfm' ),
				$api,
				$media,
				$video
			),
			self::booking(),
			__( 'When this site is connected to a show.fm account, the site\'s server sends show.fm: the site\'s address, its name, the WordPress, PHP and plugin versions, the site key show.fm issued, sync times and error counts, the feed sequence number, and the address, ID, publication state and source content hash of each post synced from show.fm. When an administrator has turned on "Tell show.fm the address of this page", it also sends the address of the booking thank-you page. It never uploads the WordPress post text. When featured images are enabled, the server downloads public artwork into the media library; the image host sees the server IP address, but never the site key. It does not send visitor data. show.fm sends this site signed wake-up requests that carry no personal data.', 'showfm' ),
			__( 'While connected, the site\'s server also asks show.fm for the account holder’s name and the names and addresses of the shows the site posts for, right after connecting and once a day. It keeps them in the WordPress database to show on the plugin\'s settings screen, and deletes them when the site disconnects or the plugin is uninstalled. When an administrator disconnects the site, the site\'s server asks show.fm to revoke the site\'s key. The plugin keeps a list of the last 20 changes it made to posts (the episode title, the show and the post), which only administrators see. For each administrator, the plugin also remembers which of its admin notices they dismissed.', 'showfm' ),
			__( 'show.fm\'s privacy policy is at https://show.fm/privacy.', 'showfm' ),
		);
		return implode( "\n\n", array_filter( $paragraphs ) );
	}

	/**
	 * What the two booking blocks request and keep. Empty when the site's show.fm
	 * environment has no booking host: the blocks show nothing there.
	 */
	public static function booking(): string {
		$origin = Environment::booking();
		if ( null === $origin ) {
			return '';
		}
		return sprintf(
			/* translators: %s: show.fm booking host, such as book.show.fm. */
			__( 'The Booking form block shows one of a show\'s booking links, so a guest can ask for a time without leaving this site. As soon as it appears, it loads the link\'s details and its free days and times from %1$s, and the show\'s cover from the address show.fm gives for it. What the visitor types, such as their name, email address and answers to the link\'s questions, stays in the page until they send the request. It then goes from the visitor\'s browser straight to %1$s, along with this site\'s address. It is not sent to this site\'s server, and this site stores nothing about a guest. When a booking link asks for a check that the visitor is not a bot, pressing the send button loads show.fm\'s check page from %1$s in a frame, and that page loads Cloudflare Turnstile from challenges.cloudflare.com. Cloudflare then sees the visitor\'s IP address and browser details. The Booking thank-you block is for the page a booking link sends a guest to afterwards. That page\'s address arrives with a one-time reference. The block takes the reference out of the address and sends it to %1$s, then thanks the guest by first name and shows the time they asked for, in their browser only. A reference works for 10 minutes. Neither booking block sets a cookie. The form keeps one thing in the visitor\'s browser, and only when the visitor presses it: its 12 or 24 hour switch remembers the choice, in the browser\'s local storage for this site, under the name showfm:booking-time-format. With "Load players only after a visitor clicks" turned on, the form shows a link to the booking page and the thank-you block shows "Thanks. Your request has been sent.", and neither requests anything until the site\'s consent tool loads show.fm content.', 'showfm' ),
			(string) wp_parse_url( $origin, PHP_URL_HOST )
		);
	}
}
