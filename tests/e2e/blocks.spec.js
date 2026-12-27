/** Server output remains useful with JavaScript disabled. */
const { randomUUID } = require( 'crypto' );
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const episode = '11111111-2222-4333-8444-555555555555';
const podcast = '22222222-2222-4333-8444-555555555555';

test( 'each server block exposes its element and fallback without JavaScript', async ( {
	browser,
	requestUtils,
} ) => {
	await requestUtils.rest( {
		method: 'PUT',
		path: '/wp/v2/plugins/showfm/showfm',
		data: { status: 'active' },
	} );
	const types = [ 'player', 'episodes', 'play', 'transcript' ];
	const content = types
		.map(
			( type ) =>
				`<!-- wp:showfm/${ type } ${ JSON.stringify( { episode, podcast, snapshot: { title: `Fallback ${ type }`, listenUrl: 'https://test.show.fm/e/one', audioUrl: 'https://m.cdn.media/one.mp3' } } ) } /-->`
		)
		.join( '\n' );
	const post = await requestUtils.rest( {
		method: 'POST',
		path: '/wp/v2/pages',
		data: {
			title: 'Server block fallback test',
			status: 'publish',
			content,
		},
	} );
	const context = await browser.newContext( { javaScriptEnabled: false } );
	try {
		const page = await context.newPage();
		await page.goto( post.link );
		for ( const type of types ) {
			const element = page.locator( `showfm-${ type }` );
			await expect( element ).toBeVisible();
			await expect( element.locator( 'a' ) ).toHaveText(
				`Fallback ${ type }`
			);
			await expect( element.locator( 'a' ) ).toHaveAttribute(
				'href',
				'https://test.show.fm/e/one'
			);
			await expect( element ).toHaveAttribute( 'credit', 'off' );
		}
		for ( const type of [ 'player', 'play' ] ) {
			await expect(
				page.locator( `showfm-${ type } audio` )
			).toHaveAttribute( 'preload', 'none' );
		}
		await expect(
			page.locator( 'script[src*="assets/showfm-embed/v1.js"]' )
		).toHaveCount( 1 );
	} finally {
		await context.close();
		await requestUtils.rest( {
			method: 'DELETE',
			path: `/wp/v2/pages/${ post.id }`,
			params: { force: true },
		} );
	}
} );

/**
 * The Play button's own code is a separate file. While that file is loading, and when it
 * can't be loaded, the element is already defined and still shows the server's fallback. In
 * a narrow window the audio player must not be wider than the page. Each audio player is
 * named after its episode.
 */
test( 'a fallback that is still shown fits a window 320 wide, and its audio player has the episode’s name', async ( {
	browser,
	requestUtils,
} ) => {
	await requestUtils.rest( {
		method: 'PUT',
		path: '/wp/v2/plugins/showfm/showfm',
		data: { status: 'active' },
	} );
	const types = [ 'player', 'play' ];
	// An episode of this run alone: the site has no answer about it yet, so the server
	// prints the copy saved with the block.
	const own = { episode: randomUUID(), podcast: randomUUID() };
	const post = await requestUtils.rest( {
		method: 'POST',
		path: '/wp/v2/pages',
		data: {
			title: 'Fallback at 320',
			status: 'publish',
			content: types
				.map(
					( type ) =>
						`<!-- wp:showfm/${ type } ${ JSON.stringify( {
							...own,
							snapshot: {
								title: `Fallback "${ type }"`,
								listenUrl: 'https://test.show.fm/e/one',
								audioUrl: 'https://m.cdn.media/one.mp3',
							},
						} ) } /-->`
				)
				.join( '\n' ),
		},
	} );
	const context = await browser.newContext( {
		viewport: { width: 320, height: 640 },
	} );
	try {
		const page = await context.newPage();
		// Nothing leaves the machine: every other host is answered here.
		await context.route(
			( url ) => ! [ 'localhost', '127.0.0.1' ].includes( url.hostname ),
			( route ) =>
				route.fulfill( {
					status: 404,
					headers: { 'access-control-allow-origin': '*' },
					body: '',
				} )
		);
		// The Play button's own code does not arrive.
		await context.route(
			/\/assets\/showfm-embed\/chunks\/play-/,
			( route ) => route.abort()
		);
		const html = await ( await page.goto( post.link ) ).text();

		// The server names each audio player.
		for ( const type of types ) {
			expect( html ).toContain(
				`<audio controls preload="none" src="https://m.cdn.media/one.mp3" aria-label="Fallback &quot;${ type }&quot;"></audio>`
			);
		}

		// The Play button's element is defined and still shows the fallback.
		await page.waitForFunction( () =>
			window.customElements.get( 'showfm-play' )
		);
		const audio = page.locator( 'showfm-play audio' );
		await expect( audio ).toBeVisible();
		await expect( audio ).toHaveAttribute(
			'aria-label',
			'Fallback "play"'
		);
		const sizes = await audio.evaluate( ( element ) => ( {
			right: Math.ceil( element.getBoundingClientRect().right ),
			page: element.ownerDocument.documentElement.scrollWidth,
			window: element.ownerDocument.documentElement.clientWidth,
		} ) );
		expect( sizes.window ).toBe( 320 );
		expect( sizes.right ).toBeLessThanOrEqual( 320 );
		expect( sizes.page ).toBeLessThanOrEqual( 320 );
	} finally {
		await context.close();
		await requestUtils.rest( {
			method: 'DELETE',
			path: `/wp/v2/pages/${ post.id }`,
			params: { force: true },
		} );
	}
} );

