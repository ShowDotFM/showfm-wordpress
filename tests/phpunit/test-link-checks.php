<?php
/**
 * WordPress's link checks and the addresses the plugin's blocks save.
 *
 * @package ShowFM
 */

use ShowFM\Link_Checks;

/**
 * When a post is published, or saved while published, WordPress reads its content for
 * addresses and checks each one. These tests publish posts that hold the plugin's blocks
 * and shortcodes and look at what the site's server then asks for and what is stored on the
 * post. Every request is answered here, by this class: none leaves the machine.
 */
class Test_Link_Checks extends WP_UnitTestCase {

	const EPISODE = '11111111-2222-4333-8444-555555555555';

	const SHOW = '99999999-2222-4333-8444-555555555555';

	const LISTEN = 'https://the-long-table.example.test/e/sourdough';

	const AUDIO = 'https://m.example.test/e2e/sourdough.mp3';

	const BOOKING = 'https://book.example.test/the-long-table/guest-interview';

	/** What WordPress reads from a block that saves both addresses: one address, not two. */
	const GLUED = 'https://the-long-table.example.test/e/sourdough","audioUrl":"https://m.example.test/e2e/sourdough.mp3';

	/**
	 * Requests the site's server made, as "METHOD address".
	 *
	 * @var string[]
	 */
	private $asked = array();

	/**
	 * How this class answers: page, pingback (a page that names a pingback address) or missing.
	 *
	 * @var string
	 */
	private $answer = 'page';

	public function set_up(): void {
		parent::set_up();
		add_filter( 'showfm_environment', 'showfm_test_environment_with_booking' );
		add_filter( 'pre_http_request', array( $this, 'answer' ), 10, 3 );
		// Pingbacks as a live site sends them: the setting on, and a production environment.
		update_option( 'default_pingback_flag', 1 );
		add_filter( 'wp_should_disable_pings_for_environment', '__return_false' );
		// The update services are about the site, not a link in a post: left out here.
		update_option( 'ping_sites', '' );
		$this->asked  = array();
		$this->answer = 'page';
	}

	/**
	 * Answers every request, and notes it.
	 *
	 * @param false|array|WP_Error $pre  Earlier answer.
	 * @param array                $args Request.
	 * @param string               $url  Address.
	 * @return array
	 */
	public function answer( $pre, $args, $url ) {
		$this->asked[] = strtoupper( (string) ( $args['method'] ?? 'GET' ) ) . ' ' . $url;
		$headers       = array( 'content-type' => 'text/html; charset=utf-8' );
		if ( 'pingback' === $this->answer && false === strpos( $url, 'pingback.example.test' ) ) {
			$headers['x-pingback'] = 'https://pingback.example.test/xmlrpc.php';
		}
		$missing = 'missing' === $this->answer;
		return array(
			'headers'  => new WpOrg\Requests\Utility\CaseInsensitiveDictionary( $headers ),
			'body'     => '<!doctype html><html><head><title>x</title></head><body></body></html>',
			'response' => array(
				'code'    => $missing ? 404 : 200,
				'message' => $missing ? 'Not Found' : 'OK',
			),
			'cookies'  => array(),
			'filename' => null,
		);
	}

	/**
	 * A block as the editor saves it.
	 *
	 * @param string              $name  Block name without the namespace.
	 * @param array<string,mixed> $attrs Attributes.
	 */
	private static function block( string $name, array $attrs ): string {
		return get_comment_delimited_block_content( 'showfm/' . $name, $attrs, '' );
	}

	/**
	 * The snapshot the editor saves for a published episode.
	 *
	 * @return array<string,string>
	 */
	private static function episode_snapshot(): array {
		return array(
			'title'     => 'Sourdough',
			'listenUrl' => self::LISTEN,
			'audioUrl'  => self::AUDIO,
		);
	}

	/**
	 * Publishes a post and runs the checks WordPress queues for it.
	 *
	 * @param string $content Content.
	 * @param string $type    Post type.
	 */
	private function publish( string $content, string $type = 'post' ): int {
		$id = wp_insert_post(
			array(
				'post_type'    => $type,
				'post_status'  => 'publish',
				'post_title'   => 'A post',
				'post_content' => wp_slash( $content ),
			)
		);
		$this->assertIsInt( $id );
		$this->checks();
		return $id;
	}

	/**
	 * What WordPress's scheduled event does after a post is published.
	 */
	private function checks(): void {
		do_action( 'do_pings' );
	}

	/**
	 * What the feed prints for a post's enclosures.
	 *
	 * @param int $id Post.
	 */
	private function feed_enclosures( int $id ): string {
		global $post;
		$post = get_post( $id ); // phpcs:ignore WordPress.WP.GlobalVariablesOverride.Prohibited -- The feed's template tags read the global post.
		setup_postdata( $post );
		$printed = get_echo( 'rss_enclosure' );
		wp_reset_postdata();
		return $printed;
	}

