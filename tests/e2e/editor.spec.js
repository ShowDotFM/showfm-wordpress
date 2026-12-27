/**
 * The block editor UI (WP-2b): each block inserts, picks a show and an episode, changes its
 * controls, previews the real element in the editor iframe, saves and renders on the front
 * end. Also the connected show picker with a scheduled episode, and the "show.fm" post panel.
 *
 * The test plugin `showfm-e2e-fixtures` answers the server's show.fm requests; the browser's
 * own element requests are answered here with `page.route`.
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const PODCAST = '33333333-3333-4333-8333-333333333333';
const SOURDOUGH = '22222222-2222-4222-8222-222222222222';
const KNIVES = '55555555-5555-4555-8555-555555555555';
const PUDDING = '66666666-6666-4666-8666-666666666666';
const SOURDOUGH_TITLE =
	'Sourdough, salt and the slow return of the village bakery';

const podcast = {
	id: PODCAST,
	slug: 'the-long-table',
	title: 'The Long Table',
	artwork: { url: null },
	brand_color: '#C8553D',
	links: { listen: 'https://the-long-table.show.fm' },
	branding: { show_powered_by: false },
};
const episode = ( id, slug, title ) => ( {
	id,
	slug,
	title,
	published_at: '2026-09-24T09:00:00.000Z',
	season_number: 2,
	episode_number: 4,
	audio: {
		url: `https://m.cdn.media/e2e/${ slug }.mp3`,
		content_type: 'audio/mpeg',
		duration_seconds: 3120,
	},
	artwork: { url: null },
	links: { listen: `https://the-long-table.show.fm/e/${ slug }` },
	transcript:
		slug === 'sourdough'
			? { url: 'https://m.cdn.media/e2e/sourdough.vtt', type: 'text/vtt' }
			: null,
	podcast,
} );

/**
 * Answers the elements' own requests from the browser to the public API.
 *
 * @param {import('@playwright/test').Page} page Page.
 */
async function routePublicApi( page ) {
	await page.route( 'https://m.cdn.media/**', ( route ) =>
		route.request().url().endsWith( '.vtt' )
			? route.fulfill( {
					status: 200,
					contentType: 'text/vtt',
					headers: { 'access-control-allow-origin': '*' },
					body: 'WEBVTT\n\n00:00.000 --> 00:05.000\n<v Tom>Welcome to the bakery.\n\n00:05.000 --> 00:09.000\n<v Maya>It smells wonderful.\n',
				} )
			: route.fulfill( { status: 404 } )
	);
	await page.route( 'https://api.show.fm/**', ( route ) => {
		const path = new URL( route.request().url() ).pathname;
		const bodies = {
			[ `/v1/episodes/${ SOURDOUGH }` ]: {
				data: episode( SOURDOUGH, 'sourdough', SOURDOUGH_TITLE ),
			},
			[ `/v1/episodes/${ KNIVES }` ]: {
				data: episode( KNIVES, 'knives', 'Knives' ),
			},
			[ `/v1/podcasts/${ PODCAST }` ]: { data: podcast },
			[ `/v1/podcasts/${ PODCAST }/episodes` ]: {
				data: [ episode( SOURDOUGH, 'sourdough', SOURDOUGH_TITLE ) ],
				podcast,
				pagination: { next_cursor: null },
			},
		};
		const body = bodies[ path ];
		return route.fulfill( {
			status: body ? 200 : 404,
			contentType: 'application/json',
			headers: { 'access-control-allow-origin': '*' },
			body: JSON.stringify( body || { error: { code: 'not_found' } } ),
		} );
	} );
}

/**
 * Sets the site's connection through the test plugin.
 *
 * @param {Object}  requestUtils Request utils.
 * @param {boolean} connected    Whether to connect.
 */
async function setConnection( requestUtils, connected ) {
	// Start from an empty cache, so no answer from an earlier run is reused.
	await requestUtils.rest( { method: 'POST', path: '/showfm-e2e/v1/reset' } );
	await requestUtils.rest( {
		method: 'POST',
		path: '/showfm-e2e/v1/connection',
		data: { connected },
	} );
}

/**
 * Chooses a show by address, then an episode, in the block's placeholder.
 *
 * @param {Object} editor Editor utils.
 * @param {string} title  Episode title, or "Latest episode".
 */
async function chooseByAddress( editor, title ) {
	const canvas = editor.canvas;
	await canvas
		.getByLabel( 'Show address or slug' )
		.last()
		.fill( 'the-long-table.show.fm' );
	await canvas.getByRole( 'button', { name: 'Continue' } ).last().click();
	if ( title ) {
		await canvas
			.getByRole( 'radio', { name: new RegExp( title ) } )
			.click();
		await canvas
			.getByRole( 'button', { name: 'Use this episode' } )
			.click();
	}
}

/**
 * Publishes and returns the post's front-end URL.
 *
 * @param {Object}                          editor Editor utils.
 * @param {import('@playwright/test').Page} page   Page.
 * @return {Promise<string>} Link.
 */
async function publish( editor, page ) {
	await editor.publishPost();
	return page.evaluate( () =>
		window.wp.data.select( 'core/editor' ).getPermalink()
	);
}

