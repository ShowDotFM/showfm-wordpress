<?php
/**
 * The booking thank-you page and whether its address is reported to show.fm.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * An administrator can have the plugin make one page that holds the thank-you block, and
 * can choose to tell show.fm that page's address in the daily health report. This class
 * keeps the page's id and that choice. It holds nothing about any guest.
 */
final class Booking {

	/** Option holding the id of the page the plugin made. */
	const PAGE_OPTION = 'showfm_thank_you_page';

	/** Option holding the choice to report the page's address. Off unless turned on. */
	const REPORT_OPTION = 'showfm_report_thank_you_page';

	/** Options row that keeps two presses from making two pages. */
	const LOCK_OPTION = 'showfm_thank_you_page_lock';

	/** How long one press may hold that row, in seconds. */
	const LOCK_TTL = 30;

	/** The page's content: the thank-you block alone. */
	const CONTENT = '<!-- wp:showfm/booking-receipt /-->';

	/**
	 * The page the plugin made, while it exists, is a page and is not in the bin.
	 */
	public static function page(): ?\WP_Post {
		$id   = (int) get_option( self::PAGE_OPTION, 0 );
		$post = $id > 0 ? get_post( $id ) : null;
		if ( ! $post instanceof \WP_Post || 'page' !== $post->post_type || 'trash' === $post->post_status ) {
			return null;
		}
		return $post;
	}

	/**
	 * Makes the thank-you page, or returns the one already made. A new page is always a new
	 * post: no existing page is changed. Nothing from a request is used.
	 *
	 * @return array{page:\WP_Post,created:bool}|\WP_Error
	 */
	public static function create_page() {
		$existing = self::page();
		if ( null !== $existing ) {
			return array(
				'page'    => $existing,
				'created' => false,
			);
		}
		$lock = new Sync_Lock( self::LOCK_OPTION, self::LOCK_TTL );
		if ( ! $lock->acquire() ) {
			return new \WP_Error( 'showfm_busy', __( 'The thank-you page is being created. Try again in a moment.', 'showfm' ), array( 'status' => 409 ) );
		}
		try {
			// Another press may have finished while this one waited for the row.
			wp_cache_delete( self::PAGE_OPTION, 'options' );
			$existing = self::page();
			if ( null !== $existing ) {
				return array(
					'page'    => $existing,
					'created' => false,
				);
			}
			$id = wp_insert_post(
				array(
					'post_type'      => 'page',
					'post_status'    => 'publish',
					'post_title'     => __( 'Thank you', 'showfm' ),
					'post_content'   => self::CONTENT,
					'comment_status' => 'closed',
					'ping_status'    => 'closed',
				),
				true
			);
			if ( is_wp_error( $id ) ) {
				return new \WP_Error( 'showfm_page_failed', __( 'The thank-you page couldn’t be created. Try again.', 'showfm' ), array( 'status' => 500 ) );
			}
			update_option( self::PAGE_OPTION, (int) $id, false );
			// A page made while the choice is already on has a new address to report.
			self::report_soon();
			$page = get_post( (int) $id );
			if ( ! $page instanceof \WP_Post ) {
				return new \WP_Error( 'showfm_page_failed', __( 'The thank-you page couldn’t be created. Try again.', 'showfm' ), array( 'status' => 500 ) );
			}
			return array(
				'page'    => $page,
				'created' => true,
			);
		} finally {
			$lock->release();
		}
	}

	/**
	 * Whether an administrator has chosen to report the page's address.
	 */
	public static function reporting(): bool {
		return (bool) get_option( self::REPORT_OPTION, false );
	}

	/**
	 * Saves that choice.
	 *
	 * @param bool $report Whether to report the address.
	 */
	public static function set_reporting( bool $report ): void {
		$changed = self::reporting() !== $report;
		update_option( self::REPORT_OPTION, $report, false );
		if ( $changed ) {
			// Either way: show.fm should hear of "off" as soon as it hears of "on".
			Health::schedule_soon();
		}
	}

