<?php
/**
 * Migrate on custom post types: which types are covered, the plugin's own undo, and where
 * the block for a metadata-only player goes.
 *
 * @package ShowFM
 */

use ShowFM\Migration_Admin;
use ShowFM\Migration_Catalogue;
use ShowFM\Migration_Cli;
use ShowFM\Migration_Detectors;
use ShowFM\Migration_Legacy;
use ShowFM\Migration_Post_Types;
use ShowFM\Migration_Scanner;
use ShowFM\Migration_Store;
use ShowFM\Migration_Swap;
use ShowFM\Migration_Undo;
use ShowFM\Migration_Url;
use ShowFM\Migrator;
use ShowFM\Plugin;

/**
 * The episode type here is registered the way Seriously Simple Podcasting 3.18.1 registers
 * its `podcast` type: public, with the editor and without revisions. The stand-in for that
 * plugin's automatic player asks the same filter before it adds one.
 */
class Test_Migration_Post_Types extends WP_UnitTestCase {

	const ROUTE   = '/showfm/v1/admin/migrate';
	const PODCAST = '31111111-2222-4333-8444-555555555555';
	const HELLO   = '11111111-2222-4333-8444-555555555555';
	const SECOND  = '21111111-2222-4333-8444-555555555555';
	const AUDIO   = 'https://media.example/Hello.mp3';
	const AUDIO2  = 'https://media.example/Second.mp3';
	const THIRD   = '41111111-2222-4333-8444-555555555555';
	const AUDIO3  = 'https://media.example/Third.mp3';
	const NOTES   = "<p>Show notes \\ &amp; <b>été</b></p>\r\n<script>var keep = 1;</script>\n";
	const LEGACY  = '<div class="legacy-ssp-player"></div>';

	/**
	 * Engine.
	 *
	 * @var Migrator
	 */
	private $engine;

	/**
	 * HTTP mock, so nothing leaves the test.
	 *
	 * @var ShowFM_Http_Mock
	 */
	private $http;

	public function set_up(): void {
		parent::set_up();
		Plugin::reset();
		$this->http = new ShowFM_Http_Mock();
		wp_set_current_user(
			self::factory()->user->create(
				array(
					'role'         => 'administrator',
					'display_name' => 'Maya Lindgren',
				)
			)
		);
		Plugin::connection()->save( 'showfm_live_POSTTYPES12345678901234567890', str_repeat( 'a', 64 ), self::PODCAST, 0 );
		$this->engine = new Migrator( Plugin::connection(), Plugin::api_client() );
		Migration_Store::clear();
		delete_option( Migration_Catalogue::PENDING );
		delete_option( Migration_Admin::LEASE );
		delete_option( Migration_Admin::PROGRESS );
		WP_CLI::$output = array();
		add_filter( 'the_content', array( $this, 'legacy_ssp_player' ), 9 );
		do_action( 'rest_api_init' );
	}

	public function tear_down(): void {
		$this->http->detach();
		Plugin::connection()->disconnect();
		Plugin::reset();
		foreach ( array( 'podcast', 'film', 'showfm_private', 'showfm_unviewable', 'showfm_no_editor' ) as $type ) {
			if ( post_type_exists( $type ) ) {
				unregister_post_type( $type );
			}
		}
		unset( $GLOBALS['post'] );
		parent::tear_down();
	}

	/**
	 * What Seriously Simple Podcasting 3.18.1 does in `embed_player_in_content()`: ask the
	 * filter, then put its player above or below the content.
	 *
	 * @param string $content Content.
	 */
	public function legacy_ssp_player( $content ) {
		$post = get_post();
		if ( ! $post instanceof WP_Post || '' === (string) get_post_meta( $post->ID, 'audio_file', true ) ) {
			return $content;
		}
		if ( ! apply_filters( 'ssp_show_media_player_in_content', true, $post, $content ) ) {
			return $content;
		}
		return 'below' === get_option( 'ss_podcasting_player_content_location', 'above' ) ? $content . self::LEGACY : self::LEGACY . $content;
	}

	public function test_covered_types_are_public_viewable_and_have_the_editor(): void {
		$this->register_types();

		$this->assertSame( array( 'post', 'page', 'podcast' ), Migration_Post_Types::covered() );
		$this->assertSame( array( 'Posts', 'Pages', 'Episodes' ), Migration_Post_Types::labels( Migration_Post_Types::covered() ) );
	}

	public function test_the_filter_adds_and_removes_types_and_bad_values_are_dropped(): void {
		$this->register_types();
		$filter = static function ( array $types ): array {
			return array_merge( array_diff( $types, array( 'page' ) ), array( 'showfm_private', 'not_registered', 'Bad Name', 7, 'podcast' ) );
		};
		add_filter( 'showfm_migrate_post_types', $filter );

		$this->assertSame( array( 'post', 'podcast', 'showfm_private' ), Migration_Post_Types::covered() );

		remove_filter( 'showfm_migrate_post_types', $filter );
		add_filter( 'showfm_migrate_post_types', '__return_false' );
		$this->assertSame( array(), Migration_Post_Types::covered() );
		$this->assertSame( 0, $this->view()['posts'], 'With no types there is nothing to count, and no broken query.' );
	}

	public function test_a_run_saved_before_the_list_was_stored_means_posts_and_pages(): void {
		$this->assertSame( array( 'post', 'page' ), Migration_Post_Types::stored( array( 'run' => 'old' ) ) );
		$this->assertSame( array( 'podcast', 'gone' ), Migration_Post_Types::stored( array( 'post_types' => array( 'podcast', 'gone', 'podcast', 3 ) ) ), 'A stored type need not still be registered.' );
	}

	public function test_types_outside_the_rule_and_attachments_are_skipped_and_the_filter_changes_the_scan(): void {
		$this->register_types();
		$ids = array();
		foreach ( array( 'post', 'podcast', 'showfm_private', 'showfm_unviewable', 'showfm_no_editor', 'attachment' ) as $type ) {
			$ids[ $type ] = $this->entry( $type, '[powerpress url="' . self::AUDIO . '"]' );
		}

		$state = $this->scan();

		$this->assertSame( array( 'post', 'page', 'podcast' ), $state['post_types'] );
		$this->assertSame( array( $ids['post'], $ids['podcast'] ), $this->reported( $state['run'] ) );
		$this->assertSame( 2, $this->view()['posts'] );

		add_filter(
			'showfm_migrate_post_types',
			static function ( array $types ): array {
				return array_merge( array_diff( $types, array( 'podcast' ) ), array( 'showfm_private' ) );
			}
		);
		$state = $this->scan( true );

		$this->assertSame( array( 'post', 'page', 'showfm_private' ), $state['post_types'] );
		$this->assertSame( array( $ids['post'], $ids['showfm_private'] ), $this->reported( $state['run'] ) );
	}

	public function test_the_post_type_list_is_fixed_when_the_scan_starts(): void {
		$this->register_types();
		register_post_type(
			'film',
			array(
				'public'   => true,
				'supports' => array( 'title', 'editor' ),
			)
		);
		$post    = $this->entry( 'post', '[powerpress url="' . self::AUDIO . '"]' );
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$film    = $this->entry( 'film', '[powerpress url="' . self::AUDIO . '"]' );
		// The scan starts while the film type's plugin is inactive.
		unregister_post_type( 'film' );
		$this->catalogue();
		$state = $this->engine->start();
		$this->assertSame( array( 'post', 'page', 'podcast' ), $state['post_types'] );
		$before = $this->view();
		$this->assertSame( 2, $before['scan']['total'] );
		$this->assertSame( array( 'Posts', 'Pages', 'Episodes' ), $before['types'] );

		// Part way through, that plugin is activated and a filter drops the episode type.
		register_post_type(
			'film',
			array(
				'public'   => true,
				'supports' => array( 'title', 'editor' ),
			)
		);
		$drop = static function ( array $types ): array {
			return array_values( array_diff( $types, array( 'podcast' ) ) );
		};
		add_filter( 'showfm_migrate_post_types', $drop );
		$this->assertSame( array( 'post', 'page', 'film' ), Migration_Post_Types::covered(), 'A new scan would cover other types.' );

		$during = $this->view();
		$this->assertSame( 2, $during['scan']['total'], 'The count is the run’s, not the site’s.' );
		$this->assertSame( array( 'Posts', 'Pages', 'Episodes' ), $during['types'] );
		$state = $this->engine->batch( $state['run'] );
		$this->assertTrue( $state['complete'] );
		$this->assertSame( array( 'post', 'page', 'podcast' ), $state['post_types'] );
		$this->assertSame( array( $post, $episode ), $this->reported( $state['run'] ), 'The film was never scanned.' );
		$this->assertSame( 2, $this->view()['posts'] );

		// A report for a type the dry run never reviewed can't be applied, even if one is stored.
		Migration_Store::put( $state['run'], $this->report( $film ) );
		$refused = $this->engine->swap( $film, array(), $state['run'] );
		$this->assertWPError( $refused );
		$this->assertSame( 'showfm_post_unavailable', $refused->get_error_code() );
		$this->assertStringNotContainsString( 'showfm/player', get_post( $film )->post_content );

		// The type the run did review is still swapped, although a new scan would leave it out.
		$swapped = $this->engine->swap( $episode, array(), $state['run'] );
		$this->assertNotWPError( $swapped );
		$this->assertSame( 'swapped', $swapped['status'] );
		$this->assertStringContainsString( 'showfm/player', get_post( $episode )->post_content );

		// The next scan starts from the list as it is then.
		$this->assertSame( array( 'post', 'page', 'film' ), $this->scan( true )['post_types'] );
	}

	public function test_a_type_that_goes_away_mid_run_is_listed_for_a_check_by_hand_and_never_swapped(): void {
		$this->register_types();
		$episode  = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$reviewed = $this->report( $episode );
		$this->catalogue();
		$state = $this->engine->start();
		unregister_post_type( 'podcast' );

		$this->assertSame( 1, $this->view()['scan']['total'], 'Still counted: the list is fixed.' );
		$state  = $this->engine->batch( $state['run'] );
		$report = Migration_Store::get( $state['run'], $episode );
		$this->assertSame( 'error', $report['status'] );
		$this->assertStringContainsString( 'no longer registered', $report['error'] );
		$this->assertSame( 1, $this->view()['report']['counts']['review'] );

		// Even a report made while the type was registered isn't applied once it has gone.
		$refused = Migration_Swap::apply( Plugin::connection(), $reviewed, array(), array( 'post', 'page', 'podcast' ) );
		$this->assertWPError( $refused );
		$this->assertSame( 'showfm_post_unavailable', $refused->get_error_code() );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
	}

