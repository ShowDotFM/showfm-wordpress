<?php
/**
 * Plugin Name: Outgoing request guard for show.fm tests
 * Description: Test only. Keeps the test site's server from asking any other host, and keeps a list of every time it tries. Never shipped.
 * Version: 1.0.0
 * License: GPL-2.0-or-later
 *
 * The browser tests answer the browser's requests themselves. This plugin does the same for
 * the server's. While it is active, a request from the test site's server gets one of four
 * answers:
 *
 * - A request another test plugin has answered keeps that answer.
 * - A request to the site itself goes through.
 * - A request to the show.fm API that no fixture answered gets "not found" here, which is
 *   what the tests' made-up shows and episodes are.
 * - Every other request is refused.
 *
 * The last two kinds are written to a list. wp-env turns this plugin on in the tests site
 * when it makes the site (`.wp-env.json`), so it is on before the first test and stays on
 * between runs. The suite's global setup checks that it is on and empties the list, and
 * the global teardown reads the list: one refused request fails the run, so a test that
 * makes the server ask another host is seen the first time it happens.
 *
 * One group of refused requests does not fail the run: WordPress's own calls to
 * WordPress.org (update checks, the pattern directory, the Dashboard's news and events).
 * WordPress makes them whatever a test does. They are refused like the rest, and listed
 * apart. The hosts are named one by one below.
 *
 * @package ShowFM
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Not `showfm_`: the plugin's own uninstaller removes every option with that prefix.
const SHOWFM_E2E_GUARD_PREFIX = 'e2e_guard_attempt_';

// A host that can never exist, for the setup's check that the guard is on.
const SHOWFM_E2E_GUARD_PROBE = 'https://showfm-e2e-guard.invalid/probe';

// WordPress.org's own services, which WordPress asks by itself. Whole host names: no other
// host of wordpress.org is on the list.
const SHOWFM_E2E_GUARD_WORDPRESS_ORG = array( 'api.wordpress.org', 'downloads.wordpress.org', 'planet.wordpress.org', 'wordpress.org' );

// Option that leaves WordPress's link checks on, for the one test that is about them.
const SHOWFM_E2E_GUARD_LINK_CHECKS = 'e2e_guard_link_checks';

/*
 * WordPress looks at every link in a post when the post is published: it asks each address
 * whether it takes pingbacks and whether it is an audio or video file. Tests whose posts
 * hold plain links to made-up hosts have no reason to start that, so it does not start.
 * The filter below still refuses it if it does.
 *
 * One test turns the checks on (`tests/e2e/link-checks.spec.js`): the plugin keeps the
 * addresses its own blocks and shortcodes save out of them, and that test holds it to it.
 */
if ( ! get_option( SHOWFM_E2E_GUARD_LINK_CHECKS ) ) {
	remove_action( 'publish_post', '_publish_post_hook', 5 );
}

/*
 * When the checks are queued, they run as soon as the request that queued them ends, and
 * not at WordPress's next cron run: by then a test has often deleted its post, and the
 * checks would find nothing to ask about. The filter below then refuses what they ask and
 * writes it to the list.
 */
add_action(
	'shutdown',
	static function () {
		if ( wp_next_scheduled( 'do_pings' ) ) {
			wp_clear_scheduled_hook( 'do_pings' );
			do_action( 'do_pings' );
		}
	}
);

/**
 * The hosts, with their ports, that are the site itself.
 *
 * @return string[]
 */
function showfm_e2e_guard_own(): array {
	$own = array();
	foreach ( array( home_url(), site_url() ) as $address ) {
		$own[] = showfm_e2e_guard_host( $address );
	}
	return array_values( array_unique( array_filter( $own ) ) );
}

/**
 * An address's host and port, in lower case: `localhost:8888`.
 *
 * @param string $address The address.
 */
function showfm_e2e_guard_host( string $address ): string {
	$parts = wp_parse_url( $address );
	if ( ! is_array( $parts ) || empty( $parts['host'] ) ) {
		return '';
	}
	$port = $parts['port'] ?? ( 'http' === strtolower( $parts['scheme'] ?? '' ) ? 80 : 443 );
	return strtolower( $parts['host'] ) . ':' . $port;
}

/**
 * Whether an address is under the show.fm API the plugin would ask.
 *
 * @param string $address The address.
 */
function showfm_e2e_guard_is_api( string $address ): bool {
	$bases = array( 'https://api.show.fm' );
	if ( class_exists( '\ShowFM\Api_Client' ) ) {
		$bases[] = \ShowFM\Api_Client::base_url();
	}
	foreach ( $bases as $base ) {
		if ( 0 === strpos( $address, $base . '/' ) ) {
			return true;
		}
	}
	return false;
}

/**
 * Writes one request to the list. Each is a row of its own, so two requests at the same
 * moment cannot lose one another.
 *
 * @param string              $what    `answered`, `refused`, `wordpress.org` or `probe`.
 * @param string              $address The address asked.
 * @param array<string,mixed> $args    The request's arguments.
 */