	/**
	 * Every form the plugin saves an address in.
	 *
	 * @return array<string,array{string,string[]}> Content, and what WordPress's link finder reads from it.
	 */
	public function forms(): array {
		$episode = array( 'episode' => self::EPISODE );
		$show    = array( 'podcast' => self::SHOW );
		return array(
			'a Player set to an episode'                => array( self::block( 'player', $episode + array( 'snapshot' => self::episode_snapshot() ) ), array( self::GLUED ) ),
			'a Play button set to an episode'           => array( self::block( 'play', $show + $episode + array( 'snapshot' => self::episode_snapshot() ) ), array( self::GLUED ) ),
			'a Transcript set to an episode'            => array( self::block( 'transcript', $episode + array( 'snapshot' => self::episode_snapshot() ) ), array( self::GLUED ) ),
			'a Player whose episode has no audio'       => array(
				self::block(
					'player',
					$episode + array(
						'snapshot' => array(
							'title'     => 'Sourdough',
							'listenUrl' => self::LISTEN,
						),
					)
				),
				array( self::LISTEN ),
			),
			'a Player with the audio address alone'     => array(
				self::block(
					'player',
					$episode + array(
						'snapshot' => array(
							'title'    => 'Sourdough',
							'audioUrl' => self::AUDIO,
						),
					)
				),
				array( self::AUDIO ),
			),
			'an Episode list, show address with a path' => array(
				self::block(
					'episodes',
					$show + array(
						'snapshot' => array(
							'title'     => 'The Long Table',
							'listenUrl' => 'https://example.test/the-long-table',
						),
					)
				),
				array( 'https://example.test/the-long-table' ),
			),
			'a Player on the latest episode'            => array(
				self::block(
					'player',
					$show + array(
						'snapshot' => array(
							'title'     => 'The Long Table',
							'listenUrl' => 'https://example.test/the-long-table',
						),
					)
				),
				array( 'https://example.test/the-long-table' ),
			),
			'a Booking form block'                      => array( self::block( 'booking', array( 'link' => self::BOOKING ) ), array( self::BOOKING ) ),
			'a Booking form shortcode'                  => array( '[showfm type="booking" link="' . self::BOOKING . '"]', array( self::BOOKING ) ),
			'a Booking form shortcode in a Shortcode block' => array( '<!-- wp:shortcode -->[showfm type="booking" link="' . self::BOOKING . '"]<!-- /wp:shortcode -->', array( self::BOOKING ) ),
		);
	}

	/**
	 * Forms that save no address: nothing was ever asked for these.
	 *
	 * @return array<string,array{string}>
	 */
	public function forms_without_an_address(): array {
		return array(
			'a Player shortcode'            => array( '[showfm type="player" episode="' . self::EPISODE . '"]' ),
			'a Transcript shortcode'        => array( '[showfm type="transcript" episode="' . self::EPISODE . '"]' ),
			'an Episode list shortcode'     => array( '[showfm type="episodes" podcast="' . self::SHOW . '"]' ),
			'a Booking thank-you block'     => array( self::block( 'booking-receipt', array() ) ),
			'a Booking thank-you shortcode' => array( '[showfm type="booking-receipt"]' ),
			'a Player with nothing saved'   => array( self::block( 'player', array( 'episode' => self::EPISODE ) ) ),
		);
	}

	/**
	 * What WordPress's own link finder reads from each form. This is WordPress's reading,
	 * not the plugin's: it is the same with and without the plugin's filters.
	 *
	 * @dataProvider forms
	 *
	 * @param string   $content Content.
	 * @param string[] $read    Addresses WordPress reads from it.
	 */
	public function test_wordpress_reads_these_addresses_from_the_saved_markup( string $content, array $read ): void {
		$this->assertSame( $read, wp_extract_urls( $content ) );
	}

	/**
	 * Each of those is recognised as the plugin's own, alone and beside other content.
	 *
	 * @dataProvider forms
	 *
	 * @param string   $content Content.
	 * @param string[] $read    Addresses WordPress reads from it.
	 */
	public function test_those_addresses_are_recognised_as_the_plugins_own( string $content, array $read ): void {
		$this->assertSame( $read, Link_Checks::own( $content ) );

		$beside = '<!-- wp:paragraph --><p>See <a href="https://elsewhere.example.test/a/page">this</a>.</p><!-- /wp:paragraph -->';
		$this->assertSame( $read, Link_Checks::own( $beside . "\n\n" . $content . "\n\n" . $beside ) );
		$this->assertSame( $read, Link_Checks::own( $content . $content ) );
	}

	/**
	 * Publishing asks no other host.
	 *
	 * @dataProvider forms
	 *
	 * @param string $content Content.
	 */
	public function test_publishing_a_post_that_holds_one_asks_no_other_host( string $content ): void {
		$this->publish( $content );

		$this->assertSame( array(), $this->asked );
	}

	/**
	 * The same when the linked page names a pingback address.
	 *
	 * @dataProvider forms
	 *
	 * @param string $content Content.
	 */
	public function test_publishing_sends_no_pingback_for_one( string $content ): void {
		$this->answer = 'pingback';

		$id = $this->publish( $content );

		$this->assertSame( array(), $this->asked );
		$this->assertSame( '', get_post( $id )->pinged );
	}

	/**
	 * Saving again, while published, asks no other host either.
	 *
	 * @dataProvider forms
	 *
	 * @param string $content Content.
	 */
	public function test_saving_a_published_post_again_asks_no_other_host( string $content ): void {
		$id          = $this->publish( '<!-- wp:paragraph --><p>Nothing yet.</p><!-- /wp:paragraph -->' );
		$this->asked = array();

		wp_update_post(
			array(
				'ID'           => $id,
				'post_content' => wp_slash( $content ),
			)
		);
		$this->checks();

		$this->assertSame( array(), $this->asked );
	}