	public function test_a_single_post_scan_accepts_any_covered_type_and_names_the_types_when_it_refuses(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$private = $this->entry( 'showfm_private', '[powerpress url="' . self::AUDIO . '"]' );

		$refused = $this->engine->start( $private );
		$this->assertWPError( $refused );
		$this->assertSame( 'showfm_post_unavailable', $refused->get_error_code() );
		$this->assertStringContainsString( 'post, page, podcast', $refused->get_error_message() );
		$this->assertSame( 0, $this->http->count() );

		$this->catalogue();
		$state = $this->engine->start( $episode );
		$this->assertNotWPError( $state );
		$this->assertSame( $episode, $state['upper'] );
	}

	public function test_a_synced_post_of_a_custom_type_keeps_reporting_as_already_show_fm(): void {
		$this->register_types();
		$synced = $this->entry( 'podcast', '<!-- wp:showfm/player {"episode":"' . self::HELLO . '","podcast":"' . self::PODCAST . '"} /-->' );

		$state = $this->scan();

		$this->assertSame( 'already_showfm', Migration_Store::get( $state['run'], $synced )['items'][0]['status'] );
		$this->assertSame( 'empty', $this->view()['phase'] );
		$this->assertSame( 1, $this->view()['report']['counts']['already'] );
	}

	public function test_a_type_without_revisions_is_counted_scanned_swapped_and_undone_through_the_routes(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->assertFalse( post_type_supports( 'podcast', 'revisions' ) );
		$this->assertMatchesRegularExpression( '~legacy-ssp-player.*Show notes~s', $this->rendered( $episode ), 'The old plugin shows its player above the content.' );

		$intro = $this->dispatch( 'GET' )->get_data();
		$this->assertSame( 1, $intro['posts'] );
		$this->assertSame( array( 'Posts', 'Pages', 'Episodes' ), $intro['types'] );

		$this->catalogue();
		$view = $this->scan_until( 'report' );
		$run  = $view['run'];
		$this->assertSame( 1, $view['report']['counts']['ready'] );
		$this->assertSame( 1, $view['report']['embeds'], 'One metadata-only player.' );
		$ready = $this->rows( $run, 'ready' )['rows'][0];
		$this->assertSame( $episode, $ready['post']['id'] );
		$this->assertSame( 'Seriously Simple Podcasting', $ready['host'] );
		$this->assertSame( 'audio_file field', $ready['ref'] );
		$this->assertSame( 'Audio file', $ready['method'] );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content, 'The dry run changes nothing.' );

		$view = $this->step(
			'/swap',
			array(
				'run'     => $run,
				'confirm' => true,
			)
		);
		$this->assertSame( 'results', $view['phase'] );
		$this->assertSame( 1, $view['swap']['posts'] );
		$this->assertSame( 0, $view['swap']['failed'] );
		$this->assertSame( 0, $view['swap']['undone'] );
		$swapped = Migration_Scanner::fresh( $episode )->post_content;
		$this->assertSame( 1, substr_count( $swapped, '<!-- wp:showfm/player ' ), 'One Player block.' );
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', $swapped );
		$this->assertStringEndsWith( " /-->\n\n" . self::NOTES, $swapped, 'Above the content, where the old player was, and nothing else changed.' );
		$this->assertSame( self::AUDIO, get_post_meta( $episode, 'audio_file', true ), 'The feed keeps its audio.' );
		$this->assertStringNotContainsString( self::LEGACY, $this->rendered( $episode ), 'The old automatic player is no longer output.' );

		$changed = $this->rows( $run, 'changed' )['rows'][0];
		$this->assertSame( 'Seriously Simple Podcasting episode file → show.fm Player', $changed['change'] );
		$this->assertSame( '', $changed['revisionUrl'], 'WordPress has no revision screen for this type.' );
		$this->assertTrue( $changed['canUndo'] );
		$this->assertFalse( $changed['undone'] );