test.describe( 'show.fm blocks in the editor', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await requestUtils.activatePlugin( 'show-fm-podcast-player' );
		await requestUtils.activatePlugin( 'test-fixtures-for-show-fm' );
		await setConnection( requestUtils, false );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await setConnection( requestUtils, false );
		await requestUtils.deleteAllPosts();
		// Leave no fixture answers behind for other specs.
		await requestUtils.deactivatePlugin( 'test-fixtures-for-show-fm' );
	} );

	test.beforeEach( async ( { admin, page } ) => {
		await routePublicApi( page );
		await admin.createNewPost();
	} );

	test( 'Player: address, episode, controls, heading level, front end', async ( {
		editor,
		page,
	} ) => {
		await editor.insertBlock( { name: 'showfm/player' } );
		await expect(
			editor.canvas.getByText( 'Connect to show.fm', { exact: true } )
		).toBeVisible();
		await chooseByAddress( editor, 'Sourdough' );

		const element = editor.canvas.locator(
			`showfm-player[episode="${ SOURDOUGH }"]`
		);
		await expect( element ).toHaveCount( 1 );
		// The real element, upgraded inside the editor iframe.
		await expect
			.poll( () =>
				element.evaluate(
					( node ) =>
						!! node.ownerDocument.defaultView.customElements.get(
							'showfm-player'
						)
				)
			)
			.toBe( true );

		await editor.openDocumentSettingsSidebar();
		await page
			.getByRole( 'region', { name: 'Editor settings' } )
			.getByRole( 'tab', { name: 'Block' } )
			.click();
		const inspector = page.getByRole( 'region', {
			name: 'Editor settings',
		} );
		await expect( inspector.getByText( SOURDOUGH_TITLE ) ).toBeVisible();
		await inspector.getByRole( 'radio', { name: 'Compact' } ).click();
		await inspector.getByLabel( 'Show the title as a heading' ).check();
		await editor.clickBlockToolbarButton( 'Change level' );
		await page.getByRole( 'menuitemradio', { name: 'Heading 4' } ).click();
		await expect( element ).toHaveAttribute( 'size', 'compact' );
		await expect( element ).toHaveAttribute( 'heading-level', '4' );

		const link = await publish( editor, page );
		await page.goto( link );
		const front = page.locator( `showfm-player[episode="${ SOURDOUGH }"]` );
		await expect( front ).toHaveAttribute( 'size', 'compact' );
		await expect( front ).toHaveAttribute( 'heading-level', '4' );
		// The insert-time snapshot is the server fallback before the cache is warm.
		const html = await ( await page.request.get( link ) ).text();
		expect( html ).toContain(
			'<a href="https://the-long-table.show.fm/e/sourdough">'
		);
		expect( html ).toContain(
			`<audio controls preload="none" src="https://m.cdn.media/e2e/sourdough.mp3" aria-label="${ SOURDOUGH_TITLE }"></audio>`
		);
	} );

	test( 'Episode list: show, count, style, front end', async ( {
		editor,
		page,
	} ) => {
		await editor.insertBlock( { name: 'core/heading' } );
		await editor.canvas
			.getByRole( 'document', { name: 'Block: Heading' } )
			.fill( 'Episodes' );
		await editor.insertBlock( { name: 'showfm/episodes' } );
		await chooseByAddress( editor );
		const element = editor.canvas.locator(
			`showfm-episodes[podcast="${ PODCAST }"]`
		);
		await expect( element ).toHaveCount( 1 );
		// One level below the H2 above it.
		await expect( element ).toHaveAttribute( 'heading-level', '3' );

		await editor.openDocumentSettingsSidebar();
		const inspector = page.getByRole( 'region', {
			name: 'Editor settings',
		} );
		await inspector.getByRole( 'tab', { name: 'Block' } ).click();
		await inspector
			.getByRole( 'spinbutton', { name: 'Number of episodes' } )
			.fill( '3' );
		await inspector.getByRole( 'radio', { name: 'Minimal' } ).click();
		await inspector.getByLabel( 'Hide trailers' ).check();
		await expect( element ).toHaveAttribute( 'count', '3' );

		const link = await publish( editor, page );
		await page.goto( link );
		const front = page.locator( `showfm-episodes[podcast="${ PODCAST }"]` );
		await expect( front ).toHaveAttribute( 'count', '3' );
		await expect( front ).toHaveAttribute( 'variant', 'minimal' );
		await expect( front ).toHaveAttribute( 'hide', 'trailer' );
		await expect( front ).toHaveAttribute( 'heading-level', '3' );
	} );

	test( 'Play button and a Transcript following a Player, front end', async ( {
		editor,
		page,
	} ) => {
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, 'Sourdough' );

		await editor.insertBlock( { name: 'showfm/play' } );
		await chooseByAddress( editor, 'Knives' );
		await editor.openDocumentSettingsSidebar();
		const inspector = page.getByRole( 'region', {
			name: 'Editor settings',
		} );
		await inspector.getByRole( 'tab', { name: 'Block' } ).click();
		await inspector.getByRole( 'radio', { name: 'Large' } ).click();
		await inspector.getByLabel( 'Mini-player', { exact: true } ).uncheck();
		await expect(
			inspector.getByText( 'Visitors can only play and pause.' ).first()
		).toBeVisible();

		await editor.insertBlock( { name: 'showfm/transcript' } );
		await editor.canvas
			.getByRole( 'button', { name: SOURDOUGH_TITLE.slice( 0, 30 ) } )
			.click();
		await inspector
			.getByRole( 'spinbutton', { name: 'Height' } )
			.fill( '400' );
		const transcript = editor.canvas.locator( 'showfm-transcript' );
		await expect( transcript ).toHaveAttribute( 'height', '400' );
		const followed = await transcript.getAttribute( 'for' );
		expect( followed ).toMatch( /^showfm-player-/ );

		const link = await publish( editor, page );
		await page.goto( link );
		await expect(
			page.locator( `showfm-play[episode="${ KNIVES }"]` )
		).toHaveAttribute( 'mini-player', 'off' );
		await expect(
			page.locator( `showfm-play[episode="${ KNIVES }"]` )
		).toHaveAttribute( 'size', 'lg' );
		await expect(
			page.locator( `showfm-player#${ followed }` )
		).toHaveCount( 1 );
		const front = page.locator( `showfm-transcript[for="${ followed }"]` );
		await expect( front ).toHaveAttribute( 'episode', SOURDOUGH );
		await expect( front ).toHaveAttribute( 'height', '400' );
	} );

	test( 'Connected: the account’s shows and a scheduled episode', async ( {
		editor,
		requestUtils,
	} ) => {
		await setConnection( requestUtils, true );
		try {
			await editor.page.reload();
			await editor.insertBlock( { name: 'showfm/player' } );
			const canvas = editor.canvas;
			await expect( canvas.getByText( 'Choose a show.' ) ).toBeVisible();
			await canvas
				.getByRole( 'button', { name: /The Long Table/ } )
				.click();
			await expect( canvas.getByText( 'Scheduled' ) ).toBeVisible();
			await canvas
				.getByRole( 'radio', { name: /Bread and butter pudding/ } )
				.click();
			await canvas
				.getByRole( 'button', { name: 'Use this episode' } )
				.click();
			await expect(
				canvas.getByText( /Goes live on 14 October at/ )
			).toBeVisible();
			await expect(
				canvas.getByText( 'Visitors won’t see this block until then.' )
			).toBeVisible();
		} finally {
			await setConnection( requestUtils, false );
		}
	} );

	test( 'Not found: the in-block message', async ( { editor } ) => {
		await editor.insertBlock( { name: 'showfm/player' } );
		await editor.canvas
			.getByLabel( 'Show address or slug' )
			.fill( 'no-such-show' );
		await editor.canvas.getByRole( 'button', { name: 'Continue' } ).click();
		await expect(
			editor.canvas.getByText( 'We couldn’t find that show or episode.' )
		).toBeVisible();
	} );
} );

/**
 * Presses a button by keyboard: focus on it, then Enter.
 *
 * @param {import('@playwright/test').Page}    page   Page.
 * @param {import('@playwright/test').Locator} button The button.
 */
async function press( page, button ) {
	await button.focus();
	await page.keyboard.press( 'Enter' );
}

/**
 * Says where keyboard focus is, in words a failure can show: the element and its name, in
 * the editor's canvas or in the page around it.
 *
 * @param {Object}                          editor Editor utils.
 * @param {import('@playwright/test').Page} page   Page.
 * @return {Promise<string>} For example `canvas: input "Search episodes"`.
 */
async function focusIsOn( editor, page ) {
	const describe = ( body ) => {
		const element = body.ownerDocument.activeElement;
		if ( ! element || element === body ) {
			return 'nothing';
		}
		if ( element.tagName === 'IFRAME' ) {
			return 'IFRAME';
		}
		const name =
			element.getAttribute( 'aria-label' ) ||
			element.labels?.[ 0 ]?.textContent ||
			element.textContent;
		return `${ element.tagName.toLowerCase() } "${ name
			.trim()
			.replace( /\s+/g, ' ' )
			.slice( 0, 60 ) }"`;
	};
	const outside = await page.locator( 'body' ).evaluate( describe );
	if ( outside !== 'IFRAME' ) {
		return `page: ${ outside }`;
	}
	return `canvas: ${ await editor.canvas
		.locator( 'body' )
		.evaluate( describe ) }`;
}