	/**
	 * Nothing is stored on the post, and the feed prints no enclosure, whatever the answer.
	 *
	 * @dataProvider forms
	 *
	 * @param string $content Content.
	 */
	public function test_publishing_stores_no_enclosure_and_the_feed_prints_none( string $content ): void {
		foreach ( array( 'page', 'missing' ) as $answer ) {
			$this->answer = $answer;

			$id = $this->publish( $content );

			$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ), "Answered as: $answer." );
			$this->assertSame( '', $this->feed_enclosures( $id ), "Answered as: $answer." );
		}
	}

	/**
	 * Forms with no address never asked anything, and still do not.
	 *
	 * @dataProvider forms_without_an_address
	 *
	 * @param string $content Content.
	 */
	public function test_a_form_that_saves_no_address_asks_nothing( string $content ): void {
		$this->assertSame( array(), wp_extract_urls( $content ) );

		$id = $this->publish( $content );

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * A show's address with no path: WordPress reads it, and neither check ever asked for an
	 * address with no path and no query. It is the plugin's own all the same.
	 */
	public function test_a_show_address_with_no_path_is_read_and_never_asked(): void {
		$content = self::block(
			'episodes',
			array(
				'podcast'  => self::SHOW,
				'snapshot' => array(
					'title'     => 'The Long Table',
					'listenUrl' => 'https://the-long-table.example.test',
				),
			)
		);
		$this->assertSame( array( 'https://the-long-table.example.test' ), wp_extract_urls( $content ) );
		$this->assertSame( array( 'https://the-long-table.example.test' ), Link_Checks::own( $content ) );

		$id = $this->publish( $content );

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * WordPress leaves its two marks as it always has: set on publish, gone after its checks.
	 */
	public function test_wordpress_sets_and_clears_its_own_marks_as_before(): void {
		$content = self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) );
		$id      = wp_insert_post(
			array(
				'post_status'  => 'publish',
				'post_title'   => 'A post',
				'post_content' => wp_slash( $content ),
			)
		);

		$this->assertSame( '1', get_post_meta( $id, '_pingme', true ) );
		$this->assertSame( '1', get_post_meta( $id, '_encloseme', true ) );
		$this->assertNotFalse( wp_next_scheduled( 'do_pings' ) );

		$this->checks();

		$this->assertSame( array(), get_post_meta( $id, '_pingme', false ) );
		$this->assertSame( array(), get_post_meta( $id, '_encloseme', false ) );
	}

	/**
	 * A page was never checked, and is not now.
	 */
	public function test_a_page_is_not_checked(): void {
		$id = $this->publish( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ), 'page' );

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, '_encloseme', false ) );
	}

	/**
	 * A link the author wrote in the post is still WordPress's to check, also when it is
	 * the same address as the block's.
	 */
	public function test_a_link_the_author_wrote_is_still_checked(): void {
		$elsewhere = 'https://elsewhere.example.test/a/page';
		$content   = '<!-- wp:paragraph --><p>Hear <a href="' . self::LISTEN . '">the episode</a>, and read <a href="' . $elsewhere . '">this</a>.</p><!-- /wp:paragraph -->'
			. self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) )
			. self::block( 'booking', array( 'link' => self::BOOKING ) );

		$this->publish( $content );

		$asked = array_values( array_unique( $this->asked ) );
		sort( $asked );
		$this->assertSame(
			array(
				'GET ' . $elsewhere,
				'GET ' . self::LISTEN,
				'HEAD ' . $elsewhere,
				'HEAD ' . self::LISTEN,
			),
			$asked
		);
	}

	/**
	 * The same for an address written out as text, and for one in another block's comment.
	 */
	public function test_an_address_written_elsewhere_in_the_post_is_not_the_plugins_own(): void {
		$content = self::block( 'booking', array( 'link' => self::BOOKING ) )
			. '<!-- wp:paragraph --><p>Book at ' . self::BOOKING . ' today.</p><!-- /wp:paragraph -->'
			. '<!-- wp:embed {"url":"' . self::LISTEN . '"} --><figure class="wp-block-embed"><div class="wp-block-embed__wrapper">' . "\n" . self::LISTEN . "\n" . '</div></figure><!-- /wp:embed -->'
			. self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) );

		$this->assertSame( array( self::GLUED ), Link_Checks::own( $content ) );
	}

	/**
	 * An address in another plugin's block comment, or in a comment the author wrote, is
	 * not the plugin's own: WordPress checks it as before.
	 */
	public function test_an_address_in_a_comment_that_is_not_the_plugins_is_still_checked(): void {
		$theirs  = 'https://media.example.test/their-episode.mp3';
		$note    = 'https://elsewhere.example.test/a/note';
		$content = '<!-- wp:acme/audio {"src":"' . $theirs . '"} /-->'
			. '<!-- See ' . $note . ' before changing this. -->'
			. self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) );

		$this->assertSame( array( self::GLUED ), Link_Checks::own( $content ) );

		$this->publish( $content );

		$this->assertContains( 'HEAD ' . $theirs, $this->asked );
		$this->assertContains( 'HEAD ' . $note, $this->asked );
		$this->assertSame( array(), preg_grep( '~' . preg_quote( self::LISTEN, '~' ) . '~', $this->asked ) );
	}

	/**
	 * A shortcode written out for a reader between doubled brackets is the author's text.
	 */
	public function test_a_shortcode_written_out_for_a_reader_is_not_the_plugins_own(): void {
		$content = '<!-- wp:paragraph --><p>Use [[showfm type="booking" link="' . self::BOOKING . '"]] on your page.</p><!-- /wp:paragraph -->';

		$this->assertSame( array( self::BOOKING ), wp_extract_urls( $content ) );
		$this->assertSame( array(), Link_Checks::own( $content ) );
	}

	/**
	 * What stands between a shortcode's opening and closing tags is the author's too.
	 */
	public function test_text_inside_a_shortcode_pair_is_not_the_plugins_own(): void {
		$inside  = 'https://elsewhere.example.test/a/page';
		$content = '[showfm type="booking" link="' . self::BOOKING . '"]See ' . $inside . ' first[/showfm]';

		$this->assertSame( array( self::BOOKING ), Link_Checks::own( $content ) );
	}

	/**
	 * Content with none of the plugin's blocks or shortcodes has nothing of the plugin's.
	 */
	public function test_content_without_the_plugins_markup_has_nothing_of_its_own(): void {
		$this->assertSame( array(), Link_Checks::own( '<!-- wp:paragraph --><p><a href="' . self::LISTEN . '">The episode</a></p><!-- /wp:paragraph -->' ) );
		$this->assertSame( array(), Link_Checks::own( '<!-- wp:acme/player {"listenUrl":"' . self::LISTEN . '","audioUrl":"' . self::AUDIO . '"} /-->' ) );
		$this->assertSame( array(), Link_Checks::own( '' ) );
	}

	/**
	 * A block inside other blocks, and the block's key order, make no difference.
	 */
	public function test_a_nested_block_and_another_key_order_are_read_the_same_way(): void {
		$inner   = self::block(
			'player',
			array(
				'episode'  => self::EPISODE,
				'snapshot' => array(
					'audioUrl'  => self::AUDIO,
					'title'     => 'Sourdough',
					'listenUrl' => self::LISTEN,
				),
			)
		);
		$content = '<!-- wp:group --><div class="wp-block-group"><!-- wp:columns --><div class="wp-block-columns"><!-- wp:column --><div class="wp-block-column">' . $inner . '</div><!-- /wp:column --></div><!-- /wp:columns --></div><!-- /wp:group -->';

		$this->assertSame( wp_extract_urls( $content ), Link_Checks::own( $content ) );
		$this->assertNotSame( array(), Link_Checks::own( $content ) );

		$this->publish( $content );

		$this->assertSame( array(), $this->asked );
	}

	/**
	 * Another plugin's links for the enclosure check are passed on as given.
	 */
	public function test_another_plugins_enclosure_links_are_untouched(): void {
		$theirs = 'https://podcast.example.test/audio/one.mp3';
		add_filter(
			'enclosure_links',
			static function ( $links ) use ( $theirs ) {
				$links[] = $theirs;
				return $links;
			},
			5
		);

		$id = $this->publish( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) );

		$this->assertSame( array( 'HEAD ' . $theirs ), $this->asked );
		$this->assertSame( array( "$theirs\n0\naudio/mpeg\n" ), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * The filters give back what they are given when it is not a list, or there is no post.
	 */
	public function test_the_filters_pass_on_what_they_do_not_understand(): void {
		$this->assertNull( Link_Checks::enclosures( null, 1 ) );
		$this->assertSame( 'text', Link_Checks::enclosures( 'text', 1 ) );
		$this->assertSame( array( self::GLUED ), Link_Checks::enclosures( array( self::GLUED ), 0 ) );
		$this->assertSame( array( self::GLUED ), Link_Checks::enclosures( array( self::GLUED ), 'no post' ) );
	}

	/**
	 * A trackback address the author gave is still sent its trackback.
	 */
	public function test_a_trackback_the_author_asked_for_is_still_sent(): void {
		$trackback = 'https://elsewhere.example.test/a/page/trackback';
		$id        = wp_insert_post(
			array(
				'post_status'  => 'publish',
				'post_title'   => 'A post',
				'post_content' => wp_slash( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) ),
				'to_ping'      => $trackback,
			)
		);
		$this->assertIsInt( $id );

		$this->checks();

		$this->assertSame( array( 'POST ' . $trackback ), $this->asked );
	}

	/**
	 * A post published through the REST API, as the block editor does.
	 */
	public function test_a_post_published_through_the_rest_api_asks_no_other_host(): void {
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'administrator' ) ) );
		$request = new WP_REST_Request( 'POST', '/wp/v2/posts' );
		$request->set_body_params(
			array(
				'title'   => 'A post',
				'status'  => 'publish',
				'content' => self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ),
			)
		);

		$response = rest_get_server()->dispatch( $request );
		$this->assertSame( 201, $response->get_status() );
		$id = $response->get_data()['id'];
		$this->assertSame( '1', get_post_meta( $id, '_encloseme', true ) );
		$this->checks();

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
		$this->assertStringContainsString( self::GLUED, get_post( $id )->post_content );
	}

	/**
	 * A post published through XML-RPC.
	 */
	public function test_a_post_published_through_xml_rpc_asks_no_other_host(): void {
		require_once ABSPATH . WPINC . '/class-IXR.php';
		require_once ABSPATH . WPINC . '/class-wp-xmlrpc-server.php';
		add_filter( 'pre_option_enable_xmlrpc', '__return_true' );
		$user = self::factory()->user->create(
			array(
				'role'       => 'administrator',
				'user_login' => 'xmlrpc-author',
				'user_pass'  => 'xmlrpc-author-pass',
			)
		);
		$this->assertIsInt( $user );

		$server = new wp_xmlrpc_server();
		$id     = $server->wp_newPost(
			array(
				1,
				'xmlrpc-author',
				'xmlrpc-author-pass',
				array(
					'post_title'   => 'A post',
					'post_status'  => 'publish',
					'post_content' => self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ),
				),
			)
		);
		$this->assertIsString( $id );
		$this->assertSame( '1', get_post_meta( (int) $id, '_encloseme', true ) );
		$this->checks();

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( (int) $id, 'enclosure', false ) );
	}

	/**
	 * A scheduled post, when its time comes.
	 */
	public function test_a_scheduled_post_asks_no_other_host_when_it_is_published(): void {
		$id = wp_insert_post(
			array(
				'post_status'  => 'future',
				'post_date'    => gmdate( 'Y-m-d H:i:s', time() + DAY_IN_SECONDS ),
				'post_title'   => 'A post',
				'post_content' => wp_slash( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) ),
			)
		);
		$this->assertSame( 'future', get_post_status( $id ) );
		$this->assertSame( array(), get_post_meta( $id, '_encloseme', false ) );

		wp_publish_post( $id );
		$this->assertSame( '1', get_post_meta( $id, '_encloseme', true ) );
		$this->checks();

		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * A revision is never checked by WordPress, and its content is not read here for the
	 * post: the post's own content is.
	 */
	public function test_a_revision_is_not_checked_and_the_post_itself_is_read(): void {
		$id = $this->publish( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) );
		wp_update_post(
			array(
				'ID'           => $id,
				'post_content' => wp_slash( '<!-- wp:paragraph --><p><a href="' . self::LISTEN . '">The episode</a></p><!-- /wp:paragraph -->' ),
			)
		);
		$revisions = wp_get_post_revisions( $id );
		$this->assertNotEmpty( $revisions );
		foreach ( $revisions as $revision ) {
			$this->assertSame( array(), get_post_meta( $revision->ID, '_encloseme', false ) );
			$this->assertSame( array(), get_post_meta( $revision->ID, '_pingme', false ) );
		}
		$this->asked = array();

		$this->checks();

		$this->assertSame( array( 'HEAD ' . self::LISTEN, 'GET ' . self::LISTEN, 'HEAD ' . self::LISTEN ), $this->asked );
	}

	/**
	 * Publishes a post as WordPress handled it before this class took the plugin's
	 * addresses out, so that WordPress itself stores what it stored then.
	 *
	 * @param string $content Content.
	 */
	private function publish_as_before( string $content ): int {
		remove_action( 'pre_ping', array( Link_Checks::class, 'pings' ), 10 );
		remove_filter( 'enclosure_links', array( Link_Checks::class, 'enclosures' ), 10 );
		remove_action( 'wp_after_insert_post', array( Link_Checks::class, 'post_saved' ), 10 );
		$id = $this->publish( $content );
		add_action( 'pre_ping', array( Link_Checks::class, 'pings' ), 10, 3 );
		add_filter( 'enclosure_links', array( Link_Checks::class, 'enclosures' ), 10, 2 );
		add_action( 'wp_after_insert_post', array( Link_Checks::class, 'post_saved' ), 10, 1 );
		$this->asked = array();
		return $id;
	}

	/**
	 * The entry WordPress stored for a block that saves both addresses.
	 */
	private static function stored(): string {
		return self::GLUED . "\n0\naudio/mpeg\n";
	}

	/**
	 * A post that holds a Player set to an episode, published before.
	 */
	private function post_published_before(): int {
		$id = $this->publish_as_before( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) );
		$this->assertSame( array( self::stored() ), get_post_meta( $id, 'enclosure', false ) );
		return $id;
	}

	/**
	 * What WordPress stored before, and what its feed printed: the starting point of every
	 * clean-up test, made by WordPress itself here and not written in by the test.
	 */
	public function test_before_wordpress_stored_one_entry_and_the_feed_printed_it(): void {
		$id = $this->post_published_before();

		$this->assertSame( '<enclosure url="https://the-long-table.example.test/e/sourdough,audioUrl:https://m.example.test/e2e/sourdough.mp3" length="0" type="audio/mpeg" />' . "\n", $this->feed_enclosures( $id ) );
	}

	/**
	 * A post with only that entry: gone at the post's next save.
	 */
	public function test_the_stored_entry_is_removed_when_the_post_is_next_saved(): void {
		$id = $this->post_published_before();

		wp_update_post(
			array(
				'ID'         => $id,
				'post_title' => 'A post, saved again',
			)
		);

		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
		$this->assertSame( '', $this->feed_enclosures( $id ) );
		$this->checks();
		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * A post with that entry and real ones: only that entry goes.
	 */
	public function test_real_enclosures_beside_the_stored_entry_are_kept(): void {
		$id     = $this->post_published_before();
		$theirs = array(
			"https://podcast.example.test/audio/one.mp3\n1234\naudio/mpeg\n",
			// As a podcasting plugin stores one, with a fourth line of its own that holds quotes.
			"https://podcast.example.test/audio/two.mp3\n5678\naudio/mpeg\n" . 'a:1:{s:8:"duration";s:8:"00:30:00";}',
		);
		foreach ( $theirs as $entry ) {
			add_post_meta( $id, 'enclosure', wp_slash( $entry ) );
		}

		$this->assertSame( 1, Link_Checks::clean( $id ) );

		$this->assertSame( $theirs, get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * Real enclosures whose address merely holds one of the block's hosts or addresses.
	 *
	 * @return array<string,array{string}>
	 */
	public function real_enclosures(): array {
		return array(
			'a file on the show\'s host'             => array( "https://the-long-table.example.test/e/sourdough.mp3\n10\naudio/mpeg\n" ),
			'the block\'s audio file itself'         => array( self::AUDIO . "\n10\naudio/mpeg\n" ),
			'the block\'s episode page itself'       => array( self::LISTEN . "\n10\naudio/mpeg\n" ),
			'the two addresses in a query'           => array( 'https://podcast.example.test/get?page=' . self::LISTEN . '&audioUrl=' . self::AUDIO . "\n10\naudio/mpeg\n" ),
			'quotes after the first line only'       => array( self::AUDIO . "\n10\naudio/mpeg\n" . 'a:1:{s:4:"note";s:' . strlen( self::GLUED ) . ':"' . self::GLUED . '";}' ),
			'an address with a quote, not this post' => array( 'https://another-show.example.test/e/rye","audioUrl":"https://m.example.test/e2e/rye.mp3' . "\n0\naudio/mpeg\n" ),
			'the stored address with more after it'  => array( self::GLUED . '?x=1' . "\n0\naudio/mpeg\n" ),
			'the stored address with a space before' => array( ' ' . self::GLUED . "\n0\naudio/mpeg\n" ),
		);
	}

	/**
	 * Each of those is left.
	 *
	 * @dataProvider real_enclosures
	 *
	 * @param string $entry An enclosure entry.
	 */
	public function test_an_entry_that_is_not_exactly_the_stored_one_is_left( string $entry ): void {
		$id = $this->publish( self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) ) );
		add_post_meta( $id, 'enclosure', wp_slash( $entry ) );

		$this->assertSame( 0, Link_Checks::clean( $id ) );
		$this->assertSame( 0, Link_Checks::run() );

		$this->assertSame( array( $entry ), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * A post whose block was since taken out: the entry cannot be told from another's, so
	 * it is left. WordPress itself removes an entry whose link is no longer in the post,
	 * at its own check after the next save of the published post.
	 */
	public function test_an_entry_whose_block_was_removed_is_left_for_wordpress_to_remove(): void {
		$id = $this->post_published_before();
		wp_update_post(
			array(
				'ID'           => $id,
				'post_status'  => 'draft',
				'post_content' => wp_slash( '<!-- wp:paragraph --><p>The player is gone.</p><!-- /wp:paragraph -->' ),
			)
		);

		$this->assertSame( 0, Link_Checks::clean( $id ) );
		$this->assertSame( 0, Link_Checks::run() );
		$this->assertSame( array( self::stored() ), get_post_meta( $id, 'enclosure', false ) );

		wp_publish_post( $id );
		$this->checks();

		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
		$this->assertSame( array(), $this->asked );
	}

	/**
	 * A block that saved the audio file's address alone: WordPress stored that address as
	 * it is, one whole address, which a podcasting plugin or the author could have stored
	 * for the same file. It is left.
	 */
	public function test_an_entry_that_is_one_whole_address_is_left(): void {
		$content = self::block(
			'player',
			array(
				'episode'  => self::EPISODE,
				'snapshot' => array(
					'title'    => 'Sourdough',
					'audioUrl' => self::AUDIO,
				),
			)
		);
		$id      = $this->publish_as_before( $content );
		$entry   = self::AUDIO . "\n0\naudio/mpeg\n";
		$this->assertSame( array( $entry ), get_post_meta( $id, 'enclosure', false ) );
		$this->assertSame( array( self::AUDIO ), Link_Checks::own( $content ) );

		$this->assertSame( 0, Link_Checks::clean( $id ) );
		$this->assertSame( 0, Link_Checks::run() );
		wp_update_post(
			array(
				'ID'         => $id,
				'post_title' => 'Saved again',
			)
		);
		$this->checks();

		$this->assertSame( array( $entry ), get_post_meta( $id, 'enclosure', false ) );
		$this->assertSame( array(), $this->asked );
	}

	/**
	 * Cleaning a post twice removes nothing the second time.
	 */
	public function test_cleaning_a_post_twice_is_safe(): void {
		$id = $this->post_published_before();

		$this->assertSame( 1, Link_Checks::clean( $id ) );
		$this->assertSame( 0, Link_Checks::clean( $id ) );
		$this->assertSame( 0, Link_Checks::clean( 0 ) );
		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * Existing posts: the scheduled run looks at a fixed number of rows, notes how far it
	 * got and asks to be run again, until every row has been looked at.
	 */
	public function test_existing_posts_are_cleaned_some_rows_at_a_time(): void {
		$first  = $this->post_published_before();
		$decoys = $this->publish( '<!-- wp:paragraph --><p>A podcast post.</p><!-- /wp:paragraph -->' );
		for ( $i = 0; $i < Link_Checks::ROWS_PER_RUN; $i++ ) {
			add_post_meta( $decoys, 'enclosure', wp_slash( "https://podcast.example.test/audio/$i.mp3\n1\naudio/mpeg\n" . 'a:1:{s:8:"duration";s:8:"00:30:00";}' ) );
		}
		$last = $this->post_published_before();
		delete_option( Link_Checks::CLEANUP_OPTION );
		wp_unschedule_hook( Link_Checks::CLEANUP_HOOK );

		$this->assertSame( 1, Link_Checks::run() );

		$this->assertSame( array(), get_post_meta( $first, 'enclosure', false ) );
		$this->assertSame( array( self::stored() ), get_post_meta( $last, 'enclosure', false ) );
		$this->assertIsNumeric( get_option( Link_Checks::CLEANUP_OPTION ) );
		$this->assertNotFalse( wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );
		wp_unschedule_hook( Link_Checks::CLEANUP_HOOK );

		$this->assertSame( 1, Link_Checks::run() );

		$this->assertSame( array(), get_post_meta( $last, 'enclosure', false ) );
		$this->assertCount( Link_Checks::ROWS_PER_RUN, get_post_meta( $decoys, 'enclosure', false ) );
		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
		$this->assertFalse( wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );

		// Run again, and asked to schedule again: nothing more happens.
		$again = $this->post_published_before();
		$this->assertSame( 0, Link_Checks::run() );
		Link_Checks::schedule();
		$this->assertFalse( wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );
		$this->assertSame( array( self::stored() ), get_post_meta( $again, 'enclosure', false ) );
	}

	/**
	 * The run is asked for once per site, and through WP-Cron's own hook.
	 */
	public function test_the_run_is_scheduled_until_it_is_done(): void {
		delete_option( Link_Checks::CLEANUP_OPTION );
		wp_unschedule_hook( Link_Checks::CLEANUP_HOOK );
		$id = $this->post_published_before();

		Link_Checks::schedule();
		$at = wp_next_scheduled( Link_Checks::CLEANUP_HOOK );
		$this->assertNotFalse( $at );
		$this->assertSame( '0', (string) get_option( Link_Checks::CLEANUP_OPTION ) );
		Link_Checks::schedule();
		$this->assertSame( $at, wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );
		$events = 0;
		foreach ( _get_cron_array() as $at_time ) {
			$events += count( $at_time[ Link_Checks::CLEANUP_HOOK ] ?? array() );
		}
		$this->assertSame( 1, $events );
		$this->assertContains( Link_Checks::CLEANUP_HOOK, \ShowFM\Plugin::CRON_HOOKS );

		do_action( Link_Checks::CLEANUP_HOOK );

		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
	}

	/**
	 * A site with no entry that could be one to remove is done at once, and nothing is
	 * scheduled for it: also when it has real enclosures.
	 */
	public function test_a_site_with_nothing_to_remove_schedules_nothing(): void {
		$id = $this->publish( '<!-- wp:paragraph --><p>A podcast post.</p><!-- /wp:paragraph -->' );
		add_post_meta( $id, 'enclosure', "https://podcast.example.test/audio/one.mp3\n1234\naudio/mpeg\n" );
		delete_option( Link_Checks::CLEANUP_OPTION );
		wp_unschedule_hook( Link_Checks::CLEANUP_HOOK );

		Link_Checks::schedule();

		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
		$this->assertFalse( wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );
		$this->assertSame( 0, Link_Checks::run() );
	}

	/**
	 * The run itself, on a site with nothing stored, is done at once too.
	 */
	public function test_a_run_on_a_site_with_nothing_stored_is_done_at_once(): void {
		delete_option( Link_Checks::CLEANUP_OPTION );

		$this->assertSame( 0, Link_Checks::run() );
		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
	}

	/**
	 * On a network each site has its own run and its own note of how far it got.
	 */
	public function test_each_site_of_a_network_is_cleaned_by_its_own_run(): void {
		if ( ! is_multisite() ) {
			$this->markTestSkipped( 'Runs on a network only.' );
		}
		$here = $this->post_published_before();
		delete_option( Link_Checks::CLEANUP_OPTION );
		$other = self::factory()->blog->create();
		switch_to_blog( $other );
		$there = $this->post_published_before();
		restore_current_blog();

		$this->assertSame( 1, Link_Checks::run() );

		$this->assertSame( array(), get_post_meta( $here, 'enclosure', false ) );
		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
		switch_to_blog( $other );
		$this->assertSame( array( self::stored() ), get_post_meta( $there, 'enclosure', false ) );
		$this->assertFalse( get_option( Link_Checks::CLEANUP_OPTION ) );
		Link_Checks::schedule();
		$this->assertNotFalse( wp_next_scheduled( Link_Checks::CLEANUP_HOOK ) );
		$this->assertSame( 1, Link_Checks::run() );
		$this->assertSame( array(), get_post_meta( $there, 'enclosure', false ) );
		$this->assertSame( Link_Checks::DONE, get_option( Link_Checks::CLEANUP_OPTION ) );
		restore_current_blog();
	}

	/**
	 * A block comment changed by hand so that its attributes never close: the comment ends
	 * where it ends, at its first `-->`. A link the author wrote after it is not the
	 * plugin's own, also when a later block has attributes of its own, and what WordPress
	 * reads in the broken comment is left to WordPress as well.
	 */
	public function test_a_comment_whose_attributes_never_close_takes_no_link_of_the_authors(): void {
		$theirs  = 'https://author.example.test/a/page.html';
		$content = '<!-- wp:showfm/booking {"link":"' . self::BOOKING . '" -->' . "\n"
			. '<!-- wp:paragraph --><p><a href="' . $theirs . '">x</a></p><!-- /wp:paragraph -->' . "\n"
			. '<!-- wp:paragraph {"align":"center"} --><p>y</p><!-- /wp:paragraph -->';

		$this->assertSame( array(), Link_Checks::own( $content ) );

		$this->publish( $content );

		$this->assertContains( 'HEAD ' . $theirs, $this->asked );
		$this->assertContains( 'HEAD ' . self::BOOKING, $this->asked );
	}

	/**
	 * The same with a whole block of the plugin's after the broken one: that block's
	 * addresses are the plugin's own, and the author's link between the two is not.
	 */
	public function test_a_whole_block_after_a_broken_comment_is_still_the_plugins_own(): void {
		$theirs  = 'https://author.example.test/a/page.html';
		$content = '<!-- wp:showfm/player {"episode":"' . self::EPISODE . '" -->' . "\n"
			. '<!-- wp:paragraph --><p><a href="' . $theirs . '">x</a></p><!-- /wp:paragraph -->' . "\n"
			. self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) );

		$this->assertSame( array( self::GLUED ), Link_Checks::own( $content ) );

		$this->publish( $content );

		$this->assertContains( 'HEAD ' . $theirs, $this->asked );
		$this->assertSame( array(), preg_grep( '~' . preg_quote( self::LISTEN, '~' ) . '~', $this->asked ) );
	}

	/**
	 * A comment written by hand with `-->` inside its attributes ends there too. The editor
	 * never writes one (it saves two hyphens as `\u002d\u002d`), so it is not taken for one
	 * of the plugin's, and WordPress checks what it reads in it.
	 */
	public function test_a_comment_with_its_end_written_inside_its_attributes_is_left_to_wordpress(): void {
		$content = '<!-- wp:showfm/booking {"link":"' . self::BOOKING . '","note":"a --> b"} /-->';

		$this->assertSame( array(), Link_Checks::own( $content ) );

		$this->publish( $content );

		$this->assertContains( 'HEAD ' . self::BOOKING, $this->asked );
	}

	/**
	 * Two hyphens, an ampersand and angle brackets as the editor saves them in a block's
	 * attributes: the comment is read whole.
	 */
	public function test_a_comment_as_the_editor_escapes_it_is_read_whole(): void {
		$content = self::block(
			'player',
			array(
				'episode'  => self::EPISODE,
				'snapshot' => array(
					'title'     => 'Bread --> butter & <jam>',
					'listenUrl' => self::LISTEN,
					'audioUrl'  => self::AUDIO,
				),
			)
		);
		$this->assertStringNotContainsString( '--> butter', $content );

		$this->assertSame( array( self::GLUED ), Link_Checks::own( $content ) );
	}

	/**
	 * Saved copies in which WordPress writes a backslash: an ampersand or two hyphens in an
	 * address (as the editor saves them), and every slash escaped (as PHP writes JSON).
	 *
	 * @return array<string,array{string}>
	 */
	public function escaped_forms(): array {
		$attrs = static function ( string $listen, string $audio ): array {
			return array(
				'episode'  => self::EPISODE,
				'snapshot' => array(
					'title'     => 'Sourdough',
					'listenUrl' => $listen,
					'audioUrl'  => $audio,
				),
			);
		};
		return array(
			'an ampersand in the audio address' => array( self::block( 'player', $attrs( self::LISTEN, self::AUDIO . '?a=1&b=2' ) ) ),
			'two hyphens in the listen address' => array( self::block( 'player', $attrs( 'https://the-long-table.example.test/e/sour--dough', self::AUDIO ) ) ),
			'every slash escaped'               => array( '<!-- wp:showfm/player ' . json_encode( $attrs( self::LISTEN, self::AUDIO ) ) . ' /-->' ), // phpcs:ignore WordPress.WP.AlternativeFunctions.json_encode_json_encode -- PHP's own form, escaped slashes and all, is the point.
		);
	}

	/**
	 * WordPress read the backslashes as part of the address and stored the address without
	 * them. That entry is removed too: at the post's next save, and by the scheduled run.
	 *
	 * @dataProvider escaped_forms
	 *
	 * @param string $content Content.
	 */
	public function test_an_entry_stored_without_the_comments_backslashes_is_removed( string $content ): void {
		// Saved by someone who may write any markup, so that the comment is kept as written.
		$editor = self::factory()->user->create( array( 'role' => 'administrator' ) );
		grant_super_admin( $editor );
		wp_set_current_user( $editor );
		$saved = $this->publish_as_before( $content );
		$this->assertSame( $content, get_post( $saved )->post_content );
		$other = $this->publish_as_before( $content );
		foreach ( array( $saved, $other ) as $id ) {
			$stored = get_post_meta( $id, 'enclosure', false );
			$this->assertCount( 1, $stored );
			$this->assertStringContainsString( '"', explode( "\n", $stored[0] )[0] );
			$this->assertStringNotContainsString( '\\', $stored[0] );
		}
		$theirs = "https://podcast.example.test/audio/one.mp3\n1234\naudio/mpeg\n";
		add_post_meta( $saved, 'enclosure', wp_slash( $theirs ) );

		wp_update_post(
			array(
				'ID'         => $saved,
				'post_title' => 'A post, saved again',
			)
		);
		$this->assertSame( array( $theirs ), get_post_meta( $saved, 'enclosure', false ) );

		delete_option( Link_Checks::CLEANUP_OPTION );
		$this->assertSame( 1, Link_Checks::run() );
		$this->assertSame( array(), get_post_meta( $other, 'enclosure', false ) );

		// WordPress's own check after that save asks nothing and stores nothing again.
		$this->checks();
		$this->assertSame( array(), $this->asked );
		$this->assertSame( array(), preg_grep( '/"/', get_post_meta( $saved, 'enclosure', false ) ) );
	}

	/**
	 * An entry is removed by its own row. One beside it that differs only in letter case,
	 * which the database's comparison takes for the same, is not the stored one and stays.
	 */
	public function test_cleaning_a_post_leaves_an_entry_that_differs_in_letter_case(): void {
		$id       = $this->post_published_before();
		$capitals = strtoupper( self::GLUED ) . "\n0\naudio/mpeg\n";
		add_post_meta( $id, 'enclosure', wp_slash( $capitals ) );

		$this->assertSame( 1, Link_Checks::clean( $id ) );

		$this->assertSame( array( $capitals ), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * Two of the same stored entry on one post are both removed, each by its own row.
	 */
	public function test_cleaning_a_post_removes_the_stored_entry_as_often_as_it_is_there(): void {
		$id = $this->post_published_before();
		add_post_meta( $id, 'enclosure', wp_slash( self::stored() ) );

		$this->assertSame( 2, Link_Checks::clean( $id ) );

		$this->assertSame( array(), get_post_meta( $id, 'enclosure', false ) );
	}

	/**
	 * Saved content is never changed by any of this.
	 */
	public function test_saved_content_is_left_as_it_was(): void {
		$content = self::block( 'player', array( 'episode' => self::EPISODE ) + array( 'snapshot' => self::episode_snapshot() ) );
		$id      = $this->post_published_before();
		$before  = get_post( $id )->post_content;
		$this->assertSame( $content, $before );

		Link_Checks::clean( $id );
		Link_Checks::run();
		wp_update_post(
			array(
				'ID'         => $id,
				'post_title' => 'A post, saved again',
			)
		);
		$this->checks();

		$this->assertSame( $before, get_post( $id )->post_content );
	}
}