function showfm_e2e_guard_note( string $what, string $address, array $args ): void {
	add_option(
		SHOWFM_E2E_GUARD_PREFIX . wp_generate_uuid4(),
		wp_json_encode(
			array(
				'what'   => $what,
				'method' => strtoupper( (string) ( $args['method'] ?? 'GET' ) ),
				'url'    => $address,
				'host'   => showfm_e2e_guard_host( $address ),
				'during' => wp_doing_cron() ? 'cron' : ( empty( $_SERVER['REQUEST_URI'] ) ? 'cli' : esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ) ),
				// The end of the call chain: the functions nearest the request.
				'from'   => substr( wp_debug_backtrace_summary( null, 3 ), -600 ),
			)
		),
		'',
		false
	);
}

/**
 * Every request on the list.
 *
 * @return array<int,array<string,string>>
 */
function showfm_e2e_guard_list(): array {
	global $wpdb;
	$rows = $wpdb->get_col(
		$wpdb->prepare(
			"SELECT option_value FROM {$wpdb->options} WHERE option_name LIKE %s ORDER BY option_id",
			$wpdb->esc_like( SHOWFM_E2E_GUARD_PREFIX ) . '%'
		)
	);
	$list = array();
	foreach ( $rows as $row ) {
		$entry = json_decode( (string) $row, true );
		if ( is_array( $entry ) ) {
			$list[] = $entry;
		}
	}
	return $list;
}

/**
 * Empties the list.
 */
function showfm_e2e_guard_clear(): void {
	global $wpdb;
	$names = $wpdb->get_col(
		$wpdb->prepare(
			"SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE %s",
			$wpdb->esc_like( SHOWFM_E2E_GUARD_PREFIX ) . '%'
		)
	);
	foreach ( $names as $name ) {
		delete_option( $name );
	}
}

add_filter(
	'pre_http_request',
	static function ( $pre, $args, $url ) {
		$address = (string) $url;
		if ( false !== $pre || in_array( showfm_e2e_guard_host( $address ), showfm_e2e_guard_own(), true ) ) {
			return $pre;
		}
		$args = is_array( $args ) ? $args : array();
		if ( showfm_e2e_guard_is_api( $address ) ) {
			showfm_e2e_guard_note( 'answered', $address, $args );
			return array(
				'headers'  => array( 'content-type' => 'application/json' ),
				'body'     => '{"error":{"code":"not_found"}}',
				'response' => array(
					'code'    => 404,
					'message' => 'Not Found',
				),
				'cookies'  => array(),
				'filename' => null,
			);
		}
		$what = 'refused';
		if ( SHOWFM_E2E_GUARD_PROBE === $address ) {
			$what = 'probe';
		} elseif ( in_array( strtolower( (string) wp_parse_url( $address, PHP_URL_HOST ) ), SHOWFM_E2E_GUARD_WORDPRESS_ORG, true ) ) {
			$what = 'wordpress.org';
		}
		showfm_e2e_guard_note( $what, $address, $args );
		return new WP_Error( 'http_request_failed', 'Refused by the test site: its server asks no other host.' );
	},
	PHP_INT_MAX,
	3
);

add_action(
	'rest_api_init',
	static function () {
		$admin = static function () {
			return current_user_can( 'manage_options' );
		};
		register_rest_route(
			'showfm-e2e-guard/v1',
			'/outgoing',
			array(
				array(
					'methods'             => 'GET',
					'permission_callback' => $admin,
					'callback'            => static function () {
						return rest_ensure_response( array( 'requests' => showfm_e2e_guard_list() ) );
					},
				),
				array(
					'methods'             => 'DELETE',
					'permission_callback' => $admin,
					'callback'            => static function () {
						showfm_e2e_guard_clear();
						return rest_ensure_response( array( 'requests' => array() ) );
					},
				),
			)
		);
		// Turns WordPress's link checks on or off for the requests that follow.
		register_rest_route(
			'showfm-e2e-guard/v1',
			'/link-checks',
			array(
				'methods'             => 'POST',
				'permission_callback' => $admin,
				'callback'            => static function ( WP_REST_Request $request ) {
					if ( $request->get_param( 'on' ) ) {
						update_option( SHOWFM_E2E_GUARD_LINK_CHECKS, 1, false );
					} else {
						delete_option( SHOWFM_E2E_GUARD_LINK_CHECKS );
					}
					return rest_ensure_response( array( 'on' => (bool) get_option( SHOWFM_E2E_GUARD_LINK_CHECKS ) ) );
				},
			)
		);
		// Asks a host that cannot exist, to show the setup that such a request is refused.
		register_rest_route(
			'showfm-e2e-guard/v1',
			'/probe',
			array(
				'methods'             => 'POST',
				'permission_callback' => $admin,
				'callback'            => static function () {
					$answer = wp_remote_head( SHOWFM_E2E_GUARD_PROBE );
					return rest_ensure_response(
						array(
							'refused' => is_wp_error( $answer ) && 'Refused by the test site: its server asks no other host.' === $answer->get_error_message(),
						)
					);
				},
			)
		);
	}
);