/**
 * Waits for focus to be on the named element. A step that fails does not end the test, so
 * that one run says where focus is after every press.
 *
 * @param {Object}                          editor Editor utils.
 * @param {import('@playwright/test').Page} page   Page.
 * @param {string}                          where  What focusIsOn() should say.
 * @param {string}                          after  What was just pressed, for the failure.
 */
async function expectFocus( editor, page, where, after ) {
	await expect
		.configure( { soft: true } )
		.poll( () => focusIsOn( editor, page ), {
			message: `Where focus is after ${ after }`,
			timeout: 5000,
		} )
		.toBe( where );
}

const ADDRESS = 'canvas: input "Show address or slug"';
const SEARCH = 'canvas: input "Search episodes"';

/**
 * Opens the Block tab of the sidebar.
 *
 * @param {Object}                          editor Editor utils.
 * @param {import('@playwright/test').Page} page   Page.
 * @return {Promise<import('@playwright/test').Locator>} The sidebar.
 */
async function blockSidebar( editor, page ) {
	await editor.openDocumentSettingsSidebar();
	const sidebar = page.getByRole( 'region', { name: 'Editor settings' } );
	await sidebar.getByRole( 'tab', { name: 'Block' } ).click();
	return sidebar;
}

test.describe( 'show.fm blocks by keyboard: a button that swaps the block’s controls', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await requestUtils.activatePlugin( 'show-fm-podcast-player' );
		await requestUtils.activatePlugin( 'test-fixtures-for-show-fm' );
		await setConnection( requestUtils, false );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await setConnection( requestUtils, false );
		await requestUtils.deleteAllPosts();
		await requestUtils.deactivatePlugin( 'test-fixtures-for-show-fm' );
	} );

	test.beforeEach( async ( { admin, page } ) => {
		await routePublicApi( page );
		await admin.createNewPost();
	} );

	test( 'Player: focus goes to what takes the controls’ place', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		const block = 'canvas: div "Block: show.fm Player"';
		await editor.insertBlock( { name: 'showfm/player' } );

		// Continue: the address form goes and the episode picker comes.
		await canvas
			.getByLabel( 'Show address or slug' )
			.fill( 'the-long-table.show.fm' );
		await press( page, canvas.getByRole( 'button', { name: 'Continue' } ) );
		await expectFocus( editor, page, SEARCH, '"Continue"' );

		// Use this episode: the picker goes and the player comes.
		await canvas.getByRole( 'radio', { name: /Sourdough/ } ).check();
		await press(
			page,
			canvas.getByRole( 'button', { name: 'Use this episode' } )
		);
		await expect(
			canvas.locator( `showfm-player[episode="${ SOURDOUGH }"]` )
		).toHaveCount( 1 );
		await expectFocus( editor, page, block, '"Use this episode"' );

		// Change episode, in the block toolbar.
		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expectFocus(
			editor,
			page,
			SEARCH,
			'"Change episode" in the toolbar'
		);
		// What is typed next goes into the field, with no click.
		await page.keyboard.type( 'sour' );
		await expect
			.soft( canvas.getByLabel( 'Search episodes' ) )
			.toHaveValue( 'sour' );

		// Cancel: the picker goes and the player is back.
		await press( page, canvas.getByRole( 'button', { name: 'Cancel' } ) );
		await expectFocus( editor, page, block, '"Cancel"' );

		// Change episode, in the sidebar.
		const sidebar = await blockSidebar( editor, page );
		await press(
			page,
			sidebar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expectFocus(
			editor,
			page,
			SEARCH,
			'"Change episode" in the sidebar'
		);

		// Change, beside the show's name in the picker.
		await press(
			page,
			canvas.getByRole( 'button', { name: 'Change', exact: true } )
		);
		await expectFocus( editor, page, ADDRESS, '"Change" in the picker' );
	} );

	test( 'Episode list and Play button: the same', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		await editor.insertBlock( { name: 'showfm/episodes' } );
		await canvas
			.getByLabel( 'Show address or slug' )
			.fill( 'the-long-table.show.fm' );
		await canvas.getByLabel( 'Show address or slug' ).press( 'Enter' );
		await expect(
			canvas.locator( `showfm-episodes[podcast="${ PODCAST }"]` )
		).toHaveCount( 1 );
		await expectFocus(
			editor,
			page,
			'canvas: div "Block: show.fm Episode list"',
			'Continue'
		);

		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change show' } )
		);
		await expectFocus(
			editor,
			page,
			ADDRESS,
			'"Change show" in the toolbar'
		);
		await canvas
			.getByLabel( 'Show address or slug' )
			.fill( 'the-long-table.show.fm' );
		await canvas.getByLabel( 'Show address or slug' ).press( 'Enter' );
		await expect(
			canvas.locator( `showfm-episodes[podcast="${ PODCAST }"]` )
		).toHaveCount( 1 );

		const sidebar = await blockSidebar( editor, page );
		await press(
			page,
			sidebar.getByRole( 'button', { name: 'Change show' } )
		);
		await expectFocus(
			editor,
			page,
			ADDRESS,
			'"Change show" in the sidebar'
		);

		// A Play button, set to an episode.
		await editor.insertBlock( { name: 'showfm/play' } );
		await chooseByAddress( editor, 'Sourdough' );
		await expect(
			canvas.locator( `showfm-play[episode="${ SOURDOUGH }"]` )
		).toHaveCount( 1 );
		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expectFocus(
			editor,
			page,
			SEARCH,
			'"Change episode" in a Play button’s toolbar'
		);
	} );

	test( 'Transcript: choosing a player, changing it, and one episode instead', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		const block = 'canvas: div "Block: show.fm Transcript"';
		// A Player set to the latest episode: a transcript that follows it has no episode
		// of its own.
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, 'Latest episode' );
		await expect(
			canvas.locator( `showfm-player[podcast="${ PODCAST }"]` )
		).toHaveCount( 1 );
		await editor.insertBlock( { name: 'showfm/transcript' } );
		const players = canvas.locator(
			'[data-type="showfm/transcript"] .showfm-show'
		);
		await expect( players ).toHaveCount( 1 );
		const firstPlayer = `canvas: button "${ (
			await players.first().textContent()
		).trim() }"`;

		// A player's button: the list goes and the transcript comes.
		await press( page, players.first() );
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );
		await expectFocus( editor, page, block, 'a player’s button' );

		// Change player, in the toolbar: the list is back.
		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change player' } )
		);
		await expectFocus( editor, page, firstPlayer, '"Change player"' );

		// One episode's transcript instead: the address form comes.
		await press(
			page,
			canvas.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
		);
		await expectFocus(
			editor,
			page,
			ADDRESS,
			'"Show one episode’s transcript instead"'
		);
	} );

	test( 'Transcript: the sidebar’s "Player" select keeps focus through every change of its value', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const SELECT = 'page: select "Player"';
		// Two Players: one set to an episode, one to the latest episode.
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, SOURDOUGH_TITLE );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, 'Latest episode' );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 2 );
		await editor.insertBlock( { name: 'showfm/transcript' } );
		const players = canvas.locator(
			'[data-type="showfm/transcript"] .showfm-show'
		);
		await expect( players ).toHaveCount( 2 );
		await press( page, players.first() );
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );

		const sidebar = await blockSidebar( editor, page );
		const select = sidebar.getByRole( 'combobox', { name: 'Player' } );
		const [ , episodePlayer, latestPlayer ] = (
			await select.locator( 'option' ).allTextContents()
		).map( ( label ) => label.trim() );
		// One press of an arrow key in the select changes its value, and focus stays on it.
		const arrow = async ( key, label ) => {
			await page.keyboard.press( key );
			await expect
				.soft( select.locator( 'option:checked' ) )
				.toHaveText( label, { timeout: 5000 } );
			await expectFocus(
				editor,
				page,
				SELECT,
				`${ key } to "${ label }"`
			);
		};
		await select.focus();
		await expect( select.locator( 'option:checked' ) ).toHaveText(
			episodePlayer
		);
		await arrow( 'ArrowDown', latestPlayer );
		await arrow( 'ArrowUp', episodePlayer );
		await arrow( 'ArrowUp', 'This episode only' );
		await arrow( 'ArrowDown', episodePlayer );
	} );

	test( 'Transcript that follows a Player set to one episode: "Change player" brings the players back', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, SOURDOUGH_TITLE );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		await editor.insertBlock( { name: 'showfm/transcript' } );
		const players = canvas.locator(
			'[data-type="showfm/transcript"] .showfm-show'
		);
		await expect( players ).toHaveCount( 1 );
		const firstPlayer = `canvas: button "${ (
			await players.first().textContent()
		).trim() }"`;
		await press( page, players.first() );
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );

		// The list of players is back, with focus on the first, and the block says so.
		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change player' } )
		);
		await expect.soft( players ).toHaveCount( 1 );
		await expectFocus( editor, page, firstPlayer, '"Change player"' );
		await expect
			.soft( page.locator( '#a11y-speak-polite' ) )
			.toHaveText( 'Choose the player this transcript follows.' );
		await expect
			.soft( toolbar.getByRole( 'button', { name: 'Change episode' } ) )
			.toHaveCount( 0 );
	} );

	test( 'Transcript: the select keeps focus when no player is followed any more', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const SELECT = 'page: select "Player"';
		// A Player set to the latest episode: a transcript that follows it has no episode
		// of its own, so the select's first choice is "Whatever plays on the page".
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, 'Latest episode' );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		await editor.insertBlock( { name: 'showfm/transcript' } );
		const players = canvas.locator(
			'[data-type="showfm/transcript"] .showfm-show'
		);
		await expect( players ).toHaveCount( 1 );
		await press( page, players.first() );
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );

		const sidebar = await blockSidebar( editor, page );
		const select = sidebar.getByRole( 'combobox', { name: 'Player' } );
		const player = (
			await select.locator( 'option:checked' ).textContent()
		).trim();
		await select.focus();

		await page.keyboard.press( 'ArrowUp' );
		// The block asks for a player again, and the select is still there to give one.
		await expect.soft( players ).toHaveCount( 1 );
		await expectFocus(
			editor,
			page,
			SELECT,
			'ArrowUp to "Whatever plays on the page"'
		);
		await expect
			.soft( select.locator( 'option:checked' ) )
			.toHaveText( 'Whatever plays on the page', { timeout: 5000 } );

		await page.keyboard.press( 'ArrowDown' );
		await expect
			.soft( canvas.locator( 'showfm-transcript' ) )
			.toHaveCount( 1 );
		await expectFocus( editor, page, SELECT, `ArrowDown to "${ player }"` );
	} );

	for ( const [ kind, add ] of [
		[
			'an Episode list',
			async ( editor ) => {
				await editor.insertBlock( { name: 'showfm/episodes' } );
				await chooseByAddress( editor );
				await expect(
					editor.canvas.locator( 'showfm-episodes' )
				).toHaveCount( 1 );
			},
		],
		[
			'a Player set to the latest episode',
			async ( editor ) => {
				await editor.insertBlock( { name: 'showfm/player' } );
				await chooseByAddress( editor, 'Latest episode' );
				await expect(
					editor.canvas.locator( 'showfm-player' )
				).toHaveCount( 1 );
			},
		],
	] ) {
		test( `Transcript: an episode of its own chosen in this visit, then the select to ${ kind } and back`, async ( {
			editor,
			page,
		} ) => {
			const SELECT = 'page: select "Player"';
			await add( editor );
			await editor.insertBlock( { name: 'showfm/transcript' } );
			const transcript = editor.canvas.locator(
				'[data-type="showfm/transcript"]'
			);
			const players = transcript.locator( '.showfm-show' );
			await expect( players ).toHaveCount( 1 );

			// One episode's transcript, chosen by keyboard.
			await press(
				page,
				transcript.getByRole( 'button', {
					name: 'Show one episode’s transcript instead',
				} )
			);
			await expectFocus(
				editor,
				page,
				ADDRESS,
				'"Show one episode’s transcript instead"'
			);
			await page.keyboard.type( 'the-long-table.show.fm' );
			await press(
				page,
				transcript.getByRole( 'button', { name: 'Continue' } )
			);
			await transcript
				.getByRole( 'radio', { name: new RegExp( SOURDOUGH_TITLE ) } )
				.focus();
			await page.keyboard.press( 'Space' );
			await press(
				page,
				transcript.getByRole( 'button', { name: 'Use this episode' } )
			);
			await expect(
				editor.canvas.locator( 'showfm-transcript' )
			).toHaveCount( 1 );

			const sidebar = await blockSidebar( editor, page );
			const select = sidebar.getByRole( 'combobox', { name: 'Player' } );
			const followed = (
				await select.locator( 'option' ).allTextContents()
			)[ 1 ].trim();
			await select.focus();
			await expect( select.locator( 'option:checked' ) ).toHaveText(
				'This episode only'
			);
			const first = await select.elementHandle();

			// It follows the block, which has no single episode.
			await page.keyboard.press( 'ArrowDown' );
			await expect
				.soft( select.locator( 'option:checked' ) )
				.toHaveText( followed, { timeout: 5000 } );
			await expectFocus(
				editor,
				page,
				SELECT,
				`ArrowDown to "${ followed }"`
			);

			// Back to the first choice: the transcript follows nothing and has no episode.
			// The select is the same element, with focus, and both panels are there.
			await page.keyboard.press( 'ArrowUp' );
			await expect
				.soft( select.locator( 'option:checked' ) )
				.toHaveText( 'Whatever plays on the page', { timeout: 5000 } );
			await expectFocus(
				editor,
				page,
				SELECT,
				'ArrowUp to "Whatever plays on the page"'
			);
			expect
				.soft(
					await first.evaluate(
						( node ) =>
							node.isConnected &&
							node === node.ownerDocument.activeElement
					),
					'The select is the element it was, and has focus'
				)
				.toBe( true );
			await expect
				.soft( sidebar.getByRole( 'button', { name: 'Follows' } ) )
				.toBeVisible();
			await expect
				.soft( sidebar.getByRole( 'button', { name: 'Size' } ) )
				.toBeVisible();
			// The block asks which player to follow. It is not a block that was never set up.
			await expect.soft( players ).toHaveCount( 1 );
			await expect
				.soft( transcript.getByLabel( 'Show address or slug' ) )
				.toHaveCount( 0 );

			// And on again from there.
			await page.keyboard.press( 'ArrowDown' );
			await expect
				.soft( select.locator( 'option:checked' ) )
				.toHaveText( followed, { timeout: 5000 } );
			await expectFocus(
				editor,
				page,
				SELECT,
				`ArrowDown to "${ followed }" again`
			);
		} );
	}

	test( 'Transcript saved with an episode of its own: another show brings its episodes, and the select brings the player back', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		const SELECT = 'page: select "Player"';
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, 'Latest episode' );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		await editor.insertBlock( { name: 'showfm/transcript' } );
		const transcript = canvas.locator( '[data-type="showfm/transcript"]' );
		const players = transcript.locator( '.showfm-show' );
		await transcript
			.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
			.click();
		await chooseByAddress( editor, SOURDOUGH_TITLE );
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );

		// Saved, and opened again in a later visit: the block is as it was saved.
		await editor.saveDraft();
		await page.reload();
		await expect( canvas.locator( 'showfm-transcript' ) ).toHaveCount( 1 );
		await expect( canvas.locator( '.block-editor-warning' ) ).toHaveCount(
			0
		);
		await editor.selectBlocks( transcript );

		// By keyboard: "Change episode", "Change", and a show's address.
		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expectFocus( editor, page, SEARCH, '"Change episode"' );
		await press(
			page,
			transcript.getByRole( 'button', { name: 'Change', exact: true } )
		);
		await expectFocus( editor, page, ADDRESS, '"Change"' );
		await page.keyboard.type( 'the-long-table.show.fm' );
		await page.keyboard.press( 'Enter' );

		// The show's episodes come, and what is read out says so.
		await expectFocus( editor, page, SEARCH, 'the show’s address' );
		await expect
			.soft( page.locator( '#a11y-speak-polite' ) )
			.toHaveText(
				'Show set to The Long Table. Choose an episode next.'
			);
		await expect.soft( players ).toHaveCount( 0 );

		// The way back to the player is the select in the sidebar, which is there while
		// the episodes are listed.
		const sidebar = await blockSidebar( editor, page );
		const select = sidebar.getByRole( 'combobox', { name: 'Player' } );
		await select.focus();
		await page.keyboard.press( 'ArrowDown' );
		await expect
			.soft( canvas.locator( 'showfm-transcript' ) )
			.toHaveCount( 1 );
		await expect
			.soft( transcript.getByLabel( 'Search episodes' ) )
			.toHaveCount( 0 );
		await expectFocus( editor, page, SELECT, 'ArrowDown to the player' );
		await page.keyboard.press( 'ArrowUp' );
		await expect.soft( players ).toHaveCount( 1 );
		await expectFocus(
			editor,
			page,
			SELECT,
			'ArrowUp to "Whatever plays on the page"'
		);
	} );

	/**
	 * Holds the editor's requests about a show open until the function it returns is
	 * called, and counts them.
	 *
	 * @param {import('@playwright/test').Page} page Page.
	 * @return {Promise<{asked: () => number, letGo: () => void}>} The count, and what ends the wait.
	 */
	async function holdShowRequests( page ) {
		const held = [];
		let asked = 0;
		await page.route(
			( url ) =>
				/\/showfm\/v1\/editor\/show([?&]|$)/.test(
					decodeURIComponent( url.href )
				),
			async ( route ) => {
				asked++;
				await new Promise( ( resolve ) => held.push( resolve ) );
				await route.continue();
			}
		);
		return {
			asked: () => asked,
			letGo: () => held.splice( 0 ).forEach( ( resolve ) => resolve() ),
		};
	}

	test( 'An address that show.fm refuses leaves focus where the user moved it meanwhile', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		await editor.insertBlock( { name: 'showfm/player' } );
		const sidebar = await blockSidebar( editor, page );
		const field = canvas.getByLabel( 'Show address or slug' );
		const show = await holdShowRequests( page );

		await field.focus();
		await page.keyboard.type( 'no-such-show' );
		await page.keyboard.press( 'Enter' );
		await expect.poll( show.asked ).toBe( 1 );
		// The user moves on to the sidebar while show.fm is asked.
		await sidebar.getByRole( 'tab', { name: 'Block' } ).focus();
		const moved = await focusIsOn( editor, page );
		expect( moved ).toMatch( /^page: (?!nothing)/ );

		show.letGo();
		// The field is marked and says why, and focus is still in the sidebar.
		await expect(
			canvas.getByText( 'We couldn’t find that show or episode.' )
		).toBeVisible();
		await expect( field ).toHaveAttribute( 'aria-invalid', 'true' );
		await expectFocus( editor, page, moved, 'show.fm’s refusal' );

		// With focus left in the form, the field takes it, as before.
		await field.focus();
		await page.keyboard.type( '-either' );
		await page.keyboard.press( 'Enter' );
		await expect.poll( show.asked ).toBe( 2 );
		show.letGo();
		await expect(
			canvas.getByText( 'We couldn’t find that show or episode.' )
		).toBeVisible();
		await expectFocus( editor, page, ADDRESS, 'a second refusal' );
	} );

	test( 'A block that loads after a press leaves focus where the user moved it meanwhile', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		await editor.insertBlock( { name: 'showfm/player' } );
		await chooseByAddress( editor, SOURDOUGH_TITLE );
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		// Opened again in a later visit, so the editor has yet to ask about the show.
		await editor.saveDraft();
		await page.reload();
		await expect( canvas.locator( 'showfm-player' ) ).toHaveCount( 1 );
		await editor.selectBlocks(
			canvas.locator( '[data-type="showfm/player"]' )
		);
		const sidebar = await blockSidebar( editor, page );
		const show = await holdShowRequests( page );

		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expect.poll( show.asked ).toBeGreaterThan( 0 );
		await expect( canvas.getByText( 'Loading show…' ) ).toBeVisible();
		// The user moves on to the sidebar while the block loads.
		await sidebar.getByRole( 'tab', { name: 'Block' } ).focus();
		const moved = await focusIsOn( editor, page );
		expect( moved ).toMatch( /^page: (?!nothing)/ );

		show.letGo();
		await expect( canvas.getByLabel( 'Search episodes' ) ).toBeVisible();
		await expectFocus( editor, page, moved, 'the block has loaded' );
	} );

	/**
	 * What the page's paragraphs hold, as the editor has them.
	 *
	 * @param {import('@playwright/test').Page} page Page.
	 * @return {Promise<string>} Their text, one after the other.
	 */
	const paragraphs = ( page ) =>
		page.evaluate( () =>
			window.wp.data
				.select( 'core/block-editor' )
				.getBlocks()
				.filter( ( block ) => block.name === 'core/paragraph' )
				.map( ( block ) => String( block.attributes.content ) )
				.join( ' | ' )
		);

	// Where a user goes on to write while a block waits for show.fm, and how they get there.
	const ELSEWHERE = [
		'a press in a paragraph',
		'the keyboard, into a paragraph',
		'a press in the post title',
	];

	/**
	 * Goes on to write elsewhere, types "abc" there, and returns what reads the text back.
	 *
	 * @param {string}                          how    One of ELSEWHERE.
	 * @param {Object}                          editor Editor utils.
	 * @param {import('@playwright/test').Page} page   Page.
	 * @return {Promise<() => Promise<string>>} Reads what was written there.
	 */
	async function writeElsewhere( how, editor, page ) {
		const canvas = editor.canvas;
		const title = canvas.getByRole( 'textbox', { name: 'Add title' } );
		let written = () => paragraphs( page );
		if ( how === 'a press in a paragraph' ) {
			await canvas.locator( '[data-type="core/paragraph"]' ).click();
		} else if ( how === 'the keyboard, into a paragraph' ) {
			// From the block, which has focus: up to the paragraph, and a new line in it.
			await page.keyboard.press( 'ArrowUp' );
			await page.keyboard.press( 'Enter' );
		} else {
			await title.click();
			written = () => title.textContent();
		}
		await page.keyboard.type( 'abc' );
		await expect
			.poll( written, { message: `What was written by ${ how }` } )
			.toContain( 'abc' );
		return written;
	}

	for ( const how of ELSEWHERE ) {
		test( `An address that show.fm refuses takes no focus from a user who writes elsewhere meanwhile: ${ how }`, async ( {
			editor,
			page,
		} ) => {
			const canvas = editor.canvas;
			await editor.insertBlock( {
				name: 'core/paragraph',
				attributes: { content: 'A paragraph.' },
			} );
			await editor.insertBlock( { name: 'showfm/player' } );
			const block = canvas.locator( '[data-type="showfm/player"]' );
			const field = canvas.getByLabel( 'Show address or slug' );
			const show = await holdShowRequests( page );

			await field.focus();
			await page.keyboard.type( 'no-such-show' );
			await page.keyboard.press( 'Enter' );
			await expect.poll( show.asked ).toBe( 1 );
			if ( how === 'the keyboard, into a paragraph' ) {
				// Out of the field to the block itself, from where the arrow keys go on.
				await block.focus();
			}
			const written = await writeElsewhere( how, editor, page );

			show.letGo();
			// The field is marked, and the sentence that says why is an alert tied to it.
			const sentence = canvas.getByRole( 'alert' ).filter( {
				hasText: 'We couldn’t find that show or episode.',
			} );
			await expect( sentence ).toBeVisible();
			await expect( field ).toHaveAttribute( 'aria-invalid', 'true' );
			await expect( field ).toHaveAttribute(
				'aria-describedby',
				await sentence.getAttribute( 'id' )
			);

			// What the user types next goes where they were writing, not into the field.
			await page.keyboard.type( 'def' );
			await expect
				.soft( field, 'The address field after the refusal' )
				.toHaveValue( 'no-such-show' );
			await expect
				.poll( written, {
					message: `What was written by ${ how }, after the refusal`,
					timeout: 5000,
				} )
				.toContain( 'abcdef' );
		} );

		test( `A block that loads after a press takes no focus from a user who writes elsewhere meanwhile: ${ how }`, async ( {
			editor,
			page,
		} ) => {
			const canvas = editor.canvas;
			const toolbar = page.getByRole( 'toolbar', {
				name: 'Block tools',
			} );
			await editor.insertBlock( {
				name: 'core/paragraph',
				attributes: { content: 'A paragraph.' },
			} );
			// A Player as a post saved in an earlier visit has it: the editor has yet to
			// ask about its show.
			await editor.insertBlock( {
				name: 'showfm/player',
				attributes: {
					episode: SOURDOUGH,
					podcast: PODCAST,
					snapshot: { title: SOURDOUGH_TITLE },
				},
			} );
			const block = canvas.locator( '[data-type="showfm/player"]' );
			await expect( block.locator( 'showfm-player' ) ).toHaveCount( 1 );
			const show = await holdShowRequests( page );

			await editor.showBlockToolbar();
			await press(
				page,
				toolbar.getByRole( 'button', { name: 'Change episode' } )
			);
			await expect.poll( show.asked ).toBeGreaterThan( 0 );
			await expect( block.getByText( 'Loading show…' ) ).toBeVisible();
			await expectFocus(
				editor,
				page,
				'canvas: div "Block: show.fm Player"',
				'"Change episode", while the show loads'
			);
			const written = await writeElsewhere( how, editor, page );

			show.letGo();
			const search = block.getByLabel( 'Search episodes' );
			await expect( search ).toBeVisible();

			// What the user types next goes where they were writing, not into the search.
			await page.keyboard.type( 'def' );
			await expect
				.soft( search, 'The episode search after the block has loaded' )
				.toHaveValue( '' );
			await expect
				.poll( written, {
					message: `What was written by ${ how }, after the block has loaded`,
					timeout: 5000,
				} )
				.toContain( 'abcdef' );
		} );
	}

	test( 'An address that show.fm refuses after "Continue" was pressed by Space: the field takes focus', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		await editor.insertBlock( {
			name: 'core/paragraph',
			attributes: { content: 'A paragraph.' },
		} );
		await editor.insertBlock( { name: 'showfm/player' } );
		const field = canvas.getByLabel( 'Show address or slug' );
		const show = await holdShowRequests( page );

		await field.focus();
		await page.keyboard.type( 'no-such-show' );
		await canvas.getByRole( 'button', { name: 'Continue' } ).focus();
		await page.keyboard.press( 'Space' );
		await expect.poll( show.asked ).toBe( 1 );

		show.letGo();
		await expect(
			canvas.getByText( 'We couldn’t find that show or episode.' )
		).toBeVisible();
		await expectFocus( editor, page, ADDRESS, 'show.fm’s refusal' );
	} );

	test( 'A block that loads after a press gives focus to its search when the user stayed on it', async ( {
		editor,
		page,
	} ) => {
		const canvas = editor.canvas;
		const toolbar = page.getByRole( 'toolbar', { name: 'Block tools' } );
		await editor.insertBlock( {
			name: 'core/paragraph',
			attributes: { content: 'A paragraph.' },
		} );
		await editor.insertBlock( {
			name: 'showfm/player',
			attributes: {
				episode: SOURDOUGH,
				podcast: PODCAST,
				snapshot: { title: SOURDOUGH_TITLE },
			},
		} );
		const block = canvas.locator( '[data-type="showfm/player"]' );
		await expect( block.locator( 'showfm-player' ) ).toHaveCount( 1 );
		const show = await holdShowRequests( page );

		await editor.showBlockToolbar();
		await press(
			page,
			toolbar.getByRole( 'button', { name: 'Change episode' } )
		);
		await expect.poll( show.asked ).toBeGreaterThan( 0 );
		await expect( block.getByText( 'Loading show…' ) ).toBeVisible();

		show.letGo();
		await expect( block.getByLabel( 'Search episodes' ) ).toBeVisible();
		await expectFocus( editor, page, SEARCH, 'the block has loaded' );
	} );

	/**
	 * Holds the editor's requests about one episode open until `letGo` is called, which
	 * also waits for the held answers to reach the page.
	 *
	 * @param {import('@playwright/test').Page} page Page.
	 * @return {Promise<{asked: () => number, letGo: () => Promise<void>}>} The count, and what ends the wait.
	 */
	async function holdEpisodeRequests( page ) {
		const held = [];
		let asked = 0;
		let answered = 0;
		await page.route(
			( url ) =>
				/\/showfm\/v1\/editor\/episode([?&]|$)/.test(
					decodeURIComponent( url.href )
				),
			async ( route ) => {
				asked++;
				await new Promise( ( resolve ) => held.push( resolve ) );
				const response = await route.fetch();
				await route.fulfill( { response } );
				answered++;
			}
		);
		return {
			asked: () => asked,
			letGo: async () => {
				const waiting = held.splice( 0 );
				const due = answered + waiting.length;
				waiting.forEach( ( resolve ) => resolve() );
				await expect.poll( () => answered ).toBe( due );
				// Time for the page to act on the answers.
				await page.waitForTimeout( 500 );
			},
		};
	}

	const OTHER_SHOW = '44444444-4444-4444-8444-444444444444';

	/**
	 * Answers the editor's requests about a second show, "second-show", from the first
	 * show's answers with the show's id, name and address changed.
	 *
	 * @param {import('@playwright/test').Page} page Page.
	 */
	async function standInSecondShow( page ) {
		await page.route(
			( url ) => {
				const asked = decodeURIComponent( url.href );
				return (
					/\/showfm\/v1\/editor\//.test( asked ) &&
					( asked.includes( 'second-show' ) ||
						asked.includes( OTHER_SHOW ) )
				);
			},
			async ( route ) => {
				const response = await route.fetch( {
					url: route
						.request()
						.url()
						.replaceAll( 'second-show', 'the-long-table' )
						.replaceAll( OTHER_SHOW, PODCAST ),
				} );
				await route.fulfill( {
					status: response.status(),
					contentType: 'application/json',
					body: ( await response.text() )
						.replaceAll( PODCAST, OTHER_SHOW )
						.replaceAll( 'The Long Table', 'Second Helpings' )
						.replaceAll( 'the-long-table', 'second-show' ),
				} );
			}
		);
	}

	/**
	 * The attributes of the page's last block of a kind, as the editor has them.
	 *
	 * @param {import('@playwright/test').Page} page Page.
	 * @param {string}                          name The block's name.
	 * @return {Promise<Object>} Its attributes.
	 */
	const attributesOf = ( page, name ) =>
		page.evaluate(
			( kind ) =>
				JSON.parse(
					JSON.stringify(
						window.wp.data
							.select( 'core/block-editor' )
							.getBlocks()
							.filter( ( block ) => block.name === kind )
							.pop().attributes
					)
				),
			name
		);

	/**
	 * Chooses a show by its address and its first listed episode, by keyboard.
	 *
	 * @param {import('@playwright/test').Page}    page  Page.
	 * @param {import('@playwright/test').Locator} block The block.
	 */
	async function chooseEpisodeByKeyboard( page, block ) {
		await block.getByLabel( 'Show address or slug' ).focus();
		await page.keyboard.type( 'the-long-table.show.fm' );
		await page.keyboard.press( 'Enter' );
		await block
			.getByRole( 'radio', { name: new RegExp( SOURDOUGH_TITLE ) } )
			.focus();
		await page.keyboard.press( 'Space' );
		await press(
			page,
			block.getByRole( 'button', { name: 'Use this episode' } )
		);
	}

	for ( const [ kind, name ] of [
		[ 'Player', 'showfm/player' ],
		[ 'Transcript', 'showfm/transcript' ],
	] ) {
		test( `${ kind }: an episode is chosen and the choice undone before show.fm answers about it: nothing is written, and the episode list stays`, async ( {
			editor,
			page,
			pageUtils,
		} ) => {
			await editor.insertBlock( { name } );
			const block = editor.canvas.locator( `[data-type="${ name }"]` );
			const episodes = await holdEpisodeRequests( page );
			await chooseEpisodeByKeyboard( page, block );
			await expect.poll( episodes.asked ).toBeGreaterThan( 0 );
			expect( ( await attributesOf( page, name ) ).episode ).toBe(
				SOURDOUGH
			);

			await pageUtils.pressKeys( 'primary+z' );
			await expectFocus( editor, page, SEARCH, 'the undo' );
			const before = await attributesOf( page, name );
			expect( before.episode ).toBeUndefined();
			expect( before.snapshot ).toEqual( {} );

			await episodes.letGo();
			expect
				.soft(
					await attributesOf( page, name ),
					'The block after show.fm’s answer'
				)
				.toEqual( before );
			await expect
				.soft( block.getByLabel( 'Search episodes' ) )
				.toBeVisible();
			await expectFocus( editor, page, SEARCH, 'show.fm’s answer' );
		} );

		test( `${ kind }: an episode is chosen, then another show before show.fm answers about the episode: nothing of it is written under that show`, async ( {
			editor,
			page,
		} ) => {
			const toolbar = page.getByRole( 'toolbar', {
				name: 'Block tools',
			} );
			await standInSecondShow( page );
			await editor.insertBlock( { name } );
			const block = editor.canvas.locator( `[data-type="${ name }"]` );
			const episodes = await holdEpisodeRequests( page );
			await chooseEpisodeByKeyboard( page, block );
			await expect.poll( episodes.asked ).toBeGreaterThan( 0 );

			// By keyboard: "Change episode", "Change", and the other show's address.
			await editor.showBlockToolbar();
			await press(
				page,
				toolbar.getByRole( 'button', { name: 'Change episode' } )
			);
			await expectFocus( editor, page, SEARCH, '"Change episode"' );
			await press(
				page,
				block.getByRole( 'button', { name: 'Change', exact: true } )
			);
			await expectFocus( editor, page, ADDRESS, '"Change"' );
			await page.keyboard.type( 'second-show' );
			await page.keyboard.press( 'Enter' );
			await expect( block.getByText( 'Second Helpings' ) ).toBeVisible();
			await expectFocus(
				editor,
				page,
				SEARCH,
				'the other show’s address'
			);
			const before = await attributesOf( page, name );
			expect( before.podcast ).toBe( OTHER_SHOW );
			expect( before.episode ).toBeUndefined();
			expect( before.snapshot ).toEqual( {} );

			await episodes.letGo();
			expect
				.soft(
					await attributesOf( page, name ),
					'The block after show.fm’s answer about the first show’s episode'
				)
				.toEqual( before );
			await expect
				.soft( block.getByLabel( 'Search episodes' ) )
				.toBeVisible();
			await expectFocus( editor, page, SEARCH, 'show.fm’s answer' );
		} );
	}

	test( 'Transcript: an episode of its own that an undo brings back from following a player gets its listen and audio addresses', async ( {
		editor,
		page,
		pageUtils,
	} ) => {
		const name = 'showfm/transcript';
		await editor.insertBlock( {
			name: 'showfm/player',
			attributes: {
				id: 'showfm-player-latest',
				podcast: PODCAST,
				snapshot: {
					title: 'The Long Table',
					listenUrl: 'https://the-long-table.show.fm',
				},
			},
		} );
		await editor.insertBlock( { name } );
		const transcript = editor.canvas.locator( `[data-type="${ name }"]` );
		const episodes = await holdEpisodeRequests( page );
		await press(
			page,
			transcript.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
		);
		await chooseEpisodeByKeyboard( page, transcript );
		await expect.poll( episodes.asked ).toBeGreaterThan( 0 );
		const own = await attributesOf( page, name );
		expect( own.snapshot ).toEqual( { title: SOURDOUGH_TITLE } );

		// The select goes to the player before show.fm has answered about the episode.
		const sidebar = await blockSidebar( editor, page );
		await sidebar.getByRole( 'combobox', { name: 'Player' } ).focus();
		await page.keyboard.press( 'ArrowDown' );
		await expect
			.poll( async () => ( await attributesOf( page, name ) ).for )
			.toBe( 'showfm-player-latest' );
		const following = await attributesOf( page, name );
		await episodes.letGo();
		expect(
			await attributesOf( page, name ),
			'The following transcript after show.fm’s answer about the own episode'
		).toEqual( following );

		// The own episode comes back, and has what show.fm said about it.
		await pageUtils.pressKeys( 'primary+z' );
		await expect
			.poll( () => attributesOf( page, name ), { timeout: 5000 } )
			.toEqual( {
				...own,
				snapshot: {
					title: SOURDOUGH_TITLE,
					listenUrl: 'https://the-long-table.show.fm/e/sourdough',
					audioUrl: 'https://m.cdn.media/e2e/sourdough.mp3',
				},
			} );
		// The block's own question about its episode is let through.
		await episodes.letGo();
	} );

	test( 'Connected: the list of shows and the address form', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		await setConnection( requestUtils, true );
		await admin.createNewPost();
		const canvas = editor.canvas;
		await editor.insertBlock( { name: 'showfm/player' } );
		const shows = canvas.locator(
			'[data-type="showfm/player"] .showfm-show'
		);
		await expect( shows.first() ).toBeVisible();
		const firstShow = `canvas: button "${ (
			await shows.first().textContent()
		)
			.trim()
			.replace( /\s+/g, ' ' )
			.slice( 0, 60 ) }"`;

		await press(
			page,
			canvas.getByRole( 'button', {
				name: 'Use the address of another public show',
			} )
		);
		await expectFocus(
			editor,
			page,
			ADDRESS,
			'"Use the address of another public show"'
		);

		await press(
			page,
			canvas.getByRole( 'button', { name: 'Choose from your shows' } )
		);
		await expectFocus(
			editor,
			page,
			firstShow,
			'"Choose from your shows"'
		);

		// A show's button: the list goes and the episode picker comes.
		await press( page, shows.first() );
		await expectFocus( editor, page, SEARCH, 'a show’s button' );
		await setConnection( requestUtils, false );
	} );

	test( 'Not found: "Check the address" brings the address form', async ( {
		editor,
		page,
	} ) => {
		await editor.insertBlock( {
			name: 'showfm/episodes',
			attributes: { podcast: '00000000-0000-4000-8000-000000000000' },
		} );
		const check = editor.canvas.getByRole( 'button', {
			name: 'Check the address',
		} );
		await expect( check ).toBeVisible();
		await press( page, check );
		await expectFocus( editor, page, ADDRESS, '"Check the address"' );

		// An address that is refused: "Continue" is off while show.fm is asked, so focus goes
		// to the field, which is marked as wrong and tied to the sentence that says why.
		const field = editor.canvas.getByLabel( 'Show address or slug' );
		await field.fill( 'nobody-here' );
		await press(
			page,
			editor.canvas.getByRole( 'button', { name: 'Continue' } )
		);
		await expect( field ).toHaveAttribute( 'aria-invalid', 'true' );
		await expectFocus( editor, page, ADDRESS, 'a refused address' );
		await expect( field ).toHaveAccessibleDescription(
			'We couldn’t find that show or episode.'
		);
	} );
} );