/** Caption fragments remain Custom HTML blocks around an editable Player. */
test( 'migrated caption markup survives an editor save without Classic blocks', async ( {
	admin,
	page,
	requestUtils,
} ) => {
	await requestUtils.rest( {
		method: 'PUT',
		path: '/wp/v2/plugins/showfm/showfm',
		data: { status: 'active' },
	} );
	const prefix =
		'<figure class="wp-block-embed"><div class="wp-block-embed__wrapper">';
	const suffix =
		'</div><figcaption class="wp-element-caption">Été &amp; <a href="https://example.test"><abbr>more</abbr></a></figcaption></figure>';
	const content = `<!-- wp:html -->${ prefix }<!-- /wp:html --><!-- wp:showfm/player ${ JSON.stringify( { episode, podcast } ) } /--><!-- wp:html -->${ suffix }<!-- /wp:html -->`;
	const post = await requestUtils.rest( {
		method: 'POST',
		path: '/wp/v2/posts',
		data: { title: 'Migrated caption test', status: 'draft', content },
	} );
	try {
		await admin.editPost( post.id );
		await expect
			.poll( () =>
				page.evaluate(
					() =>
						window.wp.data.select( 'core/block-editor' ).getBlocks()
							.length
				)
			)
			.toBe( 3 );
		const blocks = await page.evaluate( () =>
			window.wp.data
				.select( 'core/block-editor' )
				.getBlocks()
				.map( ( block ) => ( {
					name: block.name,
					isValid: block.isValid,
					content: window.wp.blocks.getBlockContent( block ),
				} ) )
		);
		expect( blocks.map( ( block ) => block.name ) ).toEqual( [
			'core/html',
			'showfm/player',
			'core/html',
		] );
		expect( blocks.every( ( block ) => block.isValid ) ).toBe( true );
		expect( blocks[ 0 ].content ).toBe( prefix );
		expect( blocks[ 2 ].content ).toBe( suffix );
		await page.evaluate( async () => {
			window.wp.data
				.dispatch( 'core/editor' )
				.editPost( { title: 'Saved migrated caption' } );
			await window.wp.data.dispatch( 'core/editor' ).savePost();
		} );
		const saved = await requestUtils.rest( {
			path: `/wp/v2/posts/${ post.id }`,
			params: { context: 'edit' },
		} );
		expect( saved.title.raw ).toBe( 'Saved migrated caption' );
		const roundTrip = await page.evaluate(
			( raw ) =>
				window.wp.blocks.parse( raw ).map( ( block ) => ( {
					name: block.name,
					content: window.wp.blocks.getBlockContent( block ).trim(),
				} ) ),
			saved.content.raw
		);
		expect( roundTrip.map( ( block ) => block.name ) ).toEqual( [
			'core/html',
			'showfm/player',
			'core/html',
		] );
		expect( roundTrip[ 0 ].content ).toBe( prefix );
		expect( roundTrip[ 2 ].content ).toBe( suffix );
		expect( saved.content.raw ).toContain( '<!-- wp:showfm/player' );
	} finally {
		await requestUtils.rest( {
			method: 'DELETE',
			path: `/wp/v2/posts/${ post.id }`,
			params: { force: true },
		} );
	}
} );
