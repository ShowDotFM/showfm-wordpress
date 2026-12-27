<?php
/**
 * REST routes for the settings screen's Booking tab.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * `showfm/v1/admin/booking*`. As with the other admin routes, the REST API's cookie check
 * needs the `wp_rest` nonce, which `@wordpress/api-fetch` sends: without it the request runs
 * as a logged-out user and is refused.
 *
 * - `GET admin/booking`: the tab's data. Reading changes nothing. Needs `manage_options`.
 * - `POST admin/booking/thank-you-page`: makes the thank-you page, or answers with the one
 *   already made. Needs `manage_options` and `publish_pages`. It takes no arguments, and
 *   nothing in the request is used for the page.
 * - `POST admin/booking/report`: saves whether the page's address is reported to show.fm
 *   (`report`, a boolean). Needs `manage_options`.
 */
final class Booking_Endpoint {

	/**
	 * Connection store.
	 *
	 * @var Connection
	 */
	private $connection;

	/**
	 * Builds the routes.
	 *
	 * @param Connection $connection Connection store.
	 */
	public function __construct( Connection $connection ) {
		$this->connection = $connection;
	}

	/**
	 * Registers the routes. Runs on `rest_api_init`.
	 */
	public function register(): void {
		register_rest_route(
			Admin_Endpoint::NAMESPACE,
			'/admin/booking',
			array(
				'methods'             => \WP_REST_Server::READABLE,
				'callback'            => array( $this, 'view' ),
				'permission_callback' => array( Admin_Endpoint::class, 'can_manage' ),
			)
		);
		register_rest_route(
			Admin_Endpoint::NAMESPACE,
			'/admin/booking/thank-you-page',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'create_page' ),
				'permission_callback' => array( self::class, 'can_create_page' ),
			)
		);
		register_rest_route(
			Admin_Endpoint::NAMESPACE,
			'/admin/booking/report',
			array(
				'methods'             => \WP_REST_Server::CREATABLE,
				'callback'            => array( $this, 'report' ),
				'permission_callback' => array( Admin_Endpoint::class, 'can_manage' ),
				'args'                => array(
					'report' => array(
						'type'        => 'boolean',
						'required'    => true,
						'description' => __( 'Whether to tell show.fm the address of the thank-you page.', 'showfm' ),
					),
				),
			)
		);
	}

	/**
	 * Only users who can manage options and publish pages.
	 */
	public static function can_create_page(): bool {
		return current_user_can( Admin::CAPABILITY ) && current_user_can( 'publish_pages' );
	}

	/**
	 * The Booking tab's data.
	 */
	public function view(): \WP_REST_Response {
		return self::private_response( Booking::view( $this->connection ) );
	}

	/**
	 * Makes the thank-you page, or answers with the one already made. 201 for a new page,
	 * 200 for the existing one.
	 *
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function create_page() {
		if ( null === Environment::booking() ) {
			return new \WP_Error( 'showfm_booking_unavailable', __( 'Booking forms aren’t available in the show.fm environment this site uses.', 'showfm' ), array( 'status' => 409 ) );
		}
		$result = Booking::create_page();
		if ( is_wp_error( $result ) ) {
			return $result;
		}
		$response = self::private_response( Booking::view( $this->connection ) + array( 'created' => $result['created'] ) );
		$response->set_status( $result['created'] ? 201 : 200 );
		return $response;
	}

	/**
	 * Saves whether the page's address is reported. It can be turned on only while the site
	 * is connected, so the choice is always made for a connection. It can be turned off at
	 * any time.
	 *
	 * @param \WP_REST_Request $request Request with `report`.
	 * @return \WP_REST_Response|\WP_Error
	 */
	public function report( \WP_REST_Request $request ) {
		$report = true === $request->get_param( 'report' );
		if ( $report && ! $this->connection->is_connected() ) {
			return new \WP_Error( 'showfm_not_connected', __( 'Connect this site to show.fm on the Connection tab first.', 'showfm' ), array( 'status' => 409 ) );
		}
		Booking::set_reporting( $report );
		return self::private_response( Booking::view( $this->connection ) );
	}

	/**
	 * A response no cache keeps.
	 *
	 * @param array<string,mixed> $data Body.
	 */
	private static function private_response( array $data ): \WP_REST_Response {
		$response = new \WP_REST_Response( $data );
		$response->header( 'Cache-Control', 'no-store, private' );
		return $response;
	}
}
