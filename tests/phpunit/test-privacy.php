<?php
/**
 * Privacy policy suggestion.
 *
 * @package ShowFM
 */

use ShowFM\Privacy;

/**
 * Privacy tests.
 */
class Test_Privacy extends WP_UnitTestCase {

	public function test_registers_the_suggested_text_on_admin_init(): void {
		require_once ABSPATH . 'wp-admin/includes/plugin.php';
		require_once ABSPATH . 'wp-admin/includes/class-wp-privacy-policy-content.php';
		set_current_screen( 'dashboard' );

		$this->assertNotFalse( has_action( 'admin_init', array( Privacy::class, 'register' ) ) );

		// wp_add_privacy_policy_content() must run during admin_init.
		$GLOBALS['wp_current_filter'][] = 'admin_init';
		try {
			Privacy::register();
		} finally {
			array_pop( $GLOBALS['wp_current_filter'] );
		}

		$property = new ReflectionProperty( WP_Privacy_Policy_Content::class, 'policy_content' );
		$property->setAccessible( true );
		$content = $property->getValue();
		$entries = array_filter(
			$content,
			static function ( $entry ) {
				return 'show.fm Podcast Player' === $entry['plugin_name'];
			}
		);
		$this->assertCount( 1, $entries );
		$text = current( $entries )['policy_text'];
		$this->assertStringContainsString( 'site key', $text );
		$this->assertStringContainsString( 'https://show.fm/privacy', $text );
		$this->assertStringNotContainsString( '<script', $text );

		set_current_screen( 'front' );
	}

	public function test_text_says_what_is_sent_when_connected(): void {
		$text = Privacy::text();

		foreach ( array( 'address', 'WordPress, PHP and plugin versions', 'site key', 'error counts', 'each post', 'account holder’s name', 'dismissed' ) as $phrase ) {
			$this->assertStringContainsString( $phrase, $text );
		}
	}

	public function test_the_text_names_the_hosts_in_use(): void {
		$text = Privacy::text();
		$this->assertSame( 4, substr_count( $text, 'from api.show.fm' ) );
		$this->assertStringContainsString( 'files come from m.cdn.media, or media.podcasterplus.com for some older episodes.', $text );

		$this->assertStringContainsString( 'A video\'s poster, playlist, segments and captions come from v.cdn.media.', $text );

		showfm_use_test_environment();
		$text = Privacy::text();
		$this->assertSame( 4, substr_count( $text, 'from api.example.test' ) );
		$this->assertStringNotContainsString( 'api.show.fm', $text );
		// Another environment's video host is whatever its API names, so none is printed.
		$this->assertStringNotContainsString( 'v.cdn.media', $text );
		$this->assertStringContainsString( 'A video\'s poster, playlist, segments and captions come from the host named in the episode\'s details.', $text );
		// Every media host the plugin accepts there: show.fm's and the environment's.
		$this->assertStringContainsString( 'files come from ' . wp_sprintf_l( '%l', array( 'm.cdn.media', 'media.podcasterplus.com', 'm.example.test' ) ) . '.', $text );
	}

	public function test_the_text_says_what_a_video_the_reader_and_the_report_link_load_and_store(): void {
		$text = Privacy::text();
		$said = array(
			'opening it also loads a photo of each of the episode\'s credited speakers, unless speakers\' photos are turned off',
			'One kind of file, a speaker\'s photo, can come from another host, as described below.',
			'A speaker\'s photo is loaded from the address in the episode\'s credits. That is usually show.fm\'s media host, but it can be another host, and that host then sees the visitor\'s IP address and browser details. With speakers\' photos turned off, none is loaded.',
			'it loads the video\'s poster image as soon as it appears, the video\'s playlist and segments when the visitor plays it, and its caption files while captions are on',
			'A compact Player plays the audio.',
			'a "Report this episode" link. It loads nothing until the visitor chooses it',
			'The blocks set no cookies.',
			'in the browser\'s local storage for this site, under the name showfm.captions',
		);
		foreach ( $said as $phrase ) {
			$this->assertStringContainsString( $phrase, $text );
		}
		// The one name the Player stores under is the one the bundled video code uses.
		$chunks = glob( SHOWFM_DIR . '/assets/showfm-embed/chunks/video-*.js' );
		$this->assertCount( 1, $chunks );
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads a bundled file.
		$this->assertStringContainsString( '"showfm.captions"', (string) file_get_contents( $chunks[0] ) );

		// The booking form keeps one more thing, and the text names that too.
		$booking = glob( SHOWFM_DIR . '/assets/showfm-embed/chunks/booking-*.js' );
		$this->assertCount( 1, $booking );
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads a bundled file.
		$this->assertStringContainsString( '"showfm:booking-time-format"', (string) file_get_contents( $booking[0] ) );
		$this->assertStringContainsString( 'in the browser\'s local storage for this site, under the name showfm:booking-time-format', $text );

		// And those are the only things any bundled script keeps: no other file uses the
		// browser's storage, and none reads or sets a cookie.
		$files = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( SHOWFM_DIR . '/assets/showfm-embed', FilesystemIterator::SKIP_DOTS ) );
		$seen  = 0;
		foreach ( $files as $file ) {
			if ( 'js' !== $file->getExtension() ) {
				continue;
			}
			++$seen;
			// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads a bundled file.
			$source = (string) file_get_contents( $file->getPathname() );
			foreach ( array( 'sessionStorage', 'indexedDB', 'cookie' ) as $storage ) {
				$this->assertStringNotContainsString( $storage, $source, $file->getFilename() );
			}
			if ( $file->getPathname() !== $chunks[0] && $file->getPathname() !== $booking[0] ) {
				$this->assertStringNotContainsString( 'localStorage', $source, $file->getFilename() );
			}
		}
		$this->assertGreaterThanOrEqual( 10, $seen );
	}

	public function test_browser_requests_match_the_readme_word_for_word(): void {
		$text = Privacy::text();
		$from = strpos( $text, 'The Player loads' );
		$to   = strpos( $text, ' show.fm then sees' );
		$this->assertNotFalse( $from );
		$this->assertNotFalse( $to );
		$timing = substr( $text, $from, $to - $from );

		foreach ( array( 'The Player', 'The Episode list', 'The Play button', 'The Transcript' ) as $block ) {
			$this->assertStringContainsString( $block, $timing );
		}
		// What is said of the player blocks alone is said of them by name: the booking
		// blocks have a paragraph of their own, which says something else of each.
		$this->assertStringContainsString( 'The blocks set no cookies. The player blocks keep one thing in the visitor\'s browser', $timing );
		$this->assertStringContainsString( 'each player block first shows a button', $timing );
		$this->assertStringNotContainsString( 'They keep one thing', $timing );
		$this->assertStringNotContainsString( 'each block first', $timing );
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		// The readme says it once, as the answer to a question of its own in the FAQ.
		$this->assertSame( 1, substr_count( $readme, $timing ) );
		$this->assertSame( 1, preg_match( '/^== Frequently Asked Questions ==$.*?^= What do visitors\' browsers request\? =\n(.*?)^= /ms', $readme, $answer ) );
		$this->assertStringContainsString( $timing, $answer[1] );
	}
}
