<?php
/**
 * The booking blocks, their shortcodes, the thank-you page and its admin routes.
 *
 * @package ShowFM
 */

use ShowFM\Assets;
use ShowFM\Attributes;
use ShowFM\Booking;
use ShowFM\Booking_Endpoint;
use ShowFM\Connection;
use ShowFM\Editor_Api;
use ShowFM\Embed;
use ShowFM\Embed_Settings;
use ShowFM\Environment;
use ShowFM\Health;
use ShowFM\Plugin;
use ShowFM\Privacy;
use ShowFM\Theme;

/**
 * Booking tests.
 */
class Test_Booking extends WP_UnitTestCase {

	const LINK    = 'https://book.show.fm/the-long-table/guest-interview';
	const SITE_ID = '0b5d6f0e-1c2d-4e3f-8a9b-0c1d2e3f4a5b';
	const KEY     = 'showfm_live_BOOKINGKEYabcdefghijklmnopqr';

	/**
	 * HTTP mock, so no test reaches the network and every request is seen.
	 *
	 * @var ShowFM_Http_Mock
	 */
	private $http;

	/**
	 * An administrator.
	 *
	 * @var int
	 */
	private $admin;

	public function set_up(): void {
		parent::set_up();
		$this->http = new ShowFM_Http_Mock();
		Plugin::connect()->disconnect();
		delete_option( Booking::PAGE_OPTION );
		delete_option( Booking::REPORT_OPTION );
		delete_option( Booking::LOCK_OPTION );
		delete_option( Embed_Settings::LOAD_ON_CLICK );
		Plugin::unschedule_events();
		// Earlier tests leave the scripts they printed in the queue.
		wp_dequeue_script( Assets::HANDLE );
		wp_dequeue_script( Assets::CLICK_HANDLE );
		$this->admin = self::factory()->user->create( array( 'role' => 'administrator' ) );
		if ( is_multisite() ) {
			grant_super_admin( $this->admin );
		}
		wp_set_current_user( $this->admin );
		do_action( 'rest_api_init' );
	}

	public function tear_down(): void {
		$this->http->detach();
		Plugin::connect()->disconnect();
		delete_option( Booking::PAGE_OPTION );
		delete_option( Booking::REPORT_OPTION );
		delete_option( Embed_Settings::LOAD_ON_CLICK );
		Plugin::unschedule_events();
		unset( $_REQUEST['_wpnonce'], $GLOBALS['wp_rest_auth_cookie'], $_GET['showfm_receipt'], $_POST['showfm_receipt'], $_COOKIE['showfm_receipt'], $_REQUEST['showfm_receipt'] );
		parent::tear_down();
	}

	/**
	 * Renders a block as the front end does.
	 *
	 * @param string              $type  Block type, without the namespace.
	 * @param array<string,mixed> $attrs Attributes.
	 */
	private function block( string $type, array $attrs = array() ): string {
		return render_block(
			array(
				'blockName'    => 'showfm/' . $type,
				'attrs'        => $attrs,
				'innerBlocks'  => array(),
				'innerHTML'    => '',
				'innerContent' => array(),
			)
		);
	}

	/**
	 * Dispatches a REST request.
	 *
	 * @param string              $method HTTP method.
	 * @param string              $route  Route.
	 * @param array<string,mixed> $body   Body parameters.
	 */
	private function dispatch( string $method, string $route, array $body = array() ): WP_REST_Response {
		$request = new WP_REST_Request( $method, $route );
		if ( $body && 'POST' === $method ) {
			$request->set_body_params( $body );
		}
		return rest_get_server()->dispatch( $request );
	}

	/**
	 * How many reports are waiting to be sent soon.
	 */
	private function waiting(): int {
		$count = 0;
		foreach ( _get_cron_array() as $hooks ) {
			$count += count( $hooks[ Health::SOON_HOOK ] ?? array() );
		}
		return $count;
	}

	/**
	 * A connected https site with its thank-you page, and nothing waiting.
	 *
	 * @param bool $reporting Whether the choice is on.
	 * @return int The page's id.
	 */
	private function connected_site_with_page( bool $reporting ): int {
		$this->serve_from( 'https://example.org' );
		$this->connect();
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		update_option( Booking::REPORT_OPTION, $reporting, false );
		wp_unschedule_hook( Health::SOON_HOOK );
		$this->assertSame( 0, $this->waiting() );
		return $id;
	}