	/**
	 * Registers the hooks that notice a change to the page or its address. Runs on
	 * `plugins_loaded`. None of them makes a request: each can only ask for the report that
	 * is sent about a minute later.
	 */
	public static function register(): void {
		add_action( 'transition_post_status', array( self::class, 'status_changed' ), 10, 3 );
		add_action( 'post_updated', array( self::class, 'post_updated' ), 10, 3 );
		add_action( 'deleted_post', array( self::class, 'post_deleted' ) );
		add_action( 'permalink_structure_changed', array( self::class, 'report_soon' ), 10, 0 );
		add_action( 'update_option_show_on_front', array( self::class, 'report_soon' ), 10, 0 );
		add_action( 'update_option_page_on_front', array( self::class, 'report_soon' ), 10, 0 );
	}

	/**
	 * Asks for a report soon, while the choice is on. With it off the address is not in the
	 * report, so a change to the page is nothing show.fm is told.
	 */
	public static function report_soon(): void {
		if ( self::reporting() ) {
			Health::schedule_soon();
		}
	}

	/**
	 * The page is published, unpublished or put in the bin.
	 *
	 * @param string   $new_status Status after the change.
	 * @param string   $old_status Status before it.
	 * @param \WP_Post $post       The post.
	 */
	public static function status_changed( string $new_status, string $old_status, \WP_Post $post ): void {
		if ( $new_status === $old_status || ( 'publish' !== $new_status && 'publish' !== $old_status ) ) {
			return;
		}
		if ( self::page_id() === (int) $post->ID ) {
			self::report_soon();
		}
	}

	/**
	 * The page, or a page above it, has a new slug, a new parent or a new post type: each
	 * changes the page's address.
	 *
	 * @param int      $post_id Post id.
	 * @param \WP_Post $after   The post after the update.
	 * @param \WP_Post $before  The post before it.
	 */
	public static function post_updated( int $post_id, \WP_Post $after, \WP_Post $before ): void {
		if ( ! self::reporting() ) {
			return;
		}
		if ( $after->post_name === $before->post_name && (int) $after->post_parent === (int) $before->post_parent && $after->post_type === $before->post_type ) {
			return;
		}
		$page = self::page_id();
		if ( $page > 0 && ( $post_id === $page || in_array( $post_id, array_map( 'intval', get_post_ancestors( $page ) ), true ) ) ) {
			self::report_soon();
		}
	}

	/**
	 * The page is deleted for good.
	 *
	 * @param int $post_id Post id.
	 */
	public static function post_deleted( int $post_id ): void {
		if ( self::page_id() === $post_id ) {
			self::report_soon();
		}
	}

	/**
	 * The id kept for the page, whether or not the page is still there. 0 for none.
	 */
	private static function page_id(): int {
		return max( 0, (int) get_option( self::PAGE_OPTION, 0 ) );
	}

	/**
	 * The page's address as it would be reported: its permalink, when the page is published
	 * and the address passes the check a synced post's address passes (https, on this site's
	 * own host and under its path). Null otherwise.
	 */
	public static function page_address(): ?string {
		$page = self::page();
		if ( null === $page || 'publish' !== $page->post_status ) {
			return null;
		}
		return Sync::validate_post_url( get_permalink( $page ) );
	}

	/**
	 * The address to put in the health report: the page's, only while the choice is on.
	 */
	public static function reported_address(): ?string {
		return self::reporting() ? self::page_address() : null;
	}

	/**
	 * What the Booking tab shows. Nothing secret, and nothing about a guest.
	 *
	 * @param Connection $connection Connection store.
	 * @return array<string,mixed>
	 */
	public static function view( Connection $connection ): array {
		$page = self::page();
		return array(
			'available'  => null !== Environment::booking(),
			'canCreate'  => current_user_can( 'publish_pages' ),
			'connected'  => $connection->is_connected(),
			'report'     => self::reporting(),
			'reportable' => null !== self::page_address(),
			'page'       => null === $page ? null : array(
				'id'        => $page->ID,
				'title'     => get_the_title( $page ),
				'published' => 'publish' === $page->post_status,
				'hasBlock'  => has_block( 'showfm/booking-receipt', $page ),
				'url'       => (string) get_permalink( $page ),
				'editUrl'   => (string) get_edit_post_link( $page, 'raw' ),
			),
		);
	}
}