test.describe( 'show.fm post panel', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await requestUtils.activatePlugin( 'show-fm-podcast-player' );
		await requestUtils.activatePlugin( 'test-fixtures-for-show-fm' );
		await setConnection( requestUtils, true );
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await setConnection( requestUtils, false );
		await requestUtils.deleteAllPosts();
		// Leave no fixture answers behind for other specs.
		await requestUtils.deactivatePlugin( 'test-fixtures-for-show-fm' );
	} );

	/**
	 * Creates a post the way the sync leaves it.
	 *
	 * @param {Object} requestUtils Request utils.
	 * @param {Object} data         State and edited flag.
	 * @return {Promise<number>} Post ID.
	 */
	async function syncedPost( requestUtils, data ) {
		const { id } = await requestUtils.rest( {
			method: 'POST',
			path: '/showfm-e2e/v1/synced-post',
			data,
		} );
		return id;
	}

	/**
	 * Opens the post sidebar and the "show.fm" panel, which starts closed like other
	 * plugin panels.
	 *
	 * @param {Object}                          editor Editor utils.
	 * @param {import('@playwright/test').Page} page   Page.
	 * @return {Promise<import('@playwright/test').Locator>} The panel.
	 */
	async function openPanel( editor, page ) {
		await editor.openDocumentSettingsSidebar();
		const toggle = page.getByRole( 'button', {
			name: 'show.fm',
			exact: true,
		} );
		if ( ( await toggle.getAttribute( 'aria-expanded' ) ) !== 'true' ) {
			await toggle.click();
		}
		return page.locator( '.showfm-post-panel' );
	}

	test( 'in sync, with the episode and Open in show.fm', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		const id = await syncedPost( requestUtils, { state: 'synced' } );
		await admin.editPost( id );
		const panel = await openPanel( editor, page );
		await expect( panel.getByText( 'In sync with show.fm' ) ).toBeVisible();
		await expect(
			panel.getByText( /Updated from show.fm today at/ )
		).toBeVisible();
		await expect(
			panel.getByRole( 'combobox', { name: 'Episode for this post' } )
		).toHaveValue( SOURDOUGH_TITLE );
		await expect(
			panel.getByRole( 'link', { name: /Open in show.fm/ } )
		).toHaveAttribute(
			'href',
			'https://my.show.fm/p/the-long-table/e/sourdough'
		);
	} );

	test( 'edited here, then choosing another episode', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		const id = await syncedPost( requestUtils, {
			state: 'synced',
			edited: true,
		} );
		await admin.editPost( id );
		const panel = await openPanel( editor, page );
		await expect(
			panel.getByText(
				'Edited here, so show.fm now only updates the date and status.'
			)
		).toBeVisible();
		const field = panel.getByRole( 'combobox', {
			name: 'Episode for this post',
		} );
		await field.fill( 'pudding' );
		await page
			.getByRole( 'option', { name: /Bread and butter pudding/ } )
			.click();
		await page
			.getByRole( 'region', { name: 'Editor top bar' } )
			.getByRole( 'button', { name: 'Save', exact: true } )
			.click();
		await expect
			.poll( async () => {
				const post = await requestUtils.rest( {
					path: `/wp/v2/posts/${ id }`,
					params: { context: 'edit' },
				} );
				return post.meta._showfm_episode_id;
			} )
			.toBe( PUDDING );
	} );

	test( 'deleted on show.fm', async ( {
		admin,
		editor,
		page,
		requestUtils,
	} ) => {
		const id = await syncedPost( requestUtils, { state: 'deleted' } );
		await admin.editPost( id );
		const panel = await openPanel( editor, page );
		await expect(
			panel.getByText( 'The episode was deleted on show.fm.' )
		).toBeVisible();
		await expect(
			panel.getByRole( 'link', { name: /Open in show.fm/ } )
		).toHaveCount( 0 );
	} );
} );