	/**
	 * Connects the site.
	 */
	private function connect(): void {
		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'c', 64 ), self::SITE_ID, 0 ) );
	}

	/**
	 * Serves the site from an https address, as a connected site is.
	 *
	 * @param string $home       The site's front end address.
	 * @param string $siteurl    Where WordPress itself is, when that differs.
	 * @param string $permalinks The permalink structure, or '' for plain permalinks.
	 */
	private function serve_from( string $home, string $siteurl = '', string $permalinks = '/%postname%/' ): void {
		$siteurl = '' === $siteurl ? $home : $siteurl;
		add_filter(
			'pre_option_home',
			static function () use ( $home ) {
				return $home;
			}
		);
		add_filter(
			'pre_option_siteurl',
			static function () use ( $siteurl ) {
				return $siteurl;
			}
		);
		$this->set_permalink_structure( $permalinks );
	}

	public function test_production_has_the_booking_host_built_in(): void {
		$this->assertSame( 'https://book.show.fm', Environment::booking() );
		$this->assertSame( 'https://book.show.fm', Editor_Api::settings()['bookingHost'] );
	}

	public function test_an_environment_without_a_booking_host_has_none_and_never_borrows_productions(): void {
		showfm_use_test_environment();

		$this->assertNull( Environment::booking() );
		$this->assertNull( Editor_Api::settings()['bookingHost'] );
		$this->assertNull( Attributes::booking_link( self::LINK ) );
		$this->assertNull( Attributes::booking_link( 'the-long-table/guest-interview' ) );
		$this->assertSame( '', $this->block( 'booking', array( 'link' => self::LINK ) ) );
		$this->assertSame( '', $this->block( 'booking-receipt' ) );
		$this->assertSame( '', do_shortcode( '[showfm type="booking" link="' . self::LINK . '"]' ) );
		$this->assertSame( '', do_shortcode( '[showfm type="booking-receipt"]' ) );
		$this->assertSame( '', Privacy::booking() );
		$this->assertStringNotContainsString( 'book.show.fm', Privacy::text() );
		$this->assertFalse( wp_script_is( Assets::HANDLE, 'enqueued' ), 'A block that prints nothing loads no script.' );
	}

	public function test_an_environment_can_name_its_own_booking_host(): void {
		add_filter( 'showfm_environment', 'showfm_test_environment_with_booking' );

		$this->assertSame( 'https://book.example.test', Environment::booking() );
		$this->assertSame( 'https://book.example.test', Editor_Api::settings()['bookingHost'] );
		$this->assertSame( 'https://book.example.test/the-long-table/guest-interview', Attributes::booking_link( 'https://book.example.test/the-long-table/guest-interview' ) );
		// Production's address is another environment's there.
		$this->assertNull( Attributes::booking_link( self::LINK ) );
		$this->assertSame( '', $this->block( 'booking', array( 'link' => self::LINK ) ) );

		$html = $this->block( 'booking', array( 'link' => 'https://book.example.test/the-long-table/guest-interview' ) );
		$this->assertStringContainsString( '<showfm-booking link="https://book.example.test/the-long-table/guest-interview" host="https://book.example.test">', $html );
		$this->assertStringContainsString( '<showfm-booking-receipt host="https://book.example.test">', $this->block( 'booking-receipt' ) );
		$this->assertStringContainsString( 'from book.example.test', Privacy::booking() );
		$this->assertStringNotContainsString( 'book.show.fm', Privacy::text() );
	}

	/**
	 * @dataProvider bad_booking_hosts
	 *
	 * @param mixed $booking A booking host that is not an https origin.
	 */
	public function test_a_booking_host_that_is_not_an_https_origin_rejects_the_environment( $booking ): void {
		$this->assertNull( Environment::validate( showfm_test_environment() + array( 'booking' => $booking ) ) );
	}

	/**
	 * @return array<string,array{mixed}>
	 */
	public function bad_booking_hosts(): array {
		return array(
			'http'        => array( 'http://book.example.test' ),
			'a path'      => array( 'https://book.example.test/x' ),
			'a host only' => array( 'book.example.test' ),
			'a port'      => array( 'https://book.example.test:8443' ),
			'a space'     => array( ' ' ),
			'zero'        => array( 0 ),
			'the text 0'  => array( '0' ),
			'true'        => array( true ),
			'a list'      => array( array( 'https://book.example.test' ) ),
			'no items'    => array( array() ),
		);
	}

	/**
	 * @dataProvider no_booking_host
	 *
	 * @param mixed $booking A value that says the environment has no booking host.
	 */
	public function test_nothing_given_for_the_booking_host_means_the_environment_has_none( $booking ): void {
		$given = showfm_test_environment() + array( 'booking' => $booking );

		$this->assertSame( showfm_test_environment() + array( 'booking' => null ), Environment::validate( $given ) );

		add_filter(
			'showfm_environment',
			static function () use ( $given ) {
				return $given;
			}
		);
		$this->assertFalse( Environment::is_production() );
		$this->assertSame( 'https://api.example.test', Environment::get()['api'] );
		$this->assertNull( Environment::booking() );
		$this->assertSame( '', $this->block( 'booking', array( 'link' => self::LINK ) ) );
		$this->assertSame( '', $this->block( 'booking-receipt' ) );
		$this->assertSame( 409, $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_status() );
	}

	/**
	 * @dataProvider no_booking_host
	 *
	 * @param mixed $booking A value that says nothing about the booking host.
	 */
	public function test_productions_own_values_with_nothing_for_booking_are_production( $booking ): void {
		$this->assertSame( Environment::PRODUCTION, Environment::validate( array_merge( Environment::PRODUCTION, array( 'booking' => $booking ) ) ) );
	}

	/**
	 * @return array<string,array{mixed}>
	 */
	public function no_booking_host(): array {
		return array(
			'null'  => array( null ),
			'empty' => array( '' ),
			'false' => array( false ),
		);
	}

	/**
	 * @dataProvider any_booking_value
	 *
	 * @param mixed $booking Anything the filter might give for the booking host.
	 */
	public function test_no_booking_value_makes_another_environment_use_productions_booking_host( $booking ): void {
		$valid = Environment::validate( showfm_test_environment() + array( 'booking' => $booking ) );

		if ( null === $valid ) {
			// The whole value is refused, so every host is production's, the API with it.
			$this->assertTrue( true );
			return;
		}
		$this->assertSame( 'https://api.example.test', $valid['api'] );
		$this->assertNotSame( Environment::PRODUCTION['booking'], $valid['booking'] );

		add_filter(
			'showfm_environment',
			static function () use ( $booking ) {
				return showfm_test_environment() + array( 'booking' => $booking );
			}
		);
		$this->assertFalse( Environment::is_production() );
		foreach ( array( $this->block( 'booking', array( 'link' => self::LINK ) ), do_shortcode( '[showfm type="booking" link="' . self::LINK . '"]' ), do_shortcode( '[showfm type="booking" link="the-long-table/guest-interview"]' ), $this->block( 'booking-receipt' ), do_shortcode( '[showfm type="booking-receipt"]' ) ) as $html ) {
			$this->assertStringNotContainsString( 'book.show.fm', $html );
		}
		$this->assertNotSame( Environment::PRODUCTION['booking'], Editor_Api::settings()['bookingHost'] );
	}

	/**
	 * @return array<string,array{mixed}>
	 */
	public function any_booking_value(): array {
		return array(
			'null'                        => array( null ),
			'empty'                       => array( '' ),
			'false'                       => array( false ),
			'zero'                        => array( 0 ),
			'the text 0'                  => array( '0' ),
			'true'                        => array( true ),
			'no items'                    => array( array() ),
			'a list'                      => array( array( 'https://book.show.fm' ) ),
			'productions host'            => array( 'https://book.show.fm' ),
			'productions host, upper'     => array( 'HTTPS://BOOK.SHOW.FM' ),
			'productions host, a slash'   => array( 'https://book.show.fm/' ),
			'productions host, a port'    => array( 'https://book.show.fm:443' ),
			'productions host, a path'    => array( 'https://book.show.fm/x' ),
			'productions host, spaces'    => array( ' https://book.show.fm ' ),
			'productions host, http'      => array( 'http://book.show.fm' ),
			'productions host, no scheme' => array( 'book.show.fm' ),
			'its own host'                => array( 'https://book.example.test' ),
		);
	}

	public function test_another_environment_that_names_productions_booking_host_gets_none(): void {
		$valid = Environment::validate( showfm_test_environment() + array( 'booking' => 'https://book.show.fm' ) );

		$this->assertSame( showfm_test_environment() + array( 'booking' => null ), $valid );
		// Production's own values may name it: that is production.
		$this->assertSame( Environment::PRODUCTION, Environment::validate( Environment::PRODUCTION ) );
	}

	public function test_the_production_environment_given_through_the_filter_keeps_its_booking_host(): void {
		$production = Environment::PRODUCTION;
		unset( $production['booking'] );
		$this->assertSame( Environment::PRODUCTION, Environment::validate( $production ) );
	}

	/**
	 * @dataProvider addresses
	 *
	 * @param mixed       $typed    What was pasted.
	 * @param string|null $expected The address kept, or null.
	 */
	public function test_only_a_booking_links_address_on_the_booking_host_is_kept( $typed, ?string $expected ): void {
		$this->assertSame( $expected, Attributes::booking_link( $typed ) );
		$html = $this->block( 'booking', array( 'link' => $typed ) );
		if ( null === $expected ) {
			$this->assertSame( '', $html, 'A wrong address prints nothing on the front end.' );
		} else {
			$this->assertStringContainsString( '<showfm-booking link="' . $expected . '">', $html );
		}
	}

	/**
	 * The shared cases, which the editor's own check is held to as well, and values that
	 * are not text.
	 *
	 * @return array<string,array{mixed,string|null}>
	 */
	public function addresses(): array {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads a test fixture.
		$shared = json_decode( (string) file_get_contents( dirname( __DIR__ ) . '/fixtures/booking-links.json' ), true );
		$cases  = array();
		foreach ( $shared['cases'] as $case ) {
			$cases[ $case['name'] ] = array( $case['typed'], null === $case['kept'] ? null : 'https://book.show.fm/' . $case['kept'] );
		}
		return $cases + array(
			'a number' => array( 7, null ),
			'true'     => array( true, null ),
			'a list'   => array( array( self::LINK ), null ),
			'nothing'  => array( null, null ),
		);
	}

	public function test_the_shared_address_cases_are_all_there(): void {
		$this->assertGreaterThanOrEqual( 52, count( $this->addresses() ) - 4 );
	}

	public function test_the_form_renders_its_element_around_a_link_to_the_booking_page(): void {
		$html = $this->block(
			'booking',
			array(
				'link'   => self::LINK,
				'theme'  => 'dark',
				'accent' => '#5B3DF5',
				'lang'   => 'de',
			)
		);

		$this->assertStringContainsString( '<showfm-booking link="' . self::LINK . '" theme="dark" accent="#5B3DF5" lang="de" style="--showfm-accent:#5B3DF5;">', $html );
		$this->assertStringContainsString( '<a href="' . self::LINK . '">Book a time on show.fm</a></showfm-booking>', $html );
		$this->assertStringStartsWith( '<div class="wp-block-showfm-booking">', $html );
		$this->assertStringNotContainsString( ' host=', $html, 'Production needs no host.' );
		$this->assertStringNotContainsString( ' load=', $html );
		$this->assertTrue( wp_script_is( Assets::HANDLE, 'enqueued' ) );
	}

	public function test_the_thank_you_block_renders_an_empty_element_around_a_plain_sentence(): void {
		$this->assertSame(
			'<div class="wp-block-showfm-booking-receipt"><showfm-booking-receipt><p>Thanks. Your request has been sent.</p></showfm-booking-receipt></div>',
			$this->block( 'booking-receipt' )
		);
		$this->assertSame(
			'<showfm-booking-receipt theme="light" accent="#0a7" lang="fr" style="--showfm-accent:#0a7;"><p>Thanks. Your request has been sent.</p></showfm-booking-receipt>',
			Embed::render(
				'booking-receipt',
				array(
					'theme'  => 'light',
					'accent' => '#0a7',
					'lang'   => 'fr',
				)
			)
		);
	}

	public function test_the_booking_elements_take_none_of_the_players_attributes(): void {
		$hostile = array(
			'link'           => self::LINK,
			'host'           => 'https://example.com',
			'api'            => 'https://example.com',
			'load'           => 'click',
			'episode'        => '7c9e6679-7425-40de-944b-e07fc1f90ae7',
			'podcast'        => 'the-long-table',
			'credit'         => 'on',
			'id'             => 'showfm-x',
			'theme'          => 'auto"><script>',
			'accent'         => 'red',
			'lang'           => 'en"onload="x',
			'strings'        => array( 'a' => 'b' ),
			'snapshot'       => array( 'title' => 'x' ),
			'name'           => 'Ada',
			'email'          => 'ada@example.com',
			'showfm_receipt' => 'r_abc',
			'onload'         => 'x',
		);

		$this->assertSame( array( 'link' => self::LINK ), Attributes::clean( 'booking', $hostile ) );
		$this->assertSame( array(), Attributes::clean( 'booking-receipt', $hostile ) );
		$this->assertSame(
			'<showfm-booking-receipt><p>Thanks. Your request has been sent.</p></showfm-booking-receipt>',
			Embed::render( 'booking-receipt', $hostile )
		);
		$this->assertSame(
			'<showfm-booking link="' . self::LINK . '"><a href="' . self::LINK . '">Book a time on show.fm</a></showfm-booking>',
			Embed::render( 'booking', $hostile )
		);
	}

	public function test_the_blocks_declare_only_what_they_render(): void {
		$registry = WP_Block_Type_Registry::get_instance();
		$form     = $registry->get_registered( 'showfm/booking' );
		$thanks   = $registry->get_registered( 'showfm/booking-receipt' );

		$this->assertSame( 'show.fm Booking form', $form->title );
		$this->assertSame( 'show.fm Booking thank-you', $thanks->title );
		// WordPress adds `lock`, `metadata`, `className` and the attributes of the supports.
		$own = static function ( WP_Block_Type $block ): array {
			// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own file.
			$json = json_decode( (string) file_get_contents( SHOWFM_DIR . '/blocks/' . substr( $block->name, 7 ) . '/block.json' ), true );
			return array_keys( $json['attributes'] );
		};
		$this->assertSame( array( 'link', 'theme', 'accent', 'lang' ), $own( $form ) );
		$this->assertSame( array( 'theme', 'accent', 'lang' ), $own( $thanks ) );
		foreach ( array( $form, $thanks ) as $block ) {
			$this->assertContains( 'showfm-block-editor', $block->editor_script_handles );
			$this->assertContains( 'showfm-block-editor', $block->editor_style_handles );
			$this->assertIsCallable( $block->render_callback );
		}
	}

	public function test_the_themes_colours_and_font_reach_the_booking_elements(): void {
		$this->assertStringContainsString( 'showfm-transcript,showfm-booking,showfm-booking-receipt)', Theme::global_css() );
	}

	/**
	 * @dataProvider attribute_sets
	 *
	 * @param string              $type  Element type.
	 * @param array<string,mixed> $attrs Attributes.
	 */
	public function test_the_render_holds_nothing_from_the_request( string $type, array $attrs ): void {
		$quiet_block     = $this->block( $type, $attrs );
		$quiet_shortcode = Embed::render( $type, $attrs );
		$options_before  = $this->options_snapshot();

		$sentinel = 'zq9guestSENTINELx7';
		// phpcs:disable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- The test sets request values. Nothing reads them.
		$saved = array( $_GET, $_POST, $_COOKIE, $_REQUEST, $_SERVER );
		try {
			// A guest arrives from a booking link. go_to() empties the request first, so the
			// values go in after it.
			$this->go_to( home_url( '/?showfm_receipt=' . $sentinel . '&name=' . $sentinel ) );
			foreach ( array( 'showfm_receipt', 'receipt', 'ref', 'name', 'first_name', 'email', 'link', 'theme', 'accent', 'lang', 'host' ) as $key ) {
				$_GET[ $key ]     = $sentinel;
				$_POST[ $key ]    = $sentinel;
				$_COOKIE[ $key ]  = $sentinel;
				$_REQUEST[ $key ] = $sentinel;
			}
			$_SERVER['REQUEST_URI']          = '/thank-you/?showfm_receipt=' . $sentinel . '&name=' . $sentinel;
			$_SERVER['QUERY_STRING']         = 'showfm_receipt=' . $sentinel . '&name=' . $sentinel;
			$_SERVER['HTTP_REFERER']         = 'https://book.show.fm/the-long-table/guest-interview?name=' . $sentinel;
			$_SERVER['HTTP_COOKIE']          = 'showfm_receipt=' . $sentinel;
			$_SERVER['HTTP_X_FORWARDED_FOR'] = $sentinel;
			$_SERVER['HTTP_USER_AGENT']      = $sentinel;
			$this->assertSame( $sentinel, $_GET['showfm_receipt'], 'The request does carry the values while the blocks render.' );
			$this->assertSame( $sentinel, $_POST['name'] );
			$loud_block     = $this->block( $type, $attrs );
			$loud_shortcode = Embed::render( $type, $attrs );
			$typed          = do_shortcode( '[showfm type="' . $type . '"' . ( isset( $attrs['link'] ) && is_string( $attrs['link'] ) ? ' link="' . $attrs['link'] . '"' : '' ) . ']' );
		} finally {
			list( $_GET, $_POST, $_COOKIE, $_REQUEST, $_SERVER ) = $saved;
		}
		// phpcs:enable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput

		$this->assertSame( $quiet_block, $loud_block );
		$this->assertSame( $quiet_shortcode, $loud_shortcode );
		foreach ( array( $loud_block, $loud_shortcode, $typed ) as $html ) {
			$this->assertStringNotContainsString( $sentinel, $html );
		}
		$this->assertSame( $options_before, $this->options_snapshot(), 'Rendering writes no option and no transient.' );
		$this->assertSame( array(), $this->http->requests, 'Rendering asks no one anything.' );
	}

	/**
	 * @return array<string,array{string,array<string,mixed>}>
	 */
	public function attribute_sets(): array {
		$styled = array(
			'theme'  => 'dark',
			'accent' => '#5B3DF5',
			'lang'   => 'de',
		);
		$guest  = array(
			'name'           => 'Ada',
			'email'          => 'ada@example.com',
			'showfm_receipt' => 'r_abc',
			'receipt'        => 'r_abc',
			'first_name'     => 'Ada',
			'time'           => '2026-12-25T10:00:00Z',
		);
		return array(
			'thank-you, bare'             => array( 'booking-receipt', array() ),
			'thank-you, styled'           => array( 'booking-receipt', $styled ),
			'thank-you, a guest in attrs' => array( 'booking-receipt', $guest + $styled ),
			'thank-you, a stray link'     => array( 'booking-receipt', array( 'link' => self::LINK ) ),
			'form'                        => array( 'booking', array( 'link' => self::LINK ) ),
			'form, styled'                => array( 'booking', array( 'link' => self::LINK ) + $styled ),
			'form, a guest in attrs'      => array( 'booking', array( 'link' => self::LINK ) + $guest ),
			'form, no link'               => array( 'booking', $guest ),
		);
	}

	public function test_attributes_that_name_a_guest_are_never_printed(): void {
		$guest = array(
			'name'           => 'Ada Lovelace',
			'email'          => 'ada@example.com',
			'showfm_receipt' => 'r_abc123',
			'first_name'     => 'Ada',
		);
		foreach ( array( $this->block( 'booking-receipt', $guest ), Embed::render( 'booking-receipt', $guest ), $this->block( 'booking', $guest + array( 'link' => self::LINK ) ), do_shortcode( '[showfm type="booking-receipt" name="Ada Lovelace" email="ada@example.com" showfm_receipt="r_abc123"]' ) ) as $html ) {
			$this->assertStringNotContainsString( 'Ada', $html );
			$this->assertStringNotContainsString( 'ada@example.com', $html );
			$this->assertStringNotContainsString( 'r_abc123', $html );
		}
	}

	public function test_a_page_with_the_thank_you_block_is_the_same_page_for_every_guest(): void {
		$page  = self::factory()->post->create(
			array(
				'post_type'    => 'page',
				'post_status'  => 'publish',
				'post_content' => Booking::CONTENT,
			)
		);
		$post  = get_post( $page );
		$plain = apply_filters( 'the_content', $post->post_content );

		$this->go_to( get_permalink( $page ) . '&showfm_receipt=r_guestONE' );
		// phpcs:disable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput -- The test sets request values. Nothing reads them.
		$_GET['showfm_receipt']     = 'r_guestONE';
		$_REQUEST['showfm_receipt'] = 'r_guestONE';
		$this->assertSame( 'r_guestONE', $_GET['showfm_receipt'] );
		// phpcs:enable WordPress.Security.NonceVerification, WordPress.Security.ValidatedSanitizedInput
		$with = apply_filters( 'the_content', $post->post_content );

		$this->assertSame( $plain, $with );
		$this->assertStringContainsString( '<showfm-booking-receipt><p>Thanks. Your request has been sent.</p></showfm-booking-receipt>', $with );
		$this->assertStringNotContainsString( 'r_guestONE', $with );
		$this->assertSame( array(), get_post_meta( $page ), 'Viewing the page saves nothing on it.' );
	}

	/**
	 * Every option row but the ones WordPress itself rewrites as a test runs.
	 *
	 * @return array<string,string>
	 */
	private function options_snapshot(): array {
		global $wpdb;
		wp_cache_flush();
		// phpcs:ignore WordPress.DB.DirectDatabaseQuery -- Reads every row, cached or not.
		$rows = $wpdb->get_results( "SELECT option_name, option_value FROM {$wpdb->options} WHERE option_name NOT IN ('cron', 'rewrite_rules') ORDER BY option_name", ARRAY_A );
		return array_column( $rows, 'option_value', 'option_name' );
	}

	public function test_a_connected_site_renders_the_booking_blocks_without_its_key_or_a_request(): void {
		$this->connect();

		$form   = $this->block( 'booking', array( 'link' => self::LINK ) );
		$thanks = $this->block( 'booking-receipt' );
		$typed  = do_shortcode( '[showfm type="booking" link="the-long-table/guest-interview"]' );

		$this->assertSame( array(), $this->http->requests );
		foreach ( array( $form, $thanks, $typed ) as $html ) {
			$this->assertStringNotContainsString( self::KEY, $html );
			$this->assertStringNotContainsString( self::SITE_ID, $html );
			$this->assertStringNotContainsString( 'showfm_live_', $html );
		}
		$this->assertSame( $this->block_without_connection( 'booking', array( 'link' => self::LINK ) ), $form, 'Connected or not, the form is the same.' );
	}

	/**
	 * Renders a block with the site disconnected, then connects it again.
	 *
	 * @param string              $type  Block type.
	 * @param array<string,mixed> $attrs Attributes.
	 */
	private function block_without_connection( string $type, array $attrs ): string {
		Plugin::connect()->disconnect();
		$html = $this->block( $type, $attrs );
		$this->connect();
		return $html;
	}

	public function test_no_booking_code_reads_the_connection(): void {
		foreach ( array( 'class-booking.php', 'class-booking-endpoint.php' ) as $file ) {
			// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own file.
			$source = (string) file_get_contents( SHOWFM_DIR . '/includes/' . $file );
			foreach ( array( 'Api_Client', 'wp_remote_', 'wp_safe_remote_', '->key(', 'site_id' ) as $needle ) {
				$this->assertStringNotContainsString( $needle, $source, $file . ' uses ' . $needle );
			}
		}
	}

	public function test_the_shortcodes_render_the_same_elements(): void {
		$this->assertSame(
			'<showfm-booking link="' . self::LINK . '"><a href="' . self::LINK . '">Book a time on show.fm</a></showfm-booking>',
			do_shortcode( '[showfm type="booking" link="' . self::LINK . '"]' )
		);
		$this->assertSame(
			do_shortcode( '[showfm type="booking" link="' . self::LINK . '"]' ),
			do_shortcode( '[showfm type="booking" link="the-long-table/guest-interview"]' ),
			'The short form is the same link.'
		);
		$this->assertSame(
			'<showfm-booking-receipt><p>Thanks. Your request has been sent.</p></showfm-booking-receipt>',
			do_shortcode( '[showfm type="booking-receipt"]' )
		);
		$this->assertSame(
			'<showfm-booking link="' . self::LINK . '" theme="dark" accent="#abc" lang="fr" style="--showfm-accent:#abc;"><a href="' . self::LINK . '">Book a time on show.fm</a></showfm-booking>',
			do_shortcode( '[showfm type="booking" link="' . self::LINK . '" theme="dark" accent="#abc" lang="fr"]' )
		);
	}

	public function test_the_shortcodes_escape_and_drop_what_they_do_not_know(): void {
		$this->assertSame( '', do_shortcode( '[showfm type="booking"]' ) );
		$this->assertSame( '', do_shortcode( '[showfm type="booking" link="https://example.com/a/b"]' ) );
		$this->assertSame( '', do_shortcode( '[showfm type="booking" link="javascript:alert(1)"]' ) );

		$html = do_shortcode( '[showfm type="booking" link="' . self::LINK . '" host="https://example.com" api="https://example.com" onload="x" theme="x&quot;&gt;&lt;script&gt;" accent="&quot;&gt;" lang="en&quot; onclick=&quot;x" episode="7c9e6679-7425-40de-944b-e07fc1f90ae7" unknown="1"]' );
		$this->assertSame( '<showfm-booking link="' . self::LINK . '"><a href="' . self::LINK . '">Book a time on show.fm</a></showfm-booking>', $html );

		$html = do_shortcode( '[showfm type="booking-receipt" link="' . self::LINK . '" host="https://example.com" onload="x" name="Ada" theme="&quot;&gt;&lt;script&gt;"]' );
		$this->assertSame( '<showfm-booking-receipt><p>Thanks. Your request has been sent.</p></showfm-booking-receipt>', $html );
	}

	public function test_with_load_on_click_on_the_booking_elements_wait_and_the_click_loader_loads(): void {
		update_option( Embed_Settings::LOAD_ON_CLICK, true );

		$form   = $this->block( 'booking', array( 'link' => self::LINK ) );
		$thanks = $this->block( 'booking-receipt' );

		$this->assertStringContainsString( '<showfm-booking link="' . self::LINK . '" load="click"><a href="' . self::LINK . '">Book a time on show.fm</a>', $form );
		$this->assertStringContainsString( '<showfm-booking-receipt load="click"><p>Thanks. Your request has been sent.</p>', $thanks );
		$this->assertTrue( wp_script_is( Assets::CLICK_HANDLE, 'enqueued' ) );
		$this->assertFalse( wp_script_is( Assets::HANDLE, 'enqueued' ) );
		$this->assertTrue( Editor_Api::settings()['loadOnClick'] );
		$this->assertStringContainsString( 'load="click"', do_shortcode( '[showfm type="booking" link="' . self::LINK . '"]' ) );
		// An attribute cannot switch it off for one block.
		$this->assertStringContainsString(
			'load="click"',
			$this->block(
				'booking',
				array(
					'link' => self::LINK,
					'load' => 'eager',
				)
			)
		);
	}

	public function test_with_load_on_click_off_the_editor_is_told_so(): void {
		$this->assertFalse( Editor_Api::settings()['loadOnClick'] );
	}

	public function test_the_booking_routes_are_registered(): void {
		$routes = rest_get_server()->get_routes();
		foreach ( array( '/showfm/v1/admin/booking', '/showfm/v1/admin/booking/thank-you-page', '/showfm/v1/admin/booking/report' ) as $route ) {
			$this->assertArrayHasKey( $route, $routes );
		}
	}

	/**
	 * @dataProvider routes
	 *
	 * @param string              $method HTTP method.
	 * @param string              $route  Route.
	 * @param array<string,mixed> $body   Body.
	 */
	public function test_logged_out_requests_are_refused( string $method, string $route, array $body ): void {
		wp_set_current_user( 0 );

		$this->assertSame( 401, $this->dispatch( $method, $route, $body )->get_status() );
		$this->assertNull( Booking::page() );
		$this->assertFalse( Booking::reporting() );
		$this->assertSame( 0, (int) wp_count_posts( 'page' )->publish );
	}

	/**
	 * @dataProvider routes
	 *
	 * @param string              $method HTTP method.
	 * @param string              $route  Route.
	 * @param array<string,mixed> $body   Body.
	 */
	public function test_users_who_cannot_manage_options_are_refused( string $method, string $route, array $body ): void {
		// An editor can publish pages, and still cannot use these routes.
		$editor = self::factory()->user->create( array( 'role' => 'editor' ) );
		wp_set_current_user( $editor );
		$this->assertTrue( current_user_can( 'publish_pages' ) );

		$this->assertSame( 403, $this->dispatch( $method, $route, $body )->get_status() );
		$this->assertNull( Booking::page() );
		$this->assertFalse( Booking::reporting() );
		$this->assertSame( 0, (int) wp_count_posts( 'page' )->publish );
	}

	/**
	 * @return array<string,array{string,string,array<string,mixed>}>
	 */
	public function routes(): array {
		return array(
			'view'        => array( 'GET', '/showfm/v1/admin/booking', array() ),
			'create page' => array( 'POST', '/showfm/v1/admin/booking/thank-you-page', array() ),
			'report'      => array( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) ),
		);
	}

	public function test_an_administrator_who_cannot_publish_pages_cannot_create_the_page(): void {
		$deny = static function ( array $allcaps ): array {
			$allcaps['publish_pages'] = false;
			return $allcaps;
		};
		add_filter( 'user_has_cap', $deny );
		if ( is_multisite() ) {
			revoke_super_admin( $this->admin );
		}
		$this->assertTrue( current_user_can( 'manage_options' ) );
		$this->assertFalse( current_user_can( 'publish_pages' ) );

		$this->assertSame( 403, $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_status() );
		$this->assertNull( Booking::page() );
		$this->assertSame( 0, (int) wp_count_posts( 'page' )->publish );
		// They can still read the tab, which says they cannot create the page.
		$view = $this->dispatch( 'GET', '/showfm/v1/admin/booking' );
		$this->assertSame( 200, $view->get_status() );
		$this->assertFalse( $view->get_data()['canCreate'] );
	}

	public function test_a_cookie_request_without_the_rest_nonce_creates_nothing(): void {
		$GLOBALS['wp_rest_auth_cookie'] = true;

		// The REST API's cookie check, as it runs for every browser request.
		$this->assertTrue( rest_cookie_check_errors( null ) );

		$this->assertSame( 0, get_current_user_id() );
		$this->assertSame( 401, $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_status() );
		$this->assertSame( 401, $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) )->get_status() );
		$this->assertNull( Booking::page() );
		$this->assertFalse( Booking::reporting() );
	}

	public function test_a_cookie_request_with_a_wrong_nonce_is_refused(): void {
		$GLOBALS['wp_rest_auth_cookie'] = true;
		$_REQUEST['_wpnonce']           = 'not-the-nonce';

		$error = rest_cookie_check_errors( null );

		$this->assertWPError( $error );
		$this->assertSame( 'rest_cookie_invalid_nonce', $error->get_error_code() );
		$this->assertSame( 403, $error->get_error_data()['status'] );
	}

	public function test_a_cookie_request_with_the_rest_nonce_creates_the_page(): void {
		$GLOBALS['wp_rest_auth_cookie'] = true;
		$_REQUEST['_wpnonce']           = wp_create_nonce( 'wp_rest' );

		$this->assertTrue( rest_cookie_check_errors( null ) );

		$this->assertSame( 201, $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_status() );
	}

	public function test_create_makes_one_published_page_with_the_thank_you_block_alone(): void {
		$response = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 201, $response->get_status() );
		$this->assertSame( 'no-store, private', $response->get_headers()['Cache-Control'] );
		$data = $response->get_data();
		$this->assertTrue( $data['created'] );
		$page = get_post( $data['page']['id'] );
		$this->assertSame( 'page', $page->post_type );
		$this->assertSame( 'publish', $page->post_status );
		$this->assertSame( 'Thank you', $page->post_title );
		$this->assertSame( '<!-- wp:showfm/booking-receipt /-->', $page->post_content );
		$this->assertSame( $this->admin, (int) $page->post_author );
		$this->assertSame( 'closed', $page->comment_status );
		$this->assertSame( $page->ID, (int) get_option( Booking::PAGE_OPTION ) );
		$this->assertSame( get_permalink( $page ), $data['page']['url'] );
		$this->assertTrue( $data['page']['published'] );
		$this->assertTrue( $data['page']['hasBlock'] );
		$this->assertFalse( $data['report'], 'Creating the page does not turn the report on.' );
		$this->assertStringContainsString( '<showfm-booking-receipt>', apply_filters( 'the_content', $page->post_content ) );
		$this->assertSame( array(), $this->http->requests, 'Creating the page asks show.fm nothing.' );
	}

	public function test_pressing_twice_gives_the_same_page(): void {
		$first  = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		$second = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 201, $first->get_status() );
		$this->assertSame( 200, $second->get_status() );
		$this->assertFalse( $second->get_data()['created'] );
		$this->assertSame( $first->get_data()['page']['id'], $second->get_data()['page']['id'] );
		$this->assertSame( 1, (int) wp_count_posts( 'page' )->publish );
	}

	public function test_a_second_press_never_changes_the_page_an_owner_has_edited(): void {
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		wp_update_post(
			array(
				'ID'           => $id,
				'post_title'   => 'Thanks for booking',
				'post_content' => '<!-- wp:paragraph --><p>See you soon.</p><!-- /wp:paragraph -->',
				'post_status'  => 'draft',
			)
		);

		$second = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 200, $second->get_status() );
		$this->assertSame( $id, $second->get_data()['page']['id'] );
		$page = get_post( $id );
		$this->assertSame( 'Thanks for booking', $page->post_title );
		$this->assertSame( '<!-- wp:paragraph --><p>See you soon.</p><!-- /wp:paragraph -->', $page->post_content );
		$this->assertSame( 'draft', $page->post_status );
		$this->assertFalse( $second->get_data()['page']['published'] );
		$this->assertFalse( $second->get_data()['page']['hasBlock'] );
		$this->assertSame( 1, array_sum( (array) wp_count_posts( 'page' ) ) );
	}

	public function test_create_never_takes_over_a_page_that_is_already_there(): void {
		$existing = self::factory()->post->create(
			array(
				'post_type'    => 'page',
				'post_status'  => 'publish',
				'post_title'   => 'Thank you',
				'post_name'    => 'thank-you',
				'post_content' => 'Mine.',
			)
		);

		$data = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data();

		$this->assertNotSame( $existing, $data['page']['id'] );
		$this->assertSame( 'Mine.', get_post( $existing )->post_content );
		$this->assertSame( 'thank-you', get_post( $existing )->post_name );
		$this->assertSame( 'thank-you-2', get_post( $data['page']['id'] )->post_name );
		$this->assertSame( 2, (int) wp_count_posts( 'page' )->publish );
	}

	/**
	 * @dataProvider gone
	 *
	 * @param callable $remove Takes the page away.
	 */
	public function test_a_page_that_is_gone_or_in_the_bin_is_replaced_by_a_new_one( callable $remove ): void {
		$first = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		$remove( $first );
		$this->assertNull( Booking::page() );

		$second = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 201, $second->get_status() );
		$this->assertNotSame( $first, $second->get_data()['page']['id'] );
		$before = get_post( $first );
		if ( $before && 'page' === $before->post_type ) {
			$this->assertSame( 'trash', $before->post_status, 'The page in the bin stays there.' );
		}
	}

	/**
	 * @return array<string,array{callable}>
	 */
	public function gone(): array {
		return array(
			'in the bin'       => array(
				static function ( int $id ): void {
					wp_trash_post( $id );
				},
			),
			'deleted'          => array(
				static function ( int $id ): void {
					wp_delete_post( $id, true );
				},
			),
			'no longer a page' => array(
				static function ( int $id ): void {
					set_post_type( $id, 'post' );
				},
			),
		);
	}

	public function test_nothing_in_the_request_is_used_for_the_page(): void {
		$other   = self::factory()->post->create(
			array(
				'post_type'    => 'page',
				'post_status'  => 'publish',
				'post_content' => 'Untouched.',
			)
		);
		$request = new WP_REST_Request( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		$request->set_query_params( array( 'id' => $other ) );
		$request->set_body_params(
			array(
				'id'           => $other,
				'ID'           => $other,
				'page'         => $other,
				'title'        => 'Hostile <script>',
				'post_title'   => 'Hostile',
				'content'      => '<script>alert(1)</script>',
				'post_content' => '<script>alert(1)</script>',
				'status'       => 'private',
				'post_status'  => 'draft',
				'slug'         => 'hostile',
				'author'       => 1,
				'report'       => true,
				'name'         => 'Ada',
				'email'        => 'ada@example.com',
			)
		);

		$response = rest_get_server()->dispatch( $request );

		$this->assertSame( 201, $response->get_status() );
		$page = get_post( $response->get_data()['page']['id'] );
		$this->assertNotSame( $other, $page->ID );
		$this->assertSame( 'Thank you', $page->post_title );
		$this->assertSame( Booking::CONTENT, $page->post_content );
		$this->assertSame( 'publish', $page->post_status );
		$this->assertSame( $this->admin, (int) $page->post_author );
		$this->assertSame( 'Untouched.', get_post( $other )->post_content );
		$this->assertFalse( Booking::reporting() );
		$this->assertStringNotContainsString( 'Ada', wp_json_encode( $response->get_data() ) );
	}

	public function test_create_is_refused_while_another_press_holds_the_row(): void {
		add_filter( 'showfm_sync_use_named_lock', '__return_false' );
		$other = new ShowFM\Sync_Lock( Booking::LOCK_OPTION, Booking::LOCK_TTL );
		$this->assertTrue( $other->acquire() );
		try {
			$response = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

			$this->assertSame( 409, $response->get_status() );
			$this->assertSame( 'showfm_busy', $response->get_data()['code'] );
			$this->assertNull( Booking::page() );
			$this->assertSame( 0, (int) wp_count_posts( 'page' )->publish );
		} finally {
			$other->release();
		}

		$this->assertSame( 201, $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_status() );
	}

	public function test_create_is_refused_where_booking_is_not_available(): void {
		showfm_use_test_environment();

		$response = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 409, $response->get_status() );
		$this->assertSame( 'showfm_booking_unavailable', $response->get_data()['code'] );
		$this->assertNull( Booking::page() );
		$this->assertFalse( $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data()['available'] );
	}

	/**
	 * @dataProvider bad_reports
	 *
	 * @param array<string,mixed> $body A body the report route refuses.
	 */
	public function test_a_bad_body_changes_nothing( array $body ): void {
		$response = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', $body );

		$this->assertSame( 400, $response->get_status() );
		$this->assertFalse( Booking::reporting() );
		$this->assertFalse( get_option( Booking::REPORT_OPTION ) );
	}

	/**
	 * @return array<string,array{array<string,mixed>}>
	 */
	public function bad_reports(): array {
		return array(
			'nothing'  => array( array() ),
			'a word'   => array( array( 'report' => 'yes please' ) ),
			'a list'   => array( array( 'report' => array( true ) ) ),
			'a number' => array( array( 'report' => 7 ) ),
			'misnamed' => array( array( 'reporting' => true ) ),
		);
	}

	public function test_the_report_choice_is_saved_and_starts_off(): void {
		$this->connect();
		$this->assertFalse( $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data()['report'] );

		$on = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->assertSame( 200, $on->get_status() );
		$this->assertTrue( $on->get_data()['report'] );
		$this->assertTrue( Booking::reporting() );

		$off = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );
		$this->assertFalse( $off->get_data()['report'] );
		$this->assertFalse( Booking::reporting() );
		$this->assertSame( array(), $this->http->requests, 'Saving the choice asks show.fm nothing.' );
	}

	public function test_reading_the_tab_changes_nothing(): void {
		$before = $this->options_snapshot();

		$view = $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data();

		$this->assertSame(
			array(
				'available'  => true,
				'canCreate'  => true,
				'connected'  => false,
				'report'     => false,
				'reportable' => false,
				'page'       => null,
			),
			$view
		);
		$this->assertSame( $before, $this->options_snapshot() );
	}

	public function test_the_health_report_leaves_the_address_out_until_it_is_turned_on(): void {
		$this->serve_from( 'https://example.org' );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
		$this->assertSame( array( 'plugin_version', 'wp_version', 'php_version', 'last_sync_at', 'sync_error_count' ), array_keys( Health::payload() ) );

		Booking::set_reporting( true );

		$this->assertSame( 'https://example.org/thank-you/', Health::payload()['thank_you_url'] );

		Booking::set_reporting( false );

		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_the_health_report_posts_the_address_in_its_body(): void {
		$this->serve_from( 'https://example.org' );
		$this->connect();
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		Booking::set_reporting( true );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );

		Plugin::health()->report();

		$request = $this->http->requests[0];
		$this->assertSame( 'https://api.show.fm/v1/me/sites/' . self::SITE_ID . '/health', $request['url'] );
		$body = json_decode( $request['args']['body'], true );
		$this->assertSame( 'https://example.org/thank-you/', $body['thank_you_url'] );
		$this->assertSame( array( 'plugin_version', 'wp_version', 'php_version', 'last_sync_at', 'sync_error_count', 'thank_you_url' ), array_keys( $body ) );
	}

	public function test_the_health_report_body_has_no_such_field_when_the_choice_is_off(): void {
		$this->serve_from( 'https://example.org' );
		$this->connect();
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );

		Plugin::health()->report();

		$raw = $this->http->requests[0]['args']['body'];
		$this->assertStringNotContainsString( 'thank_you', $raw );
		$this->assertStringNotContainsString( 'thank-you', $raw );
	}

	/**
	 * @dataProvider unreportable
	 *
	 * @param callable $arrange Changes the site or the page.
	 */
	public function test_the_address_is_left_out_when_it_cannot_be_reported( callable $arrange ): void {
		$this->serve_from( 'https://example.org' );
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		Booking::set_reporting( true );
		$this->assertSame( 'https://example.org/thank-you/', Health::payload()['thank_you_url'] );

		$arrange( $id );

		$payload = Health::payload();
		$this->assertArrayNotHasKey( 'thank_you_url', $payload, 'Left out, not null and not empty.' );
		$this->assertStringNotContainsString( 'thank_you_url', (string) wp_json_encode( $payload ) );
		$this->assertFalse( $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data()['reportable'] );
	}

	/**
	 * @return array<string,array{callable}>
	 */
	public function unreportable(): array {
		return array(
			'a draft'                       => array(
				static function ( int $id ): void {
					wp_update_post(
						array(
							'ID'          => $id,
							'post_status' => 'draft',
						)
					);
				},
			),
			'private'                       => array(
				static function ( int $id ): void {
					wp_update_post(
						array(
							'ID'          => $id,
							'post_status' => 'private',
						)
					);
				},
			),
			'in the bin'                    => array(
				static function ( int $id ): void {
					wp_trash_post( $id );
				},
			),
			'deleted'                       => array(
				static function ( int $id ): void {
					wp_delete_post( $id, true );
				},
			),
			'a site on http'                => array(
				static function (): void {
					foreach ( array( 'pre_option_home', 'pre_option_siteurl' ) as $option ) {
						add_filter(
							$option,
							static function () {
								return 'http://example.org';
							},
							20
						);
					}
				},
			),
			'a permalink on another host'   => array(
				static function (): void {
					add_filter(
						'page_link',
						static function (): string {
							return 'https://elsewhere.example/thank-you/';
						}
					);
				},
			),
			'a permalink on a longer host'  => array(
				static function (): void {
					add_filter(
						'page_link',
						static function (): string {
							return 'https://example.org.elsewhere.example/thank-you/';
						}
					);
				},
			),
			'a permalink with a port'       => array(
				static function (): void {
					add_filter(
						'page_link',
						static function (): string {
							return 'https://example.org:8443/thank-you/';
						}
					);
				},
			),
			'a permalink with a fragment'   => array(
				static function (): void {
					add_filter(
						'page_link',
						static function (): string {
							return 'https://example.org/thank-you/#top';
						}
					);
				},
			),
			'a permalink with dot segments' => array(
				static function (): void {
					add_filter(
						'page_link',
						static function (): string {
							return 'https://example.org/a/../thank-you/';
						}
					);
				},
			),
		);
	}

	public function test_a_site_whose_home_and_wordpress_addresses_differ_reports_the_home_address(): void {
		// WordPress lives in /wp on another host name; visitors see the home address, and
		// that is the address the plugin registers with show.fm.
		$this->serve_from( 'https://www.example.org', 'https://wp.example.org/wp' );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		Booking::set_reporting( true );

		$this->assertSame( 'https://www.example.org', home_url() );
		$this->assertSame( 'https://wp.example.org/wp', get_option( 'siteurl' ) );
		$this->assertSame( 'https://www.example.org/thank-you/', Health::payload()['thank_you_url'] );
		$this->assertStringNotContainsString( 'wp.example.org', (string) wp_json_encode( Health::payload() ) );
	}

	public function test_a_site_in_a_subdirectory_reports_an_address_under_its_path(): void {
		$this->serve_from( 'https://example.org/blog' );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		Booking::set_reporting( true );

		$this->assertSame( 'https://example.org/blog/thank-you/', Health::payload()['thank_you_url'] );

		// An address on the same host but outside the site's own path is not this site's.
		add_filter(
			'page_link',
			static function (): string {
				return 'https://example.org/other/thank-you/';
			}
		);
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
		remove_all_filters( 'page_link' );

		add_filter(
			'page_link',
			static function (): string {
				return 'https://example.org/blogger/thank-you/';
			}
		);
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_a_site_with_plain_permalinks_reports_the_address_with_its_query(): void {
		$this->serve_from( 'https://example.org', '', '' );
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		Booking::set_reporting( true );

		$this->assertSame( 'https://example.org/?page_id=' . $id, Health::payload()['thank_you_url'] );
		$this->assertTrue( $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data()['reportable'] );
	}

	public function test_a_site_with_plain_permalinks_in_a_subdirectory_reports_the_address_under_its_path(): void {
		$this->serve_from( 'https://example.org/blog', '', '' );
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		Booking::set_reporting( true );

		$this->assertSame( 'https://example.org/blog/?page_id=' . $id, Health::payload()['thank_you_url'] );
	}

	public function test_the_address_follows_the_page_when_its_slug_changes(): void {
		$this->serve_from( 'https://example.org' );
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		Booking::set_reporting( true );

		wp_update_post(
			array(
				'ID'        => $id,
				'post_name' => 'thanks',
			)
		);

		$this->assertSame( 'https://example.org/thanks/', Health::payload()['thank_you_url'] );
	}

	public function test_no_page_means_no_address_even_with_the_choice_on(): void {
		$this->serve_from( 'https://example.org' );
		Booking::set_reporting( true );

		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_the_privacy_text_says_what_the_booking_blocks_send_and_keep(): void {
		$text = Privacy::booking();
		$said = array(
			'stays in the page until they send the request. It then goes from the visitor\'s browser straight to book.show.fm',
			'It is not sent to this site\'s server, and this site stores nothing about a guest.',
			'loads show.fm\'s check page from book.show.fm in a frame, and that page loads Cloudflare Turnstile.',
			'Cloudflare then sees the visitor\'s IP address and browser details.',
			'That page\'s address arrives with a reference. The block takes the reference out of the address',
			'A reference works for 10 minutes.',
			'Neither booking block sets a cookie.',
			'in the browser\'s local storage for this site, under the name showfm:booking-time-format',
			'neither requests anything until the site\'s consent tool loads show.fm content',
		);
		foreach ( $said as $phrase ) {
			$this->assertStringContainsString( $phrase, $text );
		}
		$this->assertStringContainsString( $text, Privacy::text() );
		$this->assertStringContainsString( 'When an administrator has turned on "Tell show.fm the address of this page", it also sends the address of the booking thank-you page.', Privacy::text() );
		// The words a site owner or guest reads say "thank-you" and "request".
		foreach ( array( 'receipt', 'Receipt', 'confirmation', 'Confirmation', 'confirmed' ) as $word ) {
			$this->assertStringNotContainsString( $word, $text );
		}
		// The reference can be read until it runs out: nothing says it is used up by one read.
		foreach ( array( 'one-time', 'one time', 'single-use', 'single use', 'only once', 'used once' ) as $word ) {
			$this->assertStringNotContainsString( $word, $text );
		}
	}

	public function test_the_privacy_text_and_the_readme_say_the_same_about_booking(): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );

		// Once, as part of the answer to "What do visitors' browsers request?" in the FAQ.
		$this->assertSame( 1, substr_count( $readme, Privacy::booking() ) );
		$this->assertSame( 1, preg_match( '/^== Frequently Asked Questions ==$.*?^= What do visitors\' browsers request\? =\n(.*?)^= /ms', $readme, $answer ) );
		$this->assertStringContainsString( Privacy::booking(), $answer[1] );
		foreach ( array( 'https://www.cloudflare.com/website-terms/', 'https://www.cloudflare.com/privacypolicy/', 'https://show.fm/terms', 'https://show.fm/privacy', 'book.show.fm', 'challenges.cloudflare.com' ) as $link ) {
			$this->assertStringContainsString( $link, $readme );
		}
	}

	public function test_the_readme_names_both_booking_services_where_wordpress_org_looks_for_them(): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		$this->assertSame( 1, preg_match( '/^== External services ==$(.*?)^== /ms', $readme, $services ) );
		$this->assertSame( 1, preg_match( '/^= show\.fm media \(.*?\) =$(.*?)^= /ms', $services[1], $media ) );
		$this->assertStringContainsString( 'A page with a Booking form loads the show\'s cover on every view', $media[1] );

		foreach ( array( '= show.fm booking (book.show.fm) =', '= Cloudflare Turnstile (challenges.cloudflare.com) =', 'https://www.cloudflare.com/website-terms/', 'https://www.cloudflare.com/privacypolicy/', 'what the visitor typed', 'nothing about a guest is saved on your site' ) as $said ) {
			$this->assertStringContainsString( $said, $services[1] );
		}
		// Each entry that sends a reader on names the question by its title.
		$this->assertSame( 4, substr_count( $services[1], '"What do visitors\' browsers request?" in the FAQ' ) );
		$this->assertStringNotContainsString( 'What visitors\' browsers request', $readme );
	}

	public function test_the_readme_says_what_wordpress_checks_in_a_post_and_what_the_plugin_keeps_out(): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		$this->assertSame( 1, preg_match( '/^== External services ==$(.*?)^== /ms', $readme, $services ) );

		// The booking entry: nothing from the plugin, and the link is kept out of WordPress's checks.
		$this->assertSame( 1, preg_match( '/^= show\.fm booking \(book\.show\.fm\) =$(.*?)^= /ms', $services[1], $booking ) );
		$this->assertStringContainsString(
			'* From your server: nothing from the plugin, and nothing about a guest is saved on your site. WordPress checks the links in a post each time the post is published or saved, and the plugin keeps a Booking form\'s link out of those checks.',
			$booking[1]
		);

		// The players: an entry of its own, which stands alone.
		$this->assertSame( 1, preg_match( '/^= show\.fm show pages \(your show\'s address on show\.fm\) =\n\n(.*?)\n\n^= /ms', $services[1], $pages ) );
		$this->assertSame(
			'The plugin never requests them: it only links to them. WordPress checks the links in a post each time the post is published or saved, and the plugin keeps the addresses its blocks and shortcodes save out of those checks, so a block does not make your server ask that host. A link to a show page that you write in a post yourself is checked by WordPress, as any link in a post is.',
			$pages[1]
		);
		$this->assertSame( 0, substr_count( $readme, 'WordPress itself may' ) );

		// The changelog says which stored enclosure is removed, and which is left.
		$changelog = explode( '== Changelog ==', $readme )[1];
		$this->assertStringContainsString( 'The enclosure that WordPress made of a block\'s two addresses is removed: from a post when it is next saved, and from existing posts in the background after the update. An enclosure that is one whole address is left, also when it is the audio file of a block\'s episode. Enclosures added by a podcasting plugin or by you are not touched.', $changelog );
		$this->assertStringNotContainsString( 'Enclosures that WordPress stored for those blocks before', $readme );
		$this->assertSame( 2, substr_count( $services[1], 'WordPress checks the links in a post each time the post is published or saved, and the plugin keeps' ) );

		// The media entry says of the server what it said before the booking blocks.
		$this->assertSame( 1, preg_match( '/^= show\.fm media \(.*?\) =$(.*?)^= /ms', $services[1], $media ) );
		$this->assertStringContainsString(
			"\n* When, from your server: with \"Use the episode artwork as the featured image\" on (Settings > show.fm > Publishing), the sync downloads each episode's artwork once into the media library.\n",
			$media[1]
		);
	}

	public function test_the_readme_says_where_the_source_code_is_once_in_the_faq_and_unchanged(): void {
		// phpcs:disable WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own files.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		// The paragraph as it stood in the Description, with the bundled version left open.
		$paragraph = str_replace( '{embed}', Assets::VERSION, rtrim( (string) file_get_contents( SHOWFM_DIR . '/tests/fixtures/readme-source-code.txt' ), "\n" ) );
		// phpcs:enable
		// And with the words that came with the booking blocks: a consent tool loads the code too.
		$paragraph = str_replace( 'after a visitor presses a block, and', 'after a visitor presses a block or once the site\'s consent tool loads show.fm content, and', $paragraph, $changed );
		$this->assertSame( 1, $changed );

		$this->assertSame( 1, preg_match( '/^== Frequently Asked Questions ==$.*?^= Where is the plugin\'s source code\? =\n\n(.*?)\n\n^=/ms', $readme, $answer ) );
		$this->assertSame( $paragraph, $answer[1] );
		$this->assertSame( 1, substr_count( $readme, 'The plugin\'s source and build instructions are on GitHub' ) );
		$this->assertSame( 1, substr_count( $readme, 'Where is the plugin\'s source code?' ) );
		$this->assertStringNotContainsString( '**Source code**', $readme );
	}

	public function test_the_readme_stays_within_the_length_wordpress_org_shows(): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		$words  = static function ( string $section ) use ( $readme ): int {
			preg_match( '/^== ' . preg_quote( $section, '/' ) . ' ==$(.*?)(?=^== |\z)/ms', $readme, $found );
			return count( preg_split( '/\s+/', trim( $found[1] ?? '' ), -1, PREG_SPLIT_NO_EMPTY ) );
		};

		// WordPress.org shows "External services" as part of the Description and cuts the
		// two together after 2,500 words, and the FAQ after 5,000. It counts after turning
		// links into HTML, which adds a word for each link, so these stop a little short.
		$this->assertLessThanOrEqual( 2400, $words( 'Description' ) + $words( 'External services' ) );
		$this->assertLessThanOrEqual( 4800, $words( 'Frequently Asked Questions' ) );
		$this->assertGreaterThan( 1500, $words( 'External services' ), 'The section was found.' );
	}

	public function test_the_one_thing_the_form_keeps_is_the_one_the_text_names(): void {
		$chunks = glob( SHOWFM_DIR . '/assets/showfm-embed/chunks/booking-*.js' );
		$this->assertCount( 1, $chunks );
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads a bundled file.
		$source = (string) file_get_contents( $chunks[0] );

		$this->assertStringContainsString( '"showfm:booking-time-format"', $source );
		$this->assertSame( 1, substr_count( $source, 'localStorage.setItem(' ) );
		$this->assertSame( 1, substr_count( $source, 'localStorage.getItem(' ) );
		$this->assertSame( 2, substr_count( $source, 'localStorage' ) );
		foreach ( array( 'sessionStorage', 'indexedDB', 'cookie' ) as $storage ) {
			$this->assertStringNotContainsString( $storage, $source );
		}
	}

	public function test_turning_the_choice_on_queues_one_report_about_a_minute_out(): void {
		$this->connected_site_with_page( false );
		$before = time();

		$response = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 200, $response->get_status() );
		$this->assertSame( 1, $this->waiting() );
		$due = wp_next_scheduled( Health::SOON_HOOK );
		$this->assertGreaterThanOrEqual( $before + Health::SOON_DELAY, $due );
		$this->assertLessThanOrEqual( time() + Health::SOON_DELAY, $due );
		$this->assertSame( 60, Health::SOON_DELAY );
		$this->assertSame( array(), $this->http->requests, 'Saving the choice sends nothing itself.' );
	}

	public function test_turning_the_choice_off_queues_one_report_too(): void {
		$this->connected_site_with_page( true );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );

		$this->assertSame( 1, $this->waiting() );
		$this->assertSame( array(), $this->http->requests );
	}

	public function test_pressing_the_switch_ten_times_queues_one_report(): void {
		$this->connected_site_with_page( false );

		for ( $press = 1; $press <= 10; $press++ ) {
			$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => 1 === $press % 2 ) );
		}

		$this->assertSame( 1, $this->waiting() );
		$this->assertFalse( Booking::reporting(), 'The tenth press turned it off.' );
		$this->assertSame( array(), $this->http->requests );
	}

	public function test_saving_the_choice_it_already_has_queues_nothing(): void {
		$this->connected_site_with_page( true );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 0, $this->waiting() );
	}

	public function test_the_queued_report_is_the_daily_report_with_the_address_when_the_choice_is_on(): void {
		$this->connected_site_with_page( false );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );

		do_action( Health::SOON_HOOK );

		$soon = $this->http->requests[0];
		$this->assertSame( 'https://api.show.fm/v1/me/sites/' . self::SITE_ID . '/health', $soon['url'] );
		$body = json_decode( $soon['args']['body'], true );
		$this->assertSame( 'https://example.org/thank-you/', $body['thank_you_url'] );

		// The daily report, asked the same moment, is the same request.
		$this->http->requests = array();
		$this->http->respond( 200, '{"data":{"recorded":true}}' );
		do_action( Health::HOOK );
		$daily = $this->http->requests[0];
		$this->assertSame( $soon['url'], $daily['url'] );
		$this->assertSame( $soon['args']['body'], $daily['args']['body'] );
		$this->assertSame( $soon['args']['method'], $daily['args']['method'] );
	}

	public function test_the_queued_report_has_no_such_field_when_the_choice_is_off(): void {
		$this->connected_site_with_page( true );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );

		do_action( Health::SOON_HOOK );

		$this->assertSame( 'https://api.show.fm/v1/me/sites/' . self::SITE_ID . '/health', $this->http->requests[0]['url'] );
		$raw = $this->http->requests[0]['args']['body'];
		$this->assertStringNotContainsString( 'thank_you', $raw );
		$this->assertStringNotContainsString( 'thank-you', $raw );
	}

	public function test_the_queued_report_carries_the_choice_as_it_is_when_it_runs(): void {
		$this->connected_site_with_page( false );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );

		do_action( Health::SOON_HOOK );

		$this->assertStringNotContainsString( 'thank_you', $this->http->requests[0]['args']['body'] );
	}

	public function test_a_site_that_is_not_connected_queues_no_report_and_sends_none(): void {
		$this->serve_from( 'https://example.org' );
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];

		// The route refuses to turn it on here, so this is a choice the site got some other way.
		Booking::set_reporting( true );
		wp_update_post(
			array(
				'ID'        => $id,
				'post_name' => 'thanks',
			)
		);
		wp_trash_post( $id );

		$this->assertTrue( Booking::reporting() );
		$this->assertSame( 0, $this->waiting() );

		do_action( Health::SOON_HOOK );

		$this->assertSame( array(), $this->http->requests );
	}

	public function test_the_queued_report_never_moves_or_doubles_the_daily_report(): void {
		$this->connected_site_with_page( false );
		$daily = time() + 6 * HOUR_IN_SECONDS;
		wp_schedule_event( $daily, 'daily', Health::HOOK );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 1, $this->waiting() );
		$this->assertSame( $daily, wp_next_scheduled( Health::HOOK ) );
		$count = 0;
		foreach ( _get_cron_array() as $hooks ) {
			$count += count( $hooks[ Health::HOOK ] ?? array() );
		}
		$this->assertSame( 1, $count );
	}

	public function test_no_report_is_queued_when_the_daily_report_is_itself_due_in_a_few_minutes(): void {
		$this->connected_site_with_page( false );
		$daily = time() + Health::FIRST_RUN_DELAY - 10;
		wp_schedule_event( $daily, 'daily', Health::HOOK );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 0, $this->waiting(), 'The daily report carries the choice.' );
		$this->assertSame( $daily, wp_next_scheduled( Health::HOOK ) );
	}

	public function test_a_refused_report_is_not_tried_again_by_the_queued_report(): void {
		$this->connected_site_with_page( false );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->http->respond( 429, '{"error":{"code":"rate_limited"}}', array( 'retry-after' => '600' ) );

		// WP-Cron takes a single event off its list before it runs it.
		wp_unschedule_hook( Health::SOON_HOOK );
		do_action( Health::SOON_HOOK );

		$this->assertCount( 1, $this->http->requests );
		$this->assertSame( 0, $this->waiting(), 'Nothing is queued again after a refusal.' );

		// While the wait lasts, a second change queues a report that sends nothing.
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );
		$this->assertSame( 1, $this->waiting() );
		wp_unschedule_hook( Health::SOON_HOOK );
		do_action( Health::SOON_HOOK );

		$this->assertCount( 1, $this->http->requests );
		$this->assertSame( 0, $this->waiting() );
		delete_option( ShowFM\Api_Client::RATE_LIMIT_OPTION );
	}

	/**
	 * @dataProvider page_changes
	 *
	 * @param callable $change Changes the page or the site, given the page's id.
	 */
	public function test_a_change_to_the_page_queues_one_report_while_the_choice_is_on( callable $change ): void {
		$id = $this->connected_site_with_page( true );

		$change( $id );

		$this->assertSame( 1, $this->waiting() );
		$this->assertSame( array(), $this->http->requests );
	}

	/**
	 * @dataProvider page_changes
	 *
	 * @param callable $change Changes the page or the site, given the page's id.
	 */
	public function test_a_change_to_the_page_queues_nothing_while_the_choice_is_off( callable $change ): void {
		$id = $this->connected_site_with_page( false );

		$change( $id );

		$this->assertSame( 0, $this->waiting() );
	}

	/**
	 * Changes that move the page's address or take it away.
	 *
	 * @return array<string,array{callable}>
	 */
	public function page_changes(): array {
		return array(
			'unpublished'                 => array(
				static function ( int $id ): void {
					wp_update_post(
						array(
							'ID'          => $id,
							'post_status' => 'draft',
						)
					);
				},
			),
			'made private'                => array(
				static function ( int $id ): void {
					wp_update_post(
						array(
							'ID'          => $id,
							'post_status' => 'private',
						)
					);
				},
			),
			'put in the bin'              => array(
				static function ( int $id ): void {
					wp_trash_post( $id );
				},
			),
			'deleted for good'            => array(
				static function ( int $id ): void {
					wp_delete_post( $id, true );
				},
			),
			'given a new slug'            => array(
				static function ( int $id ): void {
					wp_update_post(
						array(
							'ID'        => $id,
							'post_name' => 'thanks',
						)
					);
				},
			),
			'moved under another page'    => array(
				static function ( int $id ): void {
					$parent = self::factory()->post->create( array( 'post_type' => 'page' ) );
					wp_update_post(
						array(
							'ID'          => $id,
							'post_parent' => $parent,
						)
					);
				},
			),
			'the permalink structure'     => array(
				static function (): void {
					global $wp_rewrite;
					$wp_rewrite->set_permalink_structure( '/%year%/%postname%/' );
				},
			),
			'made the site\'s front page' => array(
				static function ( int $id ): void {
					update_option( 'show_on_front', 'page' );
					update_option( 'page_on_front', $id );
				},
			),
		);
	}

	public function test_a_new_slug_on_the_page_above_it_queues_one_report(): void {
		$id     = $this->connected_site_with_page( true );
		$parent = self::factory()->post->create(
			array(
				'post_type' => 'page',
				'post_name' => 'guests',
			)
		);
		wp_update_post(
			array(
				'ID'          => $id,
				'post_parent' => $parent,
			)
		);
		wp_unschedule_hook( Health::SOON_HOOK );

		wp_update_post(
			array(
				'ID'        => $parent,
				'post_name' => 'visitors',
			)
		);

		$this->assertSame( 1, $this->waiting() );
		$this->assertSame( 'https://example.org/visitors/thank-you/', Health::payload()['thank_you_url'] );
	}

	public function test_publishing_the_page_again_queues_one_report(): void {
		$id = $this->connected_site_with_page( true );
		wp_update_post(
			array(
				'ID'          => $id,
				'post_status' => 'draft',
			)
		);
		wp_unschedule_hook( Health::SOON_HOOK );

		wp_publish_post( $id );

		$this->assertSame( 1, $this->waiting() );
	}

	public function test_a_page_made_while_the_choice_is_on_queues_one_report(): void {
		$id = $this->connected_site_with_page( true );
		wp_delete_post( $id, true );
		wp_unschedule_hook( Health::SOON_HOOK );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$this->assertSame( 1, $this->waiting() );
	}

	public function test_a_change_to_the_pages_words_or_to_another_page_queues_nothing(): void {
		$id    = $this->connected_site_with_page( true );
		$other = self::factory()->post->create( array( 'post_type' => 'page' ) );

		wp_update_post(
			array(
				'ID'           => $id,
				'post_title'   => 'Thanks for asking',
				'post_content' => Booking::CONTENT . '<!-- wp:paragraph --><p>See you soon.</p><!-- /wp:paragraph -->',
			)
		);
		wp_update_post(
			array(
				'ID'        => $other,
				'post_name' => 'somewhere-else',
			)
		);
		wp_trash_post( $other );
		wp_delete_post( $other, true );

		$this->assertSame( 0, $this->waiting() );
	}

	public function test_deactivation_and_uninstall_clear_the_queued_report_with_the_other_events(): void {
		$this->assertContains( Health::SOON_HOOK, Plugin::CRON_HOOKS );

		$this->connected_site_with_page( false );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->assertSame( 1, $this->waiting() );
		Plugin::deactivate();
		$this->assertSame( 0, $this->waiting() );

		Booking::set_reporting( false );
		$this->assertSame( 1, $this->waiting() );
		ShowFM\Uninstaller::clean_site();
		$this->assertSame( 0, $this->waiting() );
	}

	public function test_disconnecting_clears_the_queued_report(): void {
		$this->connected_site_with_page( false );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->assertSame( 1, $this->waiting() );

		Plugin::connect()->disconnect();

		$this->assertSame( 0, $this->waiting() );
	}

	public function test_on_a_network_each_site_queues_and_clears_its_own_report(): void {
		if ( ! is_multisite() ) {
			$this->markTestSkipped( 'Multisite only.' );
		}
		$this->connected_site_with_page( false );
		$other = self::factory()->blog->create();

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 1, $this->waiting() );
		switch_to_blog( $other );
		$elsewhere = $this->waiting();
		// The other site is not connected: its own choice queues nothing.
		Booking::set_reporting( true );
		$unconnected = $this->waiting();
		restore_current_blog();
		$this->assertSame( 0, $elsewhere );
		$this->assertSame( 0, $unconnected );

		Plugin::deactivate( true );

		$this->assertSame( 0, $this->waiting() );
	}

	public function test_disconnecting_turns_the_choice_off_and_a_new_connection_reports_nothing(): void {
		$this->connected_site_with_page( true );
		$this->assertArrayHasKey( 'thank_you_url', Health::payload() );

		Plugin::connect()->disconnect();

		$this->assertFalse( Booking::reporting() );
		$this->assertFalse( get_option( Booking::REPORT_OPTION ), 'The option is gone, not only read as off.' );
		$this->assertNotNull( Booking::page(), 'The page stays.' );

		// Connected again, to this account or another.
		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'd', 64 ), '1c6e7a1f-2d3e-4f4a-9b0c-1d2e3f4a5b6c', 0 ) );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );
		Plugin::health()->report();

		$this->assertFalse( Booking::reporting() );
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
		$this->assertStringNotContainsString( 'thank_you', $this->http->requests[0]['args']['body'] );
		$view = $this->dispatch( 'GET', '/showfm/v1/admin/booking' )->get_data();
		$this->assertFalse( $view['report'], 'The tab shows the switch off.' );
		$this->assertTrue( $view['connected'] );
		$this->assertTrue( $view['reportable'], 'It can be turned on again with a press.' );

		$this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->assertArrayHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_credentials_for_another_site_start_with_the_choice_off(): void {
		$this->connected_site_with_page( true );

		// A key refresh or a reconnect of the same site keeps the choice.
		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'e', 64 ), strtoupper( self::SITE_ID ), 0 ) );
		$this->assertTrue( Booking::reporting() );

		// Another site, registered without a disconnect first, does not.
		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'f', 64 ), '1c6e7a1f-2d3e-4f4a-9b0c-1d2e3f4a5b6c', 0 ) );
		$this->assertFalse( Booking::reporting() );
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_deactivating_keeps_the_choice_as_it_keeps_the_connection(): void {
		$this->connected_site_with_page( true );

		Plugin::deactivate();

		$this->assertTrue( Plugin::connection()->is_connected() );
		$this->assertTrue( Booking::reporting() );
		$this->assertSame( 'https://example.org/thank-you/', Health::payload()['thank_you_url'] );
	}

	public function test_on_a_network_disconnecting_one_site_leaves_anothers_choice_alone(): void {
		if ( ! is_multisite() ) {
			$this->markTestSkipped( 'Multisite only.' );
		}
		$this->connected_site_with_page( true );
		$other = self::factory()->blog->create();
		switch_to_blog( $other );
		update_option( Booking::REPORT_OPTION, true, false );
		restore_current_blog();

		Plugin::connect()->disconnect();

		$this->assertFalse( Booking::reporting() );
		switch_to_blog( $other );
		$elsewhere = get_option( Booking::REPORT_OPTION );
		delete_option( Booking::REPORT_OPTION );
		restore_current_blog();
		$this->assertTrue( (bool) $elsewhere );
	}

	public function test_uninstalling_removes_the_options_and_keeps_the_page(): void {
		$id = $this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' )->get_data()['page']['id'];
		Booking::set_reporting( true );

		ShowFM\Uninstaller::clean_site();

		$this->assertFalse( get_option( Booking::PAGE_OPTION ) );
		$this->assertFalse( get_option( Booking::REPORT_OPTION ) );
		$this->assertSame( 'publish', get_post_status( $id ), 'The page is the site owner\'s: it stays.' );
	}

	public function test_the_readme_says_the_thank_you_page_stays_after_uninstalling(): void {
		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- Reads the plugin's own readme.
		$readme = (string) file_get_contents( SHOWFM_DIR . '/readme.txt' );
		$this->assertSame( 1, preg_match( '/^= What does uninstalling remove\? =\n(.*?)^=/ms', $readme, $answer ) );

		$this->assertStringContainsString( 'The "Thank you" page made on the Booking tab stays too, as your posts do: put it in the bin if you no longer want it.', $answer[1] );
	}

	/**
	 * @dataProvider unreadable_credentials
	 *
	 * @param callable $spoil Makes the stored credentials unreadable.
	 */
	public function test_credentials_saved_over_ones_that_cannot_be_read_start_with_the_choice_off( callable $spoil ): void {
		$this->connected_site_with_page( true );
		$spoil();
		$this->assertNull( Plugin::connection()->site_id(), 'The stored credentials cannot be read.' );
		$this->assertTrue( Booking::reporting(), 'Not being able to read them changes nothing by itself.' );

		// Connected again, to the same site id or another: which site the old ones were for is not known.
		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'd', 64 ), self::SITE_ID, 0 ) );

		$this->assertFalse( get_option( Booking::REPORT_OPTION ) );
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
		$this->http->respond( 200, '{"data":{"recorded":true}}' );
		Plugin::health()->report();
		$this->assertStringNotContainsString( 'thank_you', $this->http->requests[0]['args']['body'] );
	}

	/**
	 * @return array<string,array{callable}>
	 */
	public function unreadable_credentials(): array {
		return array(
			'changed salts'                => array(
				static function (): void {
					add_filter(
						'salt',
						static function () {
							return 'a-completely-different-salt-after-a-rotation';
						}
					);
				},
			),
			'a damaged value'              => array(
				static function (): void {
					$stored      = get_option( Connection::OPTION );
					$stored['c'] = base64_encode( str_repeat( 'x', 64 ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- The stored value's own encoding.
					update_option( Connection::OPTION, $stored, false );
				},
			),
			'a value of the wrong shape'   => array(
				static function (): void {
					update_option( Connection::OPTION, 'not credentials', false );
				},
			),
			'another installs credentials' => array(
				static function (): void {
					// As after a database was copied: sealed with keys this install does not have.
					$salt = static function () {
						return 'the-salt-of-the-install-the-database-came-from';
					};
					add_filter( 'salt', $salt );
					Plugin::connection()->save( self::KEY, str_repeat( 'e', 64 ), '1c6e7a1f-2d3e-4f4a-9b0c-1d2e3f4a5b6c', 0 );
					remove_filter( 'salt', $salt );
					update_option( Booking::REPORT_OPTION, true, false );
				},
			),
		);
	}

	public function test_a_first_connection_starts_with_the_choice_off_whatever_the_option_held(): void {
		$this->serve_from( 'https://example.org' );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );
		update_option( Booking::REPORT_OPTION, true, false );

		$this->connect();

		$this->assertFalse( get_option( Booking::REPORT_OPTION ) );
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
	}

	public function test_the_choice_cannot_be_turned_on_while_the_site_is_not_connected(): void {
		$this->serve_from( 'https://example.org' );
		$this->dispatch( 'POST', '/showfm/v1/admin/booking/thank-you-page' );

		$refused = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 409, $refused->get_status() );
		$this->assertSame( 'showfm_not_connected', $refused->get_data()['code'] );
		$this->assertSame( 'Connect this site to show.fm on the Connection tab first.', $refused->get_data()['message'] );
		$this->assertFalse( get_option( Booking::REPORT_OPTION ), 'Nothing is saved.' );
		$this->assertSame( 0, $this->waiting() );

		// So a connection made afterwards has no choice waiting for it.
		$this->connect();
		$this->assertFalse( Booking::reporting() );
		$this->assertArrayNotHasKey( 'thank_you_url', Health::payload() );
		$this->assertSame( array(), $this->http->requests );
	}

	public function test_the_choice_can_be_turned_off_while_the_site_is_not_connected(): void {
		// A choice the site got some other way, as a value written straight to the option.
		update_option( Booking::REPORT_OPTION, true, false );

		$off = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => false ) );

		$this->assertSame( 200, $off->get_status() );
		$this->assertFalse( $off->get_data()['report'] );
		$this->assertFalse( $off->get_data()['connected'] );
		$this->assertFalse( Booking::reporting() );
	}

	public function test_the_choice_cannot_be_turned_on_over_credentials_that_cannot_be_read(): void {
		$this->connected_site_with_page( false );
		add_filter(
			'salt',
			static function () {
				return 'a-completely-different-salt-after-a-rotation';
			}
		);

		$refused = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );

		$this->assertSame( 409, $refused->get_status() );
		$this->assertFalse( Booking::reporting() );
	}

	public function test_on_a_network_the_choice_is_turned_on_only_on_a_connected_site(): void {
		if ( ! is_multisite() ) {
			$this->markTestSkipped( 'Multisite only.' );
		}
		$this->connected_site_with_page( false );
		$other = self::factory()->blog->create();

		// The other site is not connected, though this one is.
		switch_to_blog( $other );
		$refused   = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$elsewhere = get_option( Booking::REPORT_OPTION );
		restore_current_blog();
		$this->assertSame( 409, $refused->get_status() );
		$this->assertFalse( $elsewhere );
		$this->assertFalse( Booking::reporting(), 'And this site\'s choice is as it was.' );

		$on = $this->dispatch( 'POST', '/showfm/v1/admin/booking/report', array( 'report' => true ) );
		$this->assertSame( 200, $on->get_status() );
		$this->assertTrue( Booking::reporting() );
		switch_to_blog( $other );
		$elsewhere = get_option( Booking::REPORT_OPTION );
		restore_current_blog();
		$this->assertFalse( $elsewhere );
	}

	public function test_on_a_network_credentials_that_cannot_be_read_turn_off_that_sites_choice_alone(): void {
		if ( ! is_multisite() ) {
			$this->markTestSkipped( 'Multisite only.' );
		}
		$this->connected_site_with_page( true );
		$other = self::factory()->blog->create();
		switch_to_blog( $other );
		update_option( Booking::REPORT_OPTION, true, false );
		restore_current_blog();
		$stored      = get_option( Connection::OPTION );
		$stored['c'] = base64_encode( str_repeat( 'x', 64 ) ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- The stored value's own encoding.
		update_option( Connection::OPTION, $stored, false );

		$this->assertTrue( Plugin::connection()->save( self::KEY, str_repeat( 'd', 64 ), self::SITE_ID, 0 ) );

		$this->assertFalse( Booking::reporting() );
		switch_to_blog( $other );
		$elsewhere = get_option( Booking::REPORT_OPTION );
		delete_option( Booking::REPORT_OPTION );
		restore_current_blog();
		$this->assertTrue( (bool) $elsewhere );
	}

	/**
	 * What each part that existed before the booking host makes of a colon with no port.
	 * Nothing here names the booking host, so the same holds on a site without it.
	 *
	 * @dataProvider older_parts_with_a_colon_and_no_port
	 *
	 * @param string      $part  The part of the environment.
	 * @param mixed       $given What the filter gives for it.
	 * @param mixed|false $read  What the plugin reads, or false when the environment is not valid.
	 */
	public function test_a_colon_and_no_port_in_an_older_part_is_read_as_before( string $part, $given, $read ): void {
		$valid = Environment::validate( array( $part => $given ) + showfm_test_environment() );
		if ( false === $read ) {
			$this->assertNull( $valid );
			return;
		}
		$this->assertIsArray( $valid );
		$this->assertSame( $read, $valid[ $part ] );
	}

	/**
	 * @return array<string,array{string,mixed,mixed}>
	 */
	public function older_parts_with_a_colon_and_no_port(): array {
		return array(
			'api'                  => array( 'api', 'https://api.example.test:', 'https://api.example.test' ),
			'api, upper case'      => array( 'api', 'HTTPS://API.EXAMPLE.TEST:', 'https://api.example.test' ),
			'api, and a slash'     => array( 'api', 'https://api.example.test:/', 'https://api.example.test' ),
			'app'                  => array( 'app', 'https://my.example.test:', 'https://my.example.test' ),
			'listen'               => array( 'listen', 'example.test:', false ),
			'media'                => array( 'media', array( 'm.example.test:' ), false ),
			'embed'                => array( 'embed', array( 'embed.example.test:' ), false ),
			'api, a port'          => array( 'api', 'https://api.example.test:443', false ),
			'api, a name'          => array( 'api', 'https://name@api.example.test', false ),
			'api, an at sign only' => array( 'api', 'https://@api.example.test', false ),
		);
	}

	/**
	 * @dataProvider booking_origins_with_a_colon_and_no_port_or_an_at_sign
	 *
	 * @param string $booking What the filter gives for the booking host.
	 */
	public function test_a_booking_origin_with_a_colon_and_no_port_or_an_at_sign_gives_no_booking_host( string $booking ): void {
		// The rest of the environment stands.
		$this->assertSame(
			showfm_test_environment() + array( 'booking' => null ),
			Environment::validate( showfm_test_environment() + array( 'booking' => $booking ) )
		);

		add_filter(
			'showfm_environment',
			static function () use ( $booking ) {
				return showfm_test_environment() + array( 'booking' => $booking );
			}
		);
		$this->assertNull( Environment::booking() );
		$this->assertSame( 'https://api.example.test', Environment::get()['api'] );
		$this->assertSame( '', $this->block( 'booking', array( 'link' => self::LINK ) ) );
		$this->assertSame( '', $this->block( 'booking-receipt' ) );
	}

	/**
	 * @return array<string,array{string}>
	 */
	public function booking_origins_with_a_colon_and_no_port_or_an_at_sign(): array {
		return array(
			'a colon and no port'             => array( 'https://book.example.test:' ),
			'a colon and no port, upper case' => array( 'HTTPS://BOOK.EXAMPLE.TEST:' ),
			'a colon, no port and a slash'    => array( 'https://book.example.test:/' ),
			'an at sign and no name'          => array( 'https://@book.example.test' ),
			'a name'                          => array( 'https://name@book.example.test' ),
			'a name and a password'           => array( 'https://name:word@book.example.test' ),
			'productions host and a colon'    => array( 'https://book.show.fm:' ),
		);
	}

	public function test_productions_own_values_with_such_a_booking_origin_have_no_booking_host_either(): void {
		$valid = Environment::validate( array( 'booking' => 'https://book.show.fm:' ) + Environment::PRODUCTION );
		$this->assertIsArray( $valid );
		$this->assertNull( $valid['booking'] );
		$this->assertSame( Environment::PRODUCTION['api'], $valid['api'] );
	}

	public function test_a_booking_origin_with_a_port_still_makes_the_environment_invalid(): void {
		$this->assertNull( Environment::validate( showfm_test_environment() + array( 'booking' => 'https://book.example.test:8443' ) ) );
	}

	public function test_an_origin_written_as_one_is_kept_as_before(): void {
		$this->assertSame( 'https://api.example.test', Environment::origin( 'https://api.example.test' ) );
		$this->assertSame( 'https://api.example.test', Environment::origin( 'https://api.example.test/' ) );
		$this->assertSame( 'https://api.example.test', Environment::origin( 'HTTPS://API.Example.Test' ) );
		$this->assertSame( showfm_test_environment_with_booking(), Environment::validate( showfm_test_environment_with_booking() ) );
		$this->assertSame( Environment::PRODUCTION, Environment::validate( Environment::PRODUCTION ) );
	}

	/**
	 * @dataProvider near_copies_of_production
	 *
	 * @param array<string,mixed> $change What differs from production's own values.
	 */
	public function test_a_near_copy_of_production_is_another_environment_with_no_booking_host( array $change ): void {
		$copy = $change + Environment::PRODUCTION;

		// Naming production's booking host, as the copy does here, gives it none.
		$valid = Environment::validate( $copy );
		$this->assertIsArray( $valid );
		$this->assertNull( $valid['booking'] );

		// And so does leaving the booking host out.
		unset( $copy['booking'] );
		$this->assertNull( Environment::validate( $copy )['booking'] );

		add_filter(
			'showfm_environment',
			static function () use ( $copy ) {
				return $copy;
			}
		);
		$this->assertNull( Environment::booking() );
		$this->assertSame( '', $this->block( 'booking', array( 'link' => self::LINK ) ) );
	}

	/**
	 * @return array<string,array{array<string,mixed>}>
	 */
	public function near_copies_of_production(): array {
		return array(
			'the media hosts in another order' => array( array( 'media' => array_reverse( Environment::PRODUCTION['media'] ) ) ),
			'one more media host'              => array( array( 'media' => array_merge( Environment::PRODUCTION['media'], array( 'm.example.test' ) ) ) ),
			'one more embed host'              => array( array( 'embed' => array_merge( Environment::PRODUCTION['embed'], array( 'embed.example.test' ) ) ) ),
			'another app'                      => array( array( 'app' => 'https://my.example.test' ) ),
		);
	}

	public function test_the_thank_you_block_can_be_on_a_page_once(): void {
		$registry = WP_Block_Type_Registry::get_instance();

		$this->assertFalse( $registry->get_registered( 'showfm/booking-receipt' )->supports['multiple'] );
		// A page may hold several forms, for several booking links.
		$this->assertArrayNotHasKey( 'multiple', (array) $registry->get_registered( 'showfm/booking' )->supports );
	}

	public function test_two_thank_you_elements_on_one_page_both_render_and_neither_holds_a_guest(): void {
		// The editor allows one. The code editor or two shortcodes can still put two on a page.
		$html = do_shortcode( '[showfm type="booking-receipt"][showfm type="booking-receipt"]' );

		$this->assertSame( 2, substr_count( $html, '<showfm-booking-receipt' ) );
		$this->assertSame( 2, substr_count( $html, 'Thanks. Your request has been sent.' ) );
	}
}