		$requests = $this->http->count();
		$response = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => $run,
				'post' => $episode,
			)
		);
		$this->assertSame( 200, $response->get_status(), wp_json_encode( $response->get_data() ) );
		$this->assertSame( $episode, $response->get_data()['undone'] );
		$this->assertSame( 'results', $response->get_data()['phase'] );
		$this->assertSame( 1, $response->get_data()['swap']['undone'] );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content, 'Byte for byte.' );
		$this->assertMatchesRegularExpression( '~legacy-ssp-player.*Show notes~s', $this->rendered( $episode ), 'The old player is back, above the content.' );
		$this->assertSame( $requests, $this->http->count(), 'Undo makes no request.' );
		$this->assertSame( array(), get_post_meta( $episode, Migration_Undo::META, false ) );
		$this->assertSame( array(), $this->copies( $episode ), 'The copy WordPress could never show is removed once it is restored.' );

		$changed = $this->rows( $run, 'changed' )['rows'][0];
		$this->assertTrue( $changed['undone'] );
		$this->assertFalse( $changed['canUndo'] );
		$this->assertSame( 'undone', $this->rows( $run, 'ready' )['rows'][0]['status'] );

		$again = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => $run,
				'post' => $episode,
			)
		);
		$this->assertSame( 409, $again->get_status() );
		$this->assertSame( 'no_copy', $again->get_data()['data']['reason'] );

		// A swap step for the finished run doesn't swap the post again; a new scan reviews it.
		$this->step(
			'/swap',
			array(
				'run'     => $run,
				'confirm' => true,
			)
		);
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->catalogue();
		$rescan = $this->step( '/scan', array( 'restart' => true ) );
		$this->assertSame( 1, $this->scan_until( 'report', $rescan['run'] )['report']['counts']['ready'] );
	}

	public function test_wp_cli_scans_swaps_and_undoes_a_custom_post_type(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$cli = new Migration_Cli( $this->engine );

		$cli(
			array(),
			array(
				'dry-run' => true,
				'post'    => (string) $episode,
				'format'  => 'json',
			)
		);
		$json = json_decode( implode( "\n", array_column( WP_CLI::$output, 1 ) ), true );
		$this->assertTrue( $json['complete'] );
		$this->assertSame( $episode, $json['reports'][0]['post_id'] );
		$this->assertSame( 'audio_file', $json['reports'][0]['items'][0]['source'] );
		$this->assertSame( 'above', $json['reports'][0]['items'][0]['placement'] );

		WP_CLI::$output = array();
		$cli(
			array(),
			array(
				'yes'    => true,
				'resume' => true,
			)
		);
		$this->assertStringContainsString( "\tSeriously Simple Podcasting\tSwapped\tAudio file\t", implode( "\n", array_column( WP_CLI::$output, 1 ) ) );
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', Migration_Scanner::fresh( $episode )->post_content );

		WP_CLI::$output = array();
		// As WP-CLI calls the command: it fills in the default of --format on every call.
		$cli(
			array(),
			array(
				'undo'   => (string) $episode,
				'format' => 'table',
			)
		);
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( array( 'line', 'Post ' . $episode . ': changed back to the copy saved before the swap.' ), WP_CLI::$output[0] );
		$this->assertSame( 'success', WP_CLI::$output[1][0] );
		$this->assertSame( 'undone', Migration_Store::get( Migration_Store::state()['run'], $episode )['status'] );

		// The saved report is not applied to it again, and the table says what happened.
		WP_CLI::$output = array();
		$cli(
			array(),
			array(
				'yes'    => true,
				'resume' => true,
			)
		);
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertStringContainsString( "\tSeriously Simple Podcasting\tChanged back\tAudio file\t", implode( "\n", array_column( WP_CLI::$output, 1 ) ) );

		WP_CLI::$output = array();
		try {
			$cli( array(), array( 'undo' => (string) $episode ) );
			$this->fail( 'A post with nothing to undo must stop the command with an error.' );
		} catch ( ShowFM_Cli_Halt $halt ) {
			$this->assertStringContainsString( 'could not be changed back', $halt->getMessage() );
			$this->assertSame( 'warning', WP_CLI::$output[0][0] );
			$this->assertStringContainsString( 'Post ' . $episode . ': This post has no copy saved by a swap', WP_CLI::$output[0][1] );
		}
		$this->assertSame( 2, $this->http->count(), 'Only the dry run reads the catalogue.' );
	}

	/**
	 * @dataProvider bad_undo_arguments
	 *
	 * @param array<string,string|bool> $assoc_args Named arguments.
	 * @param string                    $message    Part of the error.
	 */
	public function test_wp_cli_undo_is_validated_before_anything_changes( array $assoc_args, string $message ): void {
		try {
			( new Migration_Cli( $this->engine ) )( array(), $assoc_args );
			$this->fail( 'The command must stop.' );
		} catch ( ShowFM_Cli_Halt $halt ) {
			$this->assertStringContainsString( $message, $halt->getMessage() );
		}
		$this->assertSame( 0, $this->http->count() );
	}

	/**
	 * Undo arguments WP-CLI refuses.
	 *
	 * @return array<string,array{0:array<string,string|bool>,1:string}>
	 */
	public function bad_undo_arguments(): array {
		return array(
			'no value'     => array( array( 'undo' => true ), '--undo=<post ID>' ),
			'not a number' => array( array( 'undo' => '12,abc' ), '--undo=<post ID>' ),
			'zero'         => array( array( 'undo' => '0' ), '--undo=<post ID>' ),
			'with a scan'  => array(
				array(
					'undo'    => '12',
					'dry-run' => true,
				),
				'--undo on its own',
			),
			'with a swap'  => array(
				array(
					'undo' => '12',
					'yes'  => true,
				),
				'--undo on its own',
			),
			'as JSON'      => array(
				array(
					'undo'   => '12',
					'format' => 'json',
				),
				'--undo on its own',
			),
		);
	}

	public function test_wp_cli_undo_needs_an_administrator(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		try {
			( new Migration_Cli( $this->engine ) )( array(), array( 'undo' => '12' ) );
			$this->fail( 'An editor must be refused.' );
		} catch ( ShowFM_Cli_Halt $halt ) {
			$this->assertStringContainsString( '--user', $halt->getMessage() );
		}
	}

	public function test_undo_refuses_a_post_edited_after_the_swap_and_says_so(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$run = $this->scan_until( 'report' )['run'];
		$this->step(
			'/swap',
			array(
				'run'     => $run,
				'confirm' => true,
			)
		);
		$edited = Migration_Scanner::fresh( $episode )->post_content . '<p>A correction.</p>';
		$this->store( $episode, $edited );

		$response = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => $run,
				'post' => $episode,
			)
		);

		$this->assertSame( 409, $response->get_status() );
		$this->assertSame( 'edited', $response->get_data()['data']['reason'] );
		$this->assertSame( 'This post was edited after the swap, so undoing would overwrite that edit. It wasn’t changed.', $response->get_data()['message'] );
		$this->assertSame( 'results', $response->get_data()['data']['view']['phase'] );
		$this->assertSame( $edited, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertCount( 1, $this->copies( $episode ), 'The saved copy stays.' );
		$this->assertSame( 'swapped', Migration_Store::get( $run, $episode )['status'] );

		$direct = $this->engine->undo( $episode );
		$this->assertWPError( $direct );
		$this->assertSame( 'showfm_undo_edited', $direct->get_error_code() );

		// Taking the edit out again makes the post what the swap wrote, so Undo works.
		$this->store( $episode, substr( $edited, 0, -strlen( '<p>A correction.</p>' ) ) );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
	}

	public function test_undo_never_overwrites_an_edit_that_lands_at_the_write(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->assertNotWPError( Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) ) );
		$race = function ( $query ) use ( $episode, &$race ) {
			global $wpdb;
			if ( 0 === strpos( $query, "UPDATE {$wpdb->posts} SET post_content" ) ) {
				remove_filter( 'query', $race );
				$this->store( $episode, 'An edit from the editor.' );
			}
			return $query;
		};
		add_filter( 'query', $race );

		$result = $this->engine->undo( $episode );

		remove_filter( 'query', $race );
		$this->assertWPError( $result );
		$this->assertSame( 'showfm_undo_edited', $result->get_error_code() );
		$this->assertSame( 'An edit from the editor.', Migration_Scanner::fresh( $episode )->post_content );
	}

	public function test_the_saved_copy_survives_later_saves_on_a_type_without_revisions_and_is_read_back_in_code(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->assertFalse( wp_revisions_enabled( get_post( $episode ) ) );

		$result = Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );

		$this->assertSame( 'swapped', $result['status'] );
		$this->assertSame( '', $result['revision_url'] );
		$copy = wp_get_post_revision( $result['revision_id'] );
		$this->assertInstanceOf( WP_Post::class, $copy );
		$this->assertSame( $episode, $copy->post_parent );
		$this->assertSame( self::NOTES, $copy->post_content, 'An exact copy, written without revision support.' );

		// Ordinary saves afterwards: WordPress neither adds a revision nor prunes this one.
		wp_update_post(
			array(
				'ID'         => $episode,
				'post_title' => 'A new title',
			)
		);
		wp_update_post(
			array(
				'ID'           => $episode,
				'post_excerpt' => 'A new excerpt',
			)
		);
		wp_save_post_revision( $episode );
		clean_post_cache( $result['revision_id'] );
		$this->assertSame( array( $result['revision_id'] ), $this->copies( $episode ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $result['revision_id'] )->post_content );
	}

	public function test_with_revisions_switched_off_the_swap_goes_ahead_and_the_plugins_undo_restores_it(): void {
		$post = $this->entry( 'post', "Before\n[powerpress url=\"" . self::AUDIO . '"]' . "\nAfter <script>keep()</script>" );
		$was  = Migration_Scanner::fresh( $post )->post_content;
		add_filter( 'wp_revisions_to_keep', '__return_zero' );
		try {
			$result = Migration_Swap::apply( Plugin::connection(), $this->report( $post ) );

			$this->assertNotWPError( $result );
			$this->assertSame( 'swapped', $result['status'] );
			$this->assertSame( '', $result['revision_url'], 'WordPress won’t open a revision while revisions are off.' );
			$this->assertStringContainsString( '<!-- wp:showfm/player ', Migration_Scanner::fresh( $post )->post_content );
			$this->assertTrue( Migration_Undo::has( $post ) );

			$this->assertNotWPError( $this->engine->undo( $post ) );
			$this->assertSame( $was, Migration_Scanner::fresh( $post )->post_content );
			$this->assertSame( array(), $this->copies( $post ) );
		} finally {
			remove_filter( 'wp_revisions_to_keep', '__return_zero' );
		}
	}

	public function test_a_post_keeps_its_revision_link_and_its_revision_and_is_restored_exactly(): void {
		$post = $this->entry( 'post', "Before\n[powerpress url=\"" . self::AUDIO . '"]' . "\nAfter <script>keep()</script>" );
		$was  = Migration_Scanner::fresh( $post )->post_content;

		$result = Migration_Swap::apply( Plugin::connection(), $this->report( $post ) );

		$this->assertStringContainsString( 'revision.php?revision=' . $result['revision_id'], $result['revision_url'] );
		$this->assertNotWPError( $this->engine->undo( $post ) );
		$this->assertSame( $was, Migration_Scanner::fresh( $post )->post_content, 'Exactly, scripts included, on multisite too.' );
		$this->assertSame( $was, Migration_Scanner::fresh( $result['revision_id'] )->post_content, 'Where revisions are on, the copy stays as history.' );
		$this->assertFalse( Migration_Undo::has( $post ) );
	}

	public function test_two_swaps_of_one_post_undo_one_at_a_time(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', 'Notes', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$first   = Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$this->assertSame( 'swapped', $first['status'] );
		$once = Migration_Scanner::fresh( $episode )->post_content;
		$this->assertStringStartsWith( "Notes\n\n<!-- wp:showfm/player ", $once );

		// A later scan finds another player on the same post.
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );
		$second = Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$this->assertSame( 'swapped', $second['status'] );
		$twice = Migration_Scanner::fresh( $episode )->post_content;
		$this->assertSame( 2, substr_count( $twice, '<!-- wp:showfm/player ' ) );
		$this->assertCount( 2, get_post_meta( $episode, Migration_Undo::META, false ) );

		$this->assertSame( $second['revision_id'], $this->engine->undo( $episode )['revision_id'] );
		$this->assertSame( $once, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( $first['revision_id'], $this->engine->undo( $episode )['revision_id'] );
		$this->assertSame( 'Notes', Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
	}

	public function test_an_edit_between_two_swaps_leaves_only_the_later_one_to_undo(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', 'Notes', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$edited = Migration_Scanner::fresh( $episode )->post_content . "\n\nA correction.";
		$this->store( $episode, $edited );
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$this->assertCount( 1, get_post_meta( $episode, Migration_Undo::META, false ), 'The first swap can no longer be undone, so its record goes.' );
		$this->assertCount( 1, $this->copies( $episode ), 'So does its copy, which WordPress would never show for this type.' );

		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $edited, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
	}

	public function test_undo_says_so_when_the_saved_copy_has_gone(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$result  = Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$swapped = Migration_Scanner::fresh( $episode )->post_content;
		wp_delete_post_revision( $result['revision_id'] );

		$undo = $this->engine->undo( $episode );

		$this->assertWPError( $undo );
		$this->assertSame( 'showfm_undo_missing', $undo->get_error_code() );
		$this->assertStringContainsString( 'no longer exists', $undo->get_error_message() );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content );
	}

	public function test_undo_needs_an_admin_who_can_edit_the_post_and_a_free_run_but_no_connection(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$run = $this->scan_until( 'report' )['run'];
		$this->step(
			'/swap',
			array(
				'run'     => $run,
				'confirm' => true,
			)
		);
		$swapped = Migration_Scanner::fresh( $episode )->post_content;
		$params  = array(
			'run'  => $run,
			'post' => $episode,
		);
		$maya    = get_current_user_id();

		// An editor can't reach the route at all.
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'editor' ) ) );
		$this->assertSame( 403, $this->dispatch( 'POST', '/undo', $params )->get_status() );
		$this->assertSame( 'showfm_forbidden', $this->engine->undo( $episode )->get_error_code() );

		// An administrator who can't edit this post is refused for it.
		wp_set_current_user( $maya );
		$deny = static function ( $caps, $cap, $user_id, $args ) use ( $episode ) {
			return 'edit_post' === $cap && (int) ( $args[0] ?? 0 ) === $episode ? array( 'do_not_allow' ) : $caps;
		};
		add_filter( 'map_meta_cap', $deny, 10, 4 );
		$forbidden = $this->dispatch( 'POST', '/undo', $params );
		remove_filter( 'map_meta_cap', $deny, 10 );
		$this->assertSame( 403, $forbidden->get_status() );
		$this->assertSame( 'forbidden', $forbidden->get_data()['data']['reason'] );

		// Another admin's scan or swap is running.
		$other = self::factory()->user->create(
			array(
				'role'         => 'administrator',
				'display_name' => 'Tomás Rey',
			)
		);
		update_option(
			Migration_Admin::LEASE,
			array(
				'user'  => $other,
				'until' => time() + 60,
			),
			false
		);
		$busy = $this->dispatch( 'POST', '/undo', $params );
		$this->assertSame( 409, $busy->get_status() );
		$this->assertSame( 'busy', $busy->get_data()['data']['reason'] );
		$this->assertStringContainsString( 'Tomás Rey', $busy->get_data()['message'] );
		try {
			( new Migration_Cli( $this->engine ) )( array(), array( 'undo' => (string) $episode ) );
			$this->fail( 'WP-CLI must wait for the admin running the tab.' );
		} catch ( ShowFM_Cli_Halt $halt ) {
			$this->assertStringContainsString( 'Tomás Rey is already running a scan or swap', WP_CLI::$output[0][1] );
		}
		delete_option( Migration_Admin::LEASE );

		// The screen shows a run that has since changed.
		$stale = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => '51111111-2222-4333-8444-555555555555',
				'post' => $episode,
			)
		);
		$this->assertSame( 409, $stale->get_status() );
		$this->assertSame( 'stale', $stale->get_data()['data']['reason'] );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content, 'Nothing so far changed the post.' );

		// A lapsed key doesn't stop an admin undoing.
		Plugin::connection()->disconnect();
		$response = $this->dispatch( 'POST', '/undo', $params );
		$this->assertSame( 200, $response->get_status(), wp_json_encode( $response->get_data() ) );
		$this->assertFalse( $response->get_data()['connected'] );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
	}

	/**
	 * @dataProvider bad_undo_requests
	 *
	 * @param array<string,mixed> $params Parameters.
	 */
	public function test_the_undo_route_validates_its_input( array $params ): void {
		$this->assertSame( 400, $this->dispatch( 'POST', '/undo', $params )->get_status() );
	}

	/**
	 * Undo requests the schema refuses.
	 *
	 * @return array<string,array{0:array<string,mixed>}>
	 */
	public function bad_undo_requests(): array {
		$run = '51111111-2222-4333-8444-555555555555';
		return array(
			'no run'   => array( array( 'post' => 1 ) ),
			'bad run'  => array(
				array(
					'run'  => 'not-a-run',
					'post' => 1,
				),
			),
			'no post'  => array( array( 'run' => $run ) ),
			'post 0'   => array(
				array(
					'run'  => $run,
					'post' => 0,
				),
			),
			'post abc' => array(
				array(
					'run'  => $run,
					'post' => 'abc',
				),
			),
		);
	}

	public function test_uninstall_removes_the_undo_records_and_keeps_the_posts_and_their_saved_copies(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$result  = Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$swapped = Migration_Scanner::fresh( $episode )->post_content;

		ShowFM\Uninstaller::clean_site();

		$this->assertSame( array(), get_post_meta( $episode, Migration_Undo::META, false ) );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $result['revision_id'] )->post_content );
	}

	public function test_seriously_simple_podcasting_above_is_its_default_and_puts_the_block_first(): void {
		// Seriously Simple Podcasting is set to use posts for episodes.
		update_option( 'ss_podcasting_use_post_types', array( 'post' ) );
		$post = $this->entry( 'post', 'Before', array( 'audio_file' => self::AUDIO ) );
		foreach ( array( null, 'above', 'somewhere' ) as $setting ) {
			if ( null === $setting ) {
				delete_option( 'ss_podcasting_player_content_location' );
			} else {
				update_option( 'ss_podcasting_player_content_location', $setting );
			}
			$item = Migration_Detectors::detect( get_post( $post ) )[0];
			$this->assertSame( 'above', $item['placement'], (string) $setting );
			$this->assertSame( 0, $item['offset'] );
			$this->assertSame( 0, $item['length'] );
		}

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $post ) )['status'] );

		$content = Migration_Scanner::fresh( $post )->post_content;
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', $content );
		$this->assertStringEndsWith( " /-->\n\nBefore", $content );
		$this->assertFalse( Migration_Legacy::ssp( true, get_post( $post ) ) );
	}

	public function test_seriously_simple_podcasting_below_puts_the_block_last(): void {
		// Seriously Simple Podcasting is set to use posts for episodes.
		update_option( 'ss_podcasting_use_post_types', array( 'post' ) );
		update_option( 'ss_podcasting_player_content_location', 'below' );
		$post = $this->entry( 'post', 'Before', array( 'audio_file' => self::AUDIO ) );
		$item = Migration_Detectors::detect( get_post( $post ) )[0];
		$this->assertSame( 'below', $item['placement'] );
		$this->assertSame( strlen( 'Before' ), $item['offset'] );
		$this->assertMatchesRegularExpression( '~Before.*legacy-ssp-player~s', $this->rendered( $post ) );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $post ) )['status'] );

		$content = Migration_Scanner::fresh( $post )->post_content;
		$this->assertStringStartsWith( "Before\n\n<!-- wp:showfm/player ", $content );
		$this->assertStringEndsWith( ' /-->', $content );
	}

	public function test_powerpress_below_is_its_default_and_puts_the_block_last(): void {
		$this->register_types();
		foreach ( array( false, array(), array( 'display_player' => 1 ), array( 'display_player' => '1' ), array( 'display_player' => 0 ) ) as $general ) {
			if ( false === $general ) {
				delete_option( 'powerpress_general' );
			} else {
				update_option( 'powerpress_general', $general );
			}
			$this->assertSame( 'below', Migration_Legacy::placement( 'powerpress' ), wp_json_encode( $general ) );
		}
		// PowerPress as installed: no saved settings, so its player is on, below the content.
		delete_option( 'powerpress_general' );
		$episode = $this->entry( 'podcast', 'Before', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$item    = Migration_Detectors::detect( get_post( $episode ) )[0];
		$this->assertSame( 'below', $item['placement'] );
		$this->assertSame( strlen( 'Before' ), $item['offset'] );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );

		$this->assertStringStartsWith( "Before\n\n<!-- wp:showfm/player ", Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( 1, $this->powerpress_setting( $episode )['disable_appearance'] ?? 0, 'PowerPress’s automatic player is off for this post, on a custom type too.' );
	}

	public function test_powerpress_above_puts_the_block_first(): void {
		$this->register_types();
		foreach ( array( 2, '2' ) as $stored ) {
			update_option( 'powerpress_general', array( 'display_player' => $stored ) );
			$this->assertSame( 'above', Migration_Legacy::placement( 'powerpress' ) );
		}
		$episode = $this->entry( 'podcast', 'Before', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$item    = Migration_Detectors::detect( get_post( $episode ) )[0];
		$this->assertSame( 'above', $item['placement'] );
		$this->assertSame( 0, $item['offset'] );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );

		$content = Migration_Scanner::fresh( $episode )->post_content;
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', $content );
		$this->assertStringEndsWith( " /-->\n\nBefore", $content );
		$this->assertSame( 1, $this->powerpress_setting( $episode )['disable_appearance'] ?? 0 );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertArrayNotHasKey( 'disable_appearance', $this->powerpress_setting( $episode ), 'Undo brings PowerPress’s player back.' );
	}

	public function test_two_metadata_only_players_on_the_same_side_keep_their_order(): void {
		// Seriously Simple Podcasting is set to use posts for episodes.
		update_option( 'ss_podcasting_use_post_types', array( 'post' ) );
		$meta = array(
			'enclosure'  => self::AUDIO . "\n123\naudio/mpeg",
			'audio_file' => self::AUDIO2,
		);
		update_option( 'ss_podcasting_player_content_location', 'below' );
		$below = $this->entry( 'post', 'Notes', $meta );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $below ) )['status'] );
		$content = Migration_Scanner::fresh( $below )->post_content;
		$this->assertStringStartsWith( "Notes\n\n<!-- wp:showfm/player ", $content );
		$this->assertLessThan( strpos( $content, self::SECOND ), strpos( $content, self::HELLO ) );

		update_option( 'ss_podcasting_player_content_location', 'above' );
		update_option( 'powerpress_general', array( 'display_player' => 2 ) );
		$above = $this->entry( 'post', 'Notes', $meta );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $above ) )['status'] );
		$content = Migration_Scanner::fresh( $above )->post_content;
		$this->assertStringEndsWith( " /-->\n\nNotes", $content );
		$this->assertLessThan( strpos( $content, self::SECOND ), strpos( $content, self::HELLO ) );
		$this->assertSame( 2, substr_count( $content, '<!-- wp:showfm/player ' ) );
	}

	public function test_a_position_changed_after_the_scan_makes_the_report_stale(): void {
		// Seriously Simple Podcasting is set to use posts for episodes.
		update_option( 'ss_podcasting_use_post_types', array( 'post' ) );
		$post   = $this->entry( 'post', 'Before', array( 'audio_file' => self::AUDIO ) );
		$report = $this->report( $post );
		$this->assertSame( 'above', $report['evidence'][0]['placement'], 'The placement is part of the evidence.' );
		update_option( 'ss_podcasting_player_content_location', 'below' );

		$result = Migration_Swap::apply( Plugin::connection(), $report );

		$this->assertWPError( $result );
		$this->assertSame( 'showfm_stale_report', $result->get_error_code() );
		$this->assertSame( 'Before', Migration_Scanner::fresh( $post )->post_content );
		$this->assertSame( array(), $this->copies( $post ) );
	}

	public function test_a_block_placed_above_goes_before_a_player_that_starts_the_content(): void {
		// Seriously Simple Podcasting is set to use posts for episodes.
		update_option( 'ss_podcasting_use_post_types', array( 'post' ) );
		$embed = '[powerpress url="' . self::AUDIO . '"]';
		$post  = $this->entry( 'post', $embed . 'Notes', array( 'audio_file' => self::AUDIO2 ) );

		$report = $this->report( $post );
		$this->assertSame( array( 'content', 'audio_file' ), array_column( $report['items'], 'source' ) );
		$this->assertSame( array( 0, 0 ), array_column( $report['items'], 'offset' ) );
		$this->assertSame( array( 'matched', 'matched' ), array_column( $report['items'], 'status' ) );
		$result = Migration_Swap::apply( Plugin::connection(), $report );

		$this->assertSame( array( 1, 2 ), $result['swapped'] );
		$episodes = array();
		foreach ( parse_blocks( Migration_Scanner::fresh( $post )->post_content ) as $block ) {
			if ( 'showfm/player' === $block['blockName'] ) {
				$episodes[] = $block['attrs']['episode'];
			}
		}
		$this->assertSame( array( self::SECOND, self::HELLO ), $episodes, 'The metadata-only player’s block is first, then the shortcode’s.' );
		$this->assertStringEndsWith( ' /-->Notes', Migration_Scanner::fresh( $post )->post_content, 'The shortcode’s bytes were replaced, and only those.' );
		$this->assertStringNotContainsString( '[powerpress', Migration_Scanner::fresh( $post )->post_content );
	}

	public function test_three_swaps_of_one_post_undo_back_to_the_original_bytes(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$once = Migration_Scanner::fresh( $episode )->post_content;

		// Two later scans each find another player on the same post, with no edit between.
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$twice = Migration_Scanner::fresh( $episode )->post_content;
		add_post_meta( $episode, 'enclosure', self::AUDIO3 . "\n123\naudio/mpeg" );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$this->assertSame( 3, substr_count( Migration_Scanner::fresh( $episode )->post_content, '<!-- wp:showfm/player ' ) );

		$this->assertCount( 3, get_post_meta( $episode, Migration_Undo::META, false ), 'Every swap in the unbroken chain keeps its record.' );
		$this->assertCount( 3, $this->copies( $episode ), 'And its copy, the first being the post before any migration.' );

		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $twice, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $once, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content, 'Back to the original, byte for byte.' );

		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
		$this->assertSame( array(), $this->copies( $episode ) );
	}

	public function test_a_third_swap_after_the_post_was_put_back_without_undo_still_undoes_to_the_original_bytes(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$once = Migration_Scanner::fresh( $episode )->post_content;
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$this->assertCount( 2, $this->copies( $episode ) );

		// The post goes back to exactly what the first swap wrote, by some means other than
		// Undo: an import, a restored backup, an editor pasting the earlier content.
		$this->store( $episode, $once );
		delete_post_meta( $episode, 'audio_file' );
		add_post_meta( $episode, 'enclosure', self::AUDIO3 . "\n123\naudio/mpeg" );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$this->assertSame( 2, substr_count( Migration_Scanner::fresh( $episode )->post_content, '<!-- wp:showfm/player ' ) );

		$this->assertCount( 2, get_post_meta( $episode, Migration_Undo::META, false ), 'The second swap’s record goes; the first is still on the way back to the original.' );
		$this->assertCount( 2, $this->copies( $episode ), 'The copy of the original is kept.' );

		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $once, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content, 'Back to the original, byte for byte.' );
		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
		$this->assertSame( array(), $this->copies( $episode ) );
	}

	public function test_an_edit_after_two_swaps_drops_both_records_at_the_next_swap(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', 'Notes', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );
		Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$edited = Migration_Scanner::fresh( $episode )->post_content . "\n\nA correction.";
		$this->store( $episode, $edited );
		add_post_meta( $episode, 'enclosure', self::AUDIO3 . "\n123\naudio/mpeg" );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );

		$this->assertCount( 1, get_post_meta( $episode, Migration_Undo::META, false ), 'Neither swap before the edit can be undone any more.' );
		$this->assertCount( 1, $this->copies( $episode ) );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $edited, Migration_Scanner::fresh( $episode )->post_content, 'Undo stops at the edit and keeps it.' );
		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
	}

	public function test_an_edit_in_the_middle_of_three_swaps_drops_only_the_records_before_it(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', 'Notes', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		$edited = Migration_Scanner::fresh( $episode )->post_content . "\n\nA correction.";
		$this->store( $episode, $edited );
		add_post_meta( $episode, 'audio_file', self::AUDIO2 );
		Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) );
		add_post_meta( $episode, 'enclosure', self::AUDIO3 . "\n123\naudio/mpeg" );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );

		$this->assertCount( 2, get_post_meta( $episode, Migration_Undo::META, false ), 'The two swaps since the edit; the one before it can never be undone.' );
		$this->assertCount( 2, $this->copies( $episode ) );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( $edited, Migration_Scanner::fresh( $episode )->post_content, 'Undo stops at the edit and keeps it.' );
		$this->assertSame( 'showfm_undo_missing', $this->engine->undo( $episode )->get_error_code() );
	}

	public function test_a_swap_interrupted_by_a_save_callback_is_listed_as_changed_with_its_undo(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$run = $this->scan_until( 'report' )['run'];

		// Another plugin's save callback fails once, after the post is written.
		$thrown = 0;
		$throw  = static function () use ( &$thrown ): void {
			if ( 0 === $thrown++ ) {
				throw new RuntimeException( 'A save callback failed.' );
			}
		};
		add_action( 'save_post_podcast', $throw );
		try {
			$this->dispatch(
				'POST',
				'/swap',
				array(
					'run'     => $run,
					'confirm' => true,
				)
			);
			$this->fail( 'The callback must stop the request.' );
		} catch ( RuntimeException $error ) {
			$this->assertSame( 'A save callback failed.', $error->getMessage() );
		}
		$swapped = Migration_Scanner::fresh( $episode )->post_content;
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', $swapped, 'The post was written before the callback ran.' );
		$this->assertSame( 'scanned', Migration_Store::get( $run, $episode )['status'], 'The report was never stored as swapped.' );
		$this->assertCount( 1, get_post_meta( $episode, Migration_Undo::META, false ) );

		// The admin carries the swap on.
		$view = $this->step( '/swap', array( 'run' => $run ) );
		$this->assertSame( 'results', $view['phase'] );
		$this->assertSame( 1, $view['swap']['posts'], 'The post counts as changed, because it was.' );
		$this->assertSame( 1, $view['swap']['embeds'] );
		$this->assertSame( 0, $view['swap']['failed'] );
		$this->assertSame( 0, $this->rows( $run, 'failed' )['total'], 'It is not listed as a post that couldn’t be changed.' );
		$changed = $this->rows( $run, 'changed' )['rows'];
		$this->assertCount( 1, $changed );
		$this->assertSame( $episode, $changed[0]['post']['id'] );
		$this->assertTrue( $changed[0]['canUndo'], 'Undo is offered from the post’s undo record.' );
		$this->assertFalse( $changed[0]['undone'] );
		$this->assertStringContainsString( 'This post was changed, but the request stopped', $changed[0]['note'] );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content, 'Carrying on writes nothing more to the post.' );
		$this->assertSame( 1, $thrown, 'The save callbacks are not run a second time for it.' );

		$response = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => $run,
				'post' => $episode,
			)
		);
		$this->assertSame( 200, $response->get_status(), wp_json_encode( $response->get_data() ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content, 'Byte for byte.' );
		$this->assertSame( array(), get_post_meta( $episode, Migration_Undo::META, false ) );
		$row = $this->rows( $run, 'changed' )['rows'][0];
		$this->assertTrue( $row['undone'] );
		$this->assertSame( '', $row['note'] );
	}

	public function test_a_copy_removed_by_another_save_callback_is_reported_as_changed_with_no_undo(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$run    = $this->scan_until( 'report' )['run'];
		$remove = function ( $post_id ): void {
			foreach ( $this->copies( (int) $post_id ) as $copy ) {
				wp_delete_post_revision( $copy );
			}
		};
		add_action( 'save_post_podcast', $remove );

		$view = $this->step(
			'/swap',
			array(
				'run'     => $run,
				'confirm' => true,
			)
		);
		remove_action( 'save_post_podcast', $remove );

		$this->assertSame( 'results', $view['phase'] );
		$this->assertSame( 1, $view['swap']['posts'], 'The post was changed, so it counts as changed.' );
		$this->assertSame( 0, $view['swap']['failed'] );
		$this->assertStringStartsWith( '<!-- wp:showfm/player ', Migration_Scanner::fresh( $episode )->post_content );
		$report = Migration_Store::get( $run, $episode );
		$this->assertSame( 'swapped', $report['status'] );
		$this->assertSame( 0, $report['revision_id'] );
		$changed = $this->rows( $run, 'changed' )['rows'][0];
		$this->assertFalse( $changed['canUndo'], 'No Undo is offered where there is nothing to undo to.' );
		$this->assertStringContainsString( 'can’t be changed back from here', $changed['note'] );
		$this->assertFalse( Migration_Undo::has( $episode ) );

		$response = $this->dispatch(
			'POST',
			'/undo',
			array(
				'run'  => $run,
				'post' => $episode,
			)
		);
		$this->assertSame( 409, $response->get_status() );
		$this->assertSame( 'no_copy', $response->get_data()['data']['reason'] ?? $response->get_data()['reason'] ?? '' );
	}

	public function test_wp_cli_warns_and_fails_when_a_changed_post_cannot_be_changed_back(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		add_action(
			'save_post_podcast',
			function ( $post_id ): void {
				foreach ( $this->copies( (int) $post_id ) as $copy ) {
					wp_delete_post_revision( $copy );
				}
			}
		);
		$cli = new Migration_Cli( $this->engine );
		$cli(
			array(),
			array(
				'dry-run' => true,
				'post'    => (string) $episode,
			)
		);
		WP_CLI::$output = array();
		try {
			$cli(
				array(),
				array(
					'yes'    => true,
					'resume' => true,
				)
			);
			$this->fail( 'A changed post with no copy must fail the command.' );
		} catch ( ShowFM_Cli_Halt $halt ) {
			$output = implode( "\n", array_column( WP_CLI::$output, 1 ) );
			$this->assertStringContainsString( "\tSeriously Simple Podcasting\tSwapped\tAudio file\t", $output );
			$this->assertStringContainsString( $episode . ': This post was changed, but another plugin removed or altered the copy', $output );
		}
	}

	public function test_a_report_saved_before_placement_was_recorded_is_refused_and_says_to_scan_again(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$report  = $this->report( $episode );
		// As the released version stored a metadata-only player: no placement.
		unset( $report['evidence'][0]['placement'], $report['items'][0]['placement'] );

		$result = Migration_Swap::apply( Plugin::connection(), $report );

		$this->assertWPError( $result );
		$this->assertSame( 'showfm_stale_report', $result->get_error_code() );
		$this->assertSame( 'This report was saved by an earlier version of the plugin, so it can’t be used for this post. Start a new scan.', $result->get_error_message() );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( array(), $this->copies( $episode ) );
		$this->assertFalse( Migration_Undo::has( $episode ) );
	}

	public function test_a_revision_limit_never_prunes_a_saved_copy_while_its_record_stands(): void {
		$limit = static function () {
			return 1;
		};
		add_filter( 'wp_revisions_to_keep', $limit );
		$this->assertSame( PHP_INT_MAX, has_filter( 'wp_save_post_revision_revisions_before_deletion', array( Migration_Undo::class, 'keep' ) ) );
		$post   = $this->entry( 'post', 'Before', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		$result = Migration_Swap::apply( Plugin::connection(), $this->report( $post ) );
		$this->assertSame( 'swapped', $result['status'] );
		$swapped = Migration_Scanner::fresh( $post )->post_content;

		// Two saves that change only the title: each adds a revision and prunes to the limit.
		wp_update_post(
			array(
				'ID'         => $post,
				'post_title' => 'A new title',
			)
		);
		wp_update_post(
			array(
				'ID'         => $post,
				'post_title' => 'Another title',
			)
		);

		$this->assertSame( $swapped, Migration_Scanner::fresh( $post )->post_content );
		$copies = $this->copies( $post );
		$this->assertContains( $result['revision_id'], $copies, 'The copy the undo record names is kept.' );
		$this->assertCount( 2, $copies, 'The limit still applies to every other revision.' );
		$this->assertNotWPError( $this->engine->undo( $post ) );
		$this->assertSame( 'Before', Migration_Scanner::fresh( $post )->post_content );

		// With its record gone, the copy is ordinary history again and is pruned like any other.
		wp_update_post(
			array(
				'ID'         => $post,
				'post_title' => 'A third title',
			)
		);
		$this->assertNotContains( $result['revision_id'], $this->copies( $post ) );
		remove_filter( 'wp_revisions_to_keep', $limit );
	}

	public function test_keeping_copies_costs_a_post_without_an_undo_record_nothing(): void {
		$post = self::factory()->post->create( array( 'post_content' => 'One' ) );
		wp_update_post(
			array(
				'ID'           => $post,
				'post_content' => 'Two',
			)
		);
		$revisions = wp_get_post_revisions( $post, array( 'order' => 'ASC' ) );
		$this->assertNotEmpty( $revisions );
		update_meta_cache( 'post', array( $post ) );
		global $wpdb;
		$queries = $wpdb->num_queries;

		$this->assertSame( $revisions, Migration_Undo::keep( $revisions, $post ) );

		$this->assertSame( $queries, $wpdb->num_queries, 'The records come from the metadata WordPress has already loaded.' );
		$this->assertSame( 'nothing', Migration_Undo::keep( 'nothing', $post ), 'Anything that isn’t a list of revisions passes through.' );
	}

	public function test_a_save_of_a_post_without_an_undo_record_runs_no_extra_query(): void {
		$keep = static function (): int {
			return 2;
		};
		add_filter( 'wp_revisions_to_keep', $keep );
		$post = self::factory()->post->create( array( 'post_content' => 'Version 0' ) );
		// One real save on a site that keeps two revisions, once it has revisions to prune.
		$save = static function ( int $version ) use ( $post ): int {
			global $wpdb;
			$queries = $wpdb->num_queries;
			wp_update_post(
				array(
					'ID'           => $post,
					'post_content' => 'Version ' . $version,
				)
			);
			return $wpdb->num_queries - $queries;
		};
		foreach ( array( 1, 2, 3, 4 ) as $version ) {
			$save( $version );
		}
		$this->assertCount( 2, wp_get_post_revisions( $post ) );
		$this->assertSame( PHP_INT_MAX, has_filter( 'wp_save_post_revision_revisions_before_deletion', array( Migration_Undo::class, 'keep' ) ) );

		try {
			$with = $save( 5 );
			remove_filter( 'wp_save_post_revision_revisions_before_deletion', array( Migration_Undo::class, 'keep' ), PHP_INT_MAX );
			$without = $save( 6 );
			Migration_Undo::register();
			$again = $save( 7 );
		} finally {
			Migration_Undo::register();
			remove_filter( 'wp_revisions_to_keep', $keep );
		}
		$this->assertCount( 2, wp_get_post_revisions( $post ), 'Each of those saves pruned a revision.' );
		$this->assertSame( $without, $with, 'Keeping saved copies adds no query to a save of a post that has none.' );
		$this->assertSame( $without, $again );
	}

	public function test_undo_refuses_a_post_in_the_trash_and_works_once_it_is_restored(): void {
		$this->register_types();
		$episode = $this->entry( 'podcast', 'Notes', array( 'audio_file' => self::AUDIO ) );
		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$swapped = Migration_Scanner::fresh( $episode )->post_content;
		wp_trash_post( $episode );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content );
		$saves = did_action( 'save_post_podcast' );

		$undo = $this->engine->undo( $episode );

		$this->assertWPError( $undo );
		$this->assertSame( 'showfm_undo_trashed', $undo->get_error_code() );
		$this->assertSame( 'This post is in the Trash, so it wasn’t changed. Restore it, then undo.', $undo->get_error_message() );
		$this->assertSame( $swapped, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( $saves, did_action( 'save_post_podcast' ), 'No save callback runs for a post in the Trash.' );
		$this->assertTrue( Migration_Undo::has( $episode ), 'The record and the copy stay.' );
		$this->assertCount( 1, $this->copies( $episode ) );
		$explained = Migration_Admin::explain( $undo );
		$this->assertSame( 'trashed', $explained->get_error_data()['reason'] );
		$this->assertSame( 409, $explained->get_error_data()['status'] );

		wp_untrash_post( $episode );
		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( 'Notes', Migration_Scanner::fresh( $episode )->post_content );
	}

	public function test_an_episode_saved_by_seriously_simple_podcasting_is_one_player_of_that_plugin(): void {
		$this->register_types();
		// That plugin saves the audio file twice: in its own field, and as an enclosure.
		$episode = $this->entry(
			'podcast',
			self::NOTES,
			array(
				'audio_file' => self::AUDIO,
				'enclosure'  => self::AUDIO . "\n0\naudio/mpeg\n",
			)
		);

		$items = Migration_Detectors::detect( get_post( $episode ) );
		$this->assertCount( 1, $items, 'One player, not one for each field.' );
		$this->assertSame( 'ssp', $items[0]['host'] );
		$this->assertSame( 'audio_file', $items[0]['source'] );
		$this->assertSame( 'above', $items[0]['placement'], 'Placed by its own setting, not PowerPress’s.' );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $episode ) )['status'] );
		$this->assertSame( 1, substr_count( Migration_Scanner::fresh( $episode )->post_content, '<!-- wp:showfm/player ' ) );
		$this->assertStringNotContainsString( 'legacy-ssp-player', $this->rendered( $episode ), 'Its own player is off for this post.' );
		$this->assertSame( 1, $this->powerpress_setting( $episode )['disable_appearance'] ?? 0, 'So is PowerPress’s, if that plugin is active too and plays the same file.' );
		$this->assertSame( array( 'showfm' ), array_column( Migration_Detectors::detect( get_post( $episode ) ), 'host' ), 'A new scan finds nothing left to swap.' );

		$this->assertNotWPError( $this->engine->undo( $episode ) );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertStringContainsString( 'legacy-ssp-player', $this->rendered( $episode ) );
		$this->assertSame( array(), $this->powerpress_setting( $episode ) );
	}

	/**
	 * @dataProvider seriously_simple_podcasting_locations
	 *
	 * @param mixed $locations The stored `ss_podcasting_player_locations`, or null for none.
	 * @param bool  $shown     Whether that plugin shows its player in the content.
	 */
	public function test_seriously_simple_podcasting_without_the_content_location_has_no_player_to_swap( $locations, bool $shown ): void {
		$this->register_types();
		if ( null !== $locations ) {
			update_option( 'ss_podcasting_player_locations', $locations );
		}
		$episode = $this->entry(
			'podcast',
			self::NOTES,
			array(
				'audio_file' => self::AUDIO,
				'enclosure'  => self::AUDIO . "\n0\naudio/mpeg\n",
			)
		);

		$this->assertCount( $shown ? 1 : 0, Migration_Detectors::detect( get_post( $episode ) ) );
		$this->assertSame( $shown ? 'all' : 'none', Migration_Legacy::audience( 'ssp', get_post( $episode ), self::AUDIO ) );

		$state = $this->scan();
		$this->assertSame( $shown ? array( $episode ) : array(), $this->reported( $state['run'] ), 'Where no player was shown, none is reported, and its enclosure copy is not PowerPress’s either.' );
	}

	/**
	 * @return array<string,array{0:mixed,1:bool}>
	 */
	public function seriously_simple_podcasting_locations(): array {
		return array(
			'never saved'                => array( null, true ),
			'full content'               => array( array( 'content' ), true ),
			'full content, as text'      => array( 'content', true ),
			'full content and excerpt'   => array( array( 'excerpt', 'content' ), true ),
			'nothing ticked'             => array( array(), false ),
			'nothing ticked, as text'    => array( '', false ),
			'excerpt only'               => array( array( 'excerpt' ), false ),
			'excerpt and oEmbed excerpt' => array( array( 'excerpt', 'excerpt_embed' ), false ),
		);
	}

	public function test_a_seriously_simple_podcasting_player_for_members_only_is_listed_for_a_check_by_hand_and_never_swapped(): void {
		$this->register_types();
		update_option( 'ss_podcasting_player_content_visibility', 'membersonly' );
		$episode = $this->entry(
			'podcast',
			self::NOTES,
			array(
				'audio_file' => self::AUDIO,
				'enclosure'  => self::AUDIO . "\n0\naudio/mpeg\n",
			)
		);
		$this->assertSame( 'members', Migration_Legacy::audience( 'ssp', get_post( $episode ), self::AUDIO ) );

		$this->catalogue();
		$view = $this->scan_until( 'report' );
		$run  = $view['run'];
		$this->assertSame( 0, $view['report']['counts']['ready'], 'A matching episode doesn’t make it ready.' );
		$this->assertSame( 1, $view['report']['counts']['review'] );
		$this->assertSame( 0, $view['report']['swap']['posts'] );
		$row = $this->rows( $run, 'review' )['rows'][0];
		$this->assertSame( $episode, $row['post']['id'] );
		$this->assertSame( 'Seriously Simple Podcasting', $row['host'] );
		$this->assertSame( 'Seriously Simple Podcasting shows this player to signed-in members only. A show.fm Player would show to everyone, so this post was left as it is. Add a player by hand if you want one.', $row['reason'] );

		$report = Migration_Store::get( $run, $episode );
		$this->assertSame( 'members_only', $report['items'][0]['status'] );
		$this->assertSame( 'scanned', Migration_Swap::apply( Plugin::connection(), $report )['status'], 'Nothing to swap.' );
		$this->assertSame( 'showfm_invalid_choice', Migration_Swap::apply( Plugin::connection(), $report, array( 1 => self::HELLO ) )->get_error_code(), 'And it can’t be chosen.' );
		$this->assertSame( self::NOTES, Migration_Scanner::fresh( $episode )->post_content );
		$this->assertSame( array(), $this->copies( $episode ) );

		// A setting changed after the scan makes the report stale, as a position does.
		update_option( 'ss_podcasting_player_content_visibility', 'all' );
		$this->assertSame( 'showfm_stale_report', Migration_Swap::apply( Plugin::connection(), $report )->get_error_code() );
	}

	public function test_wp_cli_says_why_a_members_only_player_is_left_for_a_check_by_hand(): void {
		$this->register_types();
		update_option( 'ss_podcasting_player_content_visibility', 'membersonly' );
		$episode = $this->entry( 'podcast', self::NOTES, array( 'audio_file' => self::AUDIO ) );
		$this->catalogue();
		$cli = new Migration_Cli( $this->engine );

		$cli(
			array(),
			array(
				'dry-run' => true,
				'post'    => (string) $episode,
			)
		);

		$output = implode( "\n", array_column( WP_CLI::$output, 1 ) );
		$this->assertStringContainsString( "\tSeriously Simple Podcasting\tCheck by hand\t", $output );
		$this->assertStringContainsString( $episode . ': Seriously Simple Podcasting shows this player to signed-in members only.', $output );
	}

	public function test_the_audio_field_counts_only_on_a_post_type_seriously_simple_podcasting_uses_for_episodes(): void {
		$this->register_types();
		register_post_type(
			'film',
			array(
				'public'   => true,
				'supports' => array( 'title', 'editor' ),
			)
		);
		$film = $this->entry( 'film', 'Notes', array( 'audio_file' => self::AUDIO ) );
		$post = $this->entry( 'post', 'Notes', array( 'audio_file' => self::AUDIO ) );
		$this->assertSame( array(), Migration_Detectors::detect( get_post( $film ) ), 'That plugin shows no player on a type it doesn’t use.' );
		$this->assertSame( array(), Migration_Detectors::detect( get_post( $post ) ) );

		update_option( 'ss_podcasting_use_post_types', array( 'film' ) );
		$this->assertSame( 'ssp', Migration_Detectors::detect( get_post( $film ) )[0]['host'] );
		$this->assertSame( array(), Migration_Detectors::detect( get_post( $post ) ) );
		delete_option( 'ss_podcasting_use_post_types' );

		// Its own filter adds types in code.
		$add = static function ( $types ) {
			$types[] = 'post';
			return $types;
		};
		add_filter( 'ssp_podcast_post_types', $add );
		$this->assertSame( 'ssp', Migration_Detectors::detect( get_post( $post ) )[0]['host'] );
		remove_filter( 'ssp_podcast_post_types', $add );

		// On a type it doesn't use, an enclosure is PowerPress's, as before.
		add_post_meta( $film, 'enclosure', self::AUDIO . "\n123\naudio/mpeg" );
		$items = Migration_Detectors::detect( get_post( $film ) );
		$this->assertCount( 1, $items );
		$this->assertSame( 'powerpress', $items[0]['host'] );
	}

	public function test_powerpress_running_on_its_defaults_is_quiet_on_a_migrated_post_too(): void {
		// PowerPress as installed: nothing stored, so WordPress has no option to filter.
		delete_option( 'powerpress_general' );
		$post = $this->entry( 'post', 'Notes', array( 'enclosure' => self::AUDIO . "\n123\naudio/mpeg" ) );
		// How PowerPress reads its settings while it filters the content.
		$read = static function () {
			return get_option( 'powerpress_general', array() );
		};
		add_filter( 'the_content', $read, PHP_INT_MAX );
		$GLOBALS['post'] = get_post( $post );
		$this->assertSame( array(), apply_filters( 'the_content', '' ), 'Its player shows until the post is migrated.' );

		$this->assertSame( 'swapped', Migration_Swap::apply( Plugin::connection(), $this->report( $post ) )['status'] );
		clean_post_cache( $post );
		$GLOBALS['post'] = get_post( $post );

		$this->assertSame( array( 'disable_appearance' => 1 ), apply_filters( 'the_content', '' ) );
		remove_filter( 'the_content', $read, PHP_INT_MAX );
		$this->assertFalse( get_option( 'powerpress_general' ), 'Outside the content, and for callers that ask for no array, nothing changes.' );
		$this->assertFalse( get_option( 'powerpress_general', false ) );
	}

	/**
	 * @dataProvider powerpress_settings
	 *
	 * @param array<string,mixed> $general  `powerpress_general`.
	 * @param string              $audience What PowerPress shows in the content.
	 */
	public function test_powerpress_settings_that_show_no_player_leave_none_to_swap( array $general, string $audience ): void {
		update_option( 'powerpress_general', $general );
		// As PowerPress saves an episode: address, size, type and its serialised extras.
		$value = self::AUDIO . "\n123\naudio/mpeg\n" . serialize( array( 'duration' => '00:12:30' ) );
		$post  = $this->entry( 'post', 'Notes', array( 'enclosure' => $value ) );

		$this->assertSame( $audience, Migration_Legacy::audience( 'powerpress', get_post( $post ), $value ) );
		$items = Migration_Detectors::detect( get_post( $post ) );
		$this->assertCount( 'none' === $audience ? 0 : 1, $items );
		$this->assertSame( 'none' === $audience ? array() : array( $post ), $this->reported( $this->scan()['run'] ) );
	}

	/**
	 * @return array<string,array{0:array<string,mixed>,1:string}>
	 */
	public function powerpress_settings(): array {
		return array(
			'defaults'                       => array( array(), 'all' ),
			'below'                          => array( array( 'display_player' => 1 ), 'all' ),
			'above, as text'                 => array( array( 'display_player' => '2' ), 'all' ),
			'player and new window link'     => array( array( 'player_function' => 1 ), 'all' ),
			'player only'                    => array( array( 'player_function' => 2 ), 'all' ),
			'another feed’s player disabled' => array( array( 'disable_player' => array( 'other' => 1 ) ), 'all' ),
			'premium on, default feed'       => array( array( 'premium_caps' => 1 ), 'all' ),
			'display off'                    => array( array( 'display_player' => 0 ), 'none' ),
			'display off, as text'           => array( array( 'display_player' => '0' ), 'none' ),
			'appearance disabled'            => array( array( 'disable_appearance' => 1 ), 'none' ),
			'player function disabled'       => array( array( 'player_function' => 0 ), 'none' ),
			'new window link only'           => array( array( 'player_function' => 3 ), 'none' ),
			'this feed’s player disabled'    => array( array( 'disable_player' => array( 'podcast' => 1 ) ), 'none' ),
		);
	}

	public function test_a_powerpress_episode_saved_without_its_player_has_none_to_swap(): void {
		$without = self::AUDIO . "\n123\naudio/mpeg\n" . serialize(
			array(
				'duration'  => '00:12:30',
				'no_player' => 1,
			)
		);
		$links   = self::AUDIO2 . "\n123\naudio/mpeg\n" . serialize(
			array(
				'duration' => '00:12:30',
				'no_links' => 1,
			)
		);
		$post    = $this->entry( 'post', 'Notes', array( 'enclosure' => $without ) );
		$other   = $this->entry( 'post', 'Notes', array( 'enclosure' => $links ) );

		$this->assertSame( 'none', Migration_Legacy::audience( 'powerpress', get_post( $post ), $without ) );
		$this->assertSame( array(), Migration_Detectors::detect( get_post( $post ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $other ), $links ), 'Only the player tick counts, not the links one.' );
		$this->assertCount( 1, Migration_Detectors::detect( get_post( $other ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $other ), self::AUDIO . "\n123\naudio/mpeg\n" . serialize( array( 'no_player' => 0 ) ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $other ), self::AUDIO . "\n123\naudio/mpeg\n" . serialize( array( 'no_player' => '' ) ) ) );
		$this->assertSame( 'none', Migration_Legacy::audience( 'powerpress', get_post( $other ), self::AUDIO . "\n123\naudio/mpeg\n" . serialize( array( 'no_player' => '1' ) ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $other ), array( 'not' => 'text' ) ) );
	}

	public function test_powerpress_premium_content_makes_a_page_members_only_too_and_never_a_post(): void {
		$value = self::AUDIO . "\n123\naudio/mpeg";
		$page  = $this->entry( 'page', 'Notes', array( 'enclosure' => $value ) );
		$post  = $this->entry( 'post', 'Notes', array( 'enclosure' => $value ) );
		$main  = array(
			'podcast' => array(
				'title'   => 'Main',
				'premium' => 'read',
			),
		);
		update_option(
			'powerpress_general',
			array(
				'posttype_podcasting' => 1,
				'premium_caps'        => 1,
			)
		);

		// A page keeps the default feed whatever its settings leave out, as a post does.
		update_option( 'powerpress_posttype_page', array( 'other' => array( 'title' => 'Other' ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $page ), $value ) );

		// PowerPress checks the capability on every post type but `post`.
		update_option( 'powerpress_posttype_page', $main );
		update_option( 'powerpress_posttype_post', $main );
		$this->assertSame( 'members', Migration_Legacy::audience( 'powerpress', get_post( $page ), $value ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $post ), $value ) );

		$report = $this->report( $page );
		$this->assertSame( 'members_only', $report['items'][0]['status'] );
		$this->assertStringStartsWith( 'PowerPress shows this player to signed-in members only.', Migration_Admin::reason( $report, $report['items'][0] ) );
		$this->assertSame( 'scanned', Migration_Swap::apply( Plugin::connection(), $report )['status'] );
		$this->assertSame( 'Notes', Migration_Scanner::fresh( $page )->post_content, 'No public player is put on the page.' );
		$this->assertSame( 'matched', $this->report( $post )['items'][0]['status'], 'The post is offered for a swap as usual.' );

		// With premium content off, the page's player is for everyone.
		update_option( 'powerpress_general', array( 'posttype_podcasting' => 1 ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $page ), $value ) );
	}

	public function test_powerpress_post_type_podcasting_can_leave_a_custom_type_out_or_make_it_members_only(): void {
		$this->register_types();
		register_post_type(
			'film',
			array(
				'public'   => true,
				'supports' => array( 'title', 'editor' ),
			)
		);
		$value = self::AUDIO . "\n123\naudio/mpeg";
		$film  = $this->entry( 'film', 'Notes', array( 'enclosure' => $value ) );
		$post  = $this->entry( 'post', 'Notes', array( 'enclosure' => $value ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $film ), $value ) );

		// The type's settings leave out the default feed: PowerPress shows no player there.
		update_option( 'powerpress_general', array( 'posttype_podcasting' => 1 ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $film ), $value ), 'No settings for the type.' );
		update_option( 'powerpress_posttype_film', array( 'other' => array( 'title' => 'Other' ) ) );
		$this->assertSame( 'none', Migration_Legacy::audience( 'powerpress', get_post( $film ), $value ) );
		$this->assertSame( array(), Migration_Detectors::detect( get_post( $film ) ) );
		update_option( 'powerpress_posttype_post', array( 'other' => array( 'title' => 'Other' ) ) );
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $post ), $value ), 'Posts always keep the default feed.' );

		// The type's default feed needs a capability, with premium content on.
		update_option(
			'powerpress_posttype_film',
			array(
				'podcast' => array(
					'title'   => 'Main',
					'premium' => 'read',
				),
			)
		);
		$this->assertSame( 'all', Migration_Legacy::audience( 'powerpress', get_post( $film ), $value ), 'Premium content is off.' );
		update_option(
			'powerpress_general',
			array(
				'posttype_podcasting' => 1,
				'premium_caps'        => 1,
			)
		);
		$this->assertSame( 'members', Migration_Legacy::audience( 'powerpress', get_post( $film ), $value ) );
		$report = $this->report( $film );
		$this->assertSame( 'members_only', $report['items'][0]['status'] );
		$this->assertStringStartsWith( 'PowerPress shows this player to signed-in members only.', Migration_Admin::reason( $report, $report['items'][0] ) );
		$this->assertSame( 'scanned', Migration_Swap::apply( Plugin::connection(), $report )['status'] );
		$this->assertSame( 'Notes', Migration_Scanner::fresh( $film )->post_content );
	}

	/**
	 * Registers the episode type as Seriously Simple Podcasting does, and three types the
	 * rule leaves out.
	 */
	private function register_types(): void {
		register_post_type(
			'podcast',
			array(
				'labels'             => array(
					'name'          => 'Episodes',
					'singular_name' => 'Episode',
				),
				'public'             => true,
				'publicly_queryable' => true,
				'has_archive'        => true,
				'show_in_rest'       => true,
				'supports'           => array( 'title', 'editor', 'excerpt', 'thumbnail', 'page-attributes', 'comments', 'author', 'custom-fields', 'publicize' ),
			)
		);
		register_post_type(
			'showfm_private',
			array(
				'public'   => false,
				'supports' => array( 'title', 'editor' ),
			)
		);
		register_post_type(
			'showfm_unviewable',
			array(
				'public'             => true,
				'publicly_queryable' => false,
				'supports'           => array( 'title', 'editor' ),
			)
		);
		register_post_type(
			'showfm_no_editor',
			array(
				'public'   => true,
				'supports' => array( 'title' ),
			)
		);
	}

	/**
	 * A published entry of a post type, stored as an import would leave it.
	 *
	 * @param string               $type    Post type.
	 * @param string               $content Content.
	 * @param array<string,string> $meta    Post meta.
	 */
	private function entry( string $type, string $content, array $meta = array() ): int {
		$id = self::factory()->post->create(
			array(
				'post_type'     => $type,
				'post_status'   => 'publish',
				'post_title'    => 'Hello',
				'post_date'     => '2024-01-02 12:00:00',
				'post_date_gmt' => '2024-01-02 12:00:00',
			)
		);
		global $wpdb;
		$wpdb->update(
			$wpdb->posts,
			array(
				'post_content' => $content,
				'post_status'  => 'publish',
			),
			array( 'ID' => $id )
		);
		clean_post_cache( $id );
		foreach ( $meta as $key => $value ) {
			add_post_meta( $id, $key, wp_slash( $value ) );
		}
		return $id;
	}

	/**
	 * The revision rows a post has, read from the table: `wp_get_post_revisions()` hides them
	 * where revisions are off or the type has none.
	 *
	 * @param int $id Post ID.
	 * @return int[]
	 */
	private function copies( int $id ): array {
		global $wpdb;
		return array_map( 'intval', $wpdb->get_col( $wpdb->prepare( "SELECT ID FROM {$wpdb->posts} WHERE post_parent = %d AND post_type = 'revision' ORDER BY ID", $id ) ) );
	}

	/**
	 * Writes content as it is, as another request would.
	 *
	 * @param int    $id      Post ID.
	 * @param string $content Content.
	 */
	private function store( int $id, string $content ): void {
		global $wpdb;
		$wpdb->update( $wpdb->posts, array( 'post_content' => $content ), array( 'ID' => $id ) );
		clean_post_cache( $id );
	}

	/**
	 * The dry-run report for one post, against both episodes.
	 *
	 * @param int $id Post ID.
	 * @return array<string,mixed>
	 */
	private function report( int $id ): array {
		clean_post_cache( $id );
		return Migration_Scanner::scan(
			get_post( $id ),
			function () {
				return array(
					$this->episode( self::HELLO, 'Hello', self::AUDIO ),
					$this->episode( self::SECOND, 'Second', self::AUDIO2 ),
					$this->episode( self::THIRD, 'Third', self::AUDIO3 ),
				);
			}
		);
	}

	/**
	 * Runs a whole scan through the engine.
	 *
	 * @param bool $restart Start afresh.
	 * @return array<string,mixed> State.
	 */
	private function scan( bool $restart = false ): array {
		$this->catalogue();
		$state = $this->engine->start( 0, $restart );
		$this->assertNotWPError( $state );
		while ( ! $state['complete'] ) {
			$state = $this->engine->batch( $state['run'] );
			$this->assertNotWPError( $state );
		}
		return $state;
	}

	/**
	 * The posts a run has a report for, in ID order.
	 *
	 * @param string $run Run.
	 * @return int[]
	 */
	private function reported( string $run ): array {
		$ids = array_column( iterator_to_array( Migration_Store::reports( $run ), false ), 'post_id' );
		sort( $ids );
		return $ids;
	}

	/**
	 * The tab's view.
	 *
	 * @return array<string,mixed>
	 */
	private function view(): array {
		return ( new Migration_Admin( $this->engine ) )->view();
	}

	/**
	 * What a visitor gets for the post's content.
	 *
	 * @param int $id Post ID.
	 */
	private function rendered( int $id ): string {
		clean_post_cache( $id );
		$GLOBALS['post'] = get_post( $id );
		setup_postdata( $GLOBALS['post'] );
		try {
			return (string) apply_filters( 'the_content', $GLOBALS['post']->post_content );
		} finally {
			wp_reset_postdata();
			unset( $GLOBALS['post'] );
		}
	}

	/**
	 * PowerPress's settings as it reads them while it filters this post's content.
	 *
	 * @param int $id Post ID.
	 * @return array<string,mixed>
	 */
	private function powerpress_setting( int $id ): array {
		clean_post_cache( $id );
		$GLOBALS['post'] = get_post( $id );
		$read            = static function () {
			return Migration_Legacy::powerpress( array() );
		};
		add_filter( 'the_content', $read, PHP_INT_MAX );
		try {
			return (array) apply_filters( 'the_content', '' );
		} finally {
			remove_filter( 'the_content', $read, PHP_INT_MAX );
			unset( $GLOBALS['post'] );
		}
	}

	/**
	 * Steps the scan until it reaches a phase.
	 *
	 * @param string $phase Phase.
	 * @param string $run   Run to step, or '' for a new scan.
	 * @return array<string,mixed> View.
	 */
	private function scan_until( string $phase, string $run = '' ): array {
		$view = array();
		for ( $i = 0; $i < 30; ++$i ) {
			$view = $this->step( '/scan', '' === $run ? array() : array( 'run' => $run ) );
			$run  = $view['run'];
			if ( $phase === $view['phase'] ) {
				return $view;
			}
		}
		$this->fail( 'The scan never reached ' . $phase . ': ' . wp_json_encode( $view ) );
	}

	/**
	 * One successful step.
	 *
	 * @param string              $path   Path after the base route.
	 * @param array<string,mixed> $params Parameters.
	 * @return array<string,mixed> View.
	 */
	private function step( string $path, array $params ): array {
		$response = $this->dispatch( 'POST', $path, $params );
		$this->assertSame( 200, $response->get_status(), wp_json_encode( $response->get_data() ) );
		return $response->get_data();
	}

	/**
	 * A page of rows.
	 *
	 * @param string $run   Run.
	 * @param string $group Group.
	 * @return array<string,mixed> Rows and total.
	 */
	private function rows( string $run, string $group ): array {
		$response = $this->dispatch(
			'GET',
			'/rows',
			array(
				'run'   => $run,
				'group' => $group,
			)
		);
		$this->assertSame( 200, $response->get_status(), wp_json_encode( $response->get_data() ) );
		return $response->get_data();
	}

	/**
	 * Dispatches a request to a migrate route.
	 *
	 * @param string              $method Method.
	 * @param string              $path   Path after the base route.
	 * @param array<string,mixed> $params Parameters.
	 */
	private function dispatch( string $method, string $path = '', array $params = array() ): WP_REST_Response {
		$request = new WP_REST_Request( $method, self::ROUTE . $path );
		foreach ( $params as $name => $value ) {
			$request->set_param( $name, $value );
		}
		return rest_get_server()->dispatch( $request );
	}

	/**
	 * A keyed episode list row with provenance.
	 *
	 * @param string $id    Episode UUID.
	 * @param string $title Title.
	 * @param string $audio Source enclosure.
	 * @return array<string,mixed>
	 */
	private function episode( string $id, string $title, string $audio ): array {
		return array(
			'id'           => $id,
			'podcast_id'   => self::PODCAST,
			'title'        => $title,
			'status'       => 'published',
			'published_at' => '2024-01-02T12:00:00Z',
			'audio_url'    => $audio,
			'source'       => array(
				'enclosure_sha256' => Migration_Url::fingerprint( Migration_Url::normalise( $audio ) ),
				'guid_sha256'      => null,
			),
			'rss_guid'     => null,
		);
	}

	/** Queues the podcast list and one page of episodes. */
	private function catalogue(): void {
		$this->http->respond(
			200,
			wp_json_encode(
				array(
					'data'       => array( array( 'id' => self::PODCAST ) ),
					'pagination' => array( 'next_cursor' => null ),
				)
			)
		);
		$this->http->respond(
			200,
			wp_json_encode(
				array(
					'data'       => array(
						array_diff_key( $this->episode( self::HELLO, 'Hello', self::AUDIO ), array( 'audio_url' => true ) ),
						array_diff_key( $this->episode( self::SECOND, 'Second', self::AUDIO2 ), array( 'audio_url' => true ) ),
					),
					'pagination' => array( 'next_cursor' => null ),
				)
			)
		);
	}
}
