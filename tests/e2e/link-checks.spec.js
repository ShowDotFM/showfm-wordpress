/**
 * WordPress's link checks and the plugin's blocks. When a post is published, WordPress
 * reads its content for addresses and asks each one for its headers. The plugin keeps the
 * addresses its own blocks and shortcodes save out of that, and leaves a link the author
 * wrote to WordPress.
 *
 * The test site's server asks no other host: the outgoing request guard
 * (`tests/e2e/guard.js`) refuses every request, lists it, and fails the run for any but the
 * one address that is the guard's own check. The link "the author wrote" here is that
 * address, so that the test can see WordPress's check really ran. The guard keeps
 * WordPress's link checks off in the test site, and this file turns them on for itself.
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const GUARD = '/showfm-e2e-guard/v1/outgoing';
const SWITCH = '/showfm-e2e-guard/v1/link-checks';
const AUTHORS_LINK = 'https://showfm-e2e-guard.invalid/probe';
const EPISODE = '11111111-2222-4333-8444-555555555555';
const SHOW = '99999999-2222-4333-8444-555555555555';
const LISTEN = 'https://the-long-table.show.fm/e/sourdough';
const AUDIO = 'https://m.cdn.media/e2e/sourdough.mp3';
const BOOKING = 'https://book.show.fm/the-long-table/guest-interview';

/**
 * A block as the editor saves it.
 *
 * @param {string} name       Block name without the namespace.
 * @param {Object} attributes Attributes.
 * @return {string} The block's comment.
 */
function block( name, attributes ) {
	return `<!-- wp:showfm/${ name } ${ JSON.stringify( attributes ) } /-->`;
}

const snapshot = { title: 'Sourdough', listenUrl: LISTEN, audioUrl: AUDIO };
const CONTENT = [
	`<!-- wp:paragraph --><p>Read <a href="${ AUTHORS_LINK }">this</a>.</p><!-- /wp:paragraph -->`,
	block( 'player', { episode: EPISODE, snapshot } ),
	block( 'play', { podcast: SHOW, episode: EPISODE, snapshot } ),
	block( 'transcript', { episode: EPISODE, snapshot } ),
	block( 'episodes', {
		podcast: SHOW,
		snapshot: {
			title: 'The Long Table',
			listenUrl: 'https://show.fm/the-long-table',
		},
	} ),
	block( 'booking', { link: BOOKING } ),
	`<!-- wp:shortcode -->[showfm type="booking" link="${ BOOKING }"]<!-- /wp:shortcode -->`,
	block( 'booking-receipt', {} ),
].join( '\n\n' );

test.describe( 'WordPress’s link checks and the show.fm blocks', () => {
	// The guard keeps WordPress's link checks off for the other tests. Here they are on.
	test.beforeAll( async ( { requestUtils } ) => {
		const answer = await requestUtils.rest( {
			method: 'POST',
			path: SWITCH,
			data: { on: true },
		} );
		expect( answer.on ).toBe( true );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await requestUtils.rest( {
			method: 'POST',
			path: SWITCH,
			data: { on: false },
		} );
		await requestUtils.deleteAllPosts();
	} );

	test( 'publishing a post that holds every block asks only for the link the author wrote', async ( {
		requestUtils,
	} ) => {
		const before = ( await requestUtils.rest( { path: GUARD } ) ).requests
			.length;

		const post = await requestUtils.rest( {
			method: 'POST',
			path: '/wp/v2/posts',
			data: {
				title: 'Every block, and one link',
				status: 'publish',
				content: CONTENT,
			},
		} );
		// Saved as given: the blocks' addresses are still in the content.
		expect( post.content.raw ).toContain( `"audioUrl":"${ AUDIO }"` );
		expect( post.content.raw ).toContain( BOOKING );

		// Saved again while published: WordPress checks again.
		await requestUtils.rest( {
			method: 'POST',
			path: `/wp/v2/posts/${ post.id }`,
			data: { excerpt: 'Saved again.' },
		} );

		const asked = ( await requestUtils.rest( { path: GUARD } ) ).requests
			.slice( before )
			.filter( ( entry ) => /do_enclose|pingback/.test( entry.from ) )
			.map(
				( entry ) => `${ entry.what } ${ entry.method } ${ entry.url }`
			);
		expect( asked.length ).toBeGreaterThan( 0 );
		expect( [ ...new Set( asked ) ] ).toEqual( [
			`probe HEAD ${ AUTHORS_LINK }`,
		] );

		// Nothing was stored on the post for a block.
		const saved = await requestUtils.rest( {
			path: `/wp/v2/posts/${ post.id }`,
			params: { context: 'edit' },
		} );
		expect( saved.status ).toBe( 'publish' );
		const feed = await requestUtils.request.get( '/?feed=rss2' );
		expect( await feed.text() ).not.toContain( '<enclosure' );
	} );
} );
