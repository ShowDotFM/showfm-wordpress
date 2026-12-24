/**
 * What the bundled player does with three optional parts of an episode's details: a report
 * link, a video and the credited speakers' photos. Every answer here is a fixture: the
 * browser's requests to show.fm's hosts are answered by the test, never by show.fm.
 *
 * - "Report this episode" sits in the Player's "More options" menu when the details carry a
 *   report link, and nowhere when they don't. Nothing is requested until a visitor follows it.
 * - An episode with a video plays it in the standard-size Player and not in the compact one.
 *   The poster loads with the Player. The playlist and hls.js load at the first press of
 *   Play, and hls.js comes from the plugin's own folder.
 * - On an episode with a video the Transcript button is not offered under the Player. The
 *   video's captions take its place when the video has them, and nothing does when it has
 *   none. A Transcript block still shows the transcript.
 * - With transcript="reader" the Transcript button opens a full-screen reader, which loads
 *   the speakers' photos when it opens, and none with speaker-photos="off". A photo is
 *   loaded from the address in the credits, whichever host that is.
 */
const { randomUUID } = require( 'node:crypto' );
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const SHOW = 'https://video-show.show.fm';
const AUDIO = 'https://m.cdn.media/e2e/video-show/audio.wav';
const VTT = 'https://m.cdn.media/e2e/video-show/transcript.vtt';
const PHOTO = 'https://m.cdn.media/e2e/video-show/ada.png';
// A photo kept somewhere that is not show.fm's: the Player loads it from there all the same.
const PHOTO_ELSEWHERE = 'https://pictures.example/e2e/ben.png';
const POSTER = 'https://v.cdn.media/e2e/video-show/poster.png';
const PLAYLIST = 'https://v.cdn.media/e2e/video-show/master.m3u8';
const TITLE = 'The filmed episode';

// A 1x1 PNG, for the poster and the speaker's photo.
const PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
	'base64'
);

/**
 * Silent 8 kHz mono WAV audio, so the Player can really play when a video can't.
 *
 * @param {number} seconds Length.
 * @return {Buffer} WAV.
 */
function silentWav( seconds ) {
	const rate = 8000;
	const data = rate * seconds;
	const head = Buffer.alloc( 44 );
	head.write( 'RIFF', 0 );
	head.writeUInt32LE( 36 + data, 4 );
	head.write( 'WAVEfmt ', 8 );
	head.writeUInt32LE( 16, 16 );
	head.writeUInt16LE( 1, 20 );
	head.writeUInt16LE( 1, 22 );
	head.writeUInt32LE( rate, 24 );
	head.writeUInt32LE( rate, 28 );
	head.writeUInt16LE( 1, 32 );
	head.writeUInt16LE( 8, 34 );
	head.write( 'data', 36 );
	head.writeUInt32LE( data, 40 );
	return Buffer.concat( [ head, Buffer.alloc( data, 128 ) ] );
}

const WAV = silentWav( 60 );
const TRANSCRIPT = [
	'WEBVTT',
	'',
	'00:00:00.000 --> 00:00:04.000',
	'<v Ada Host>Welcome to the filmed episode.',
	'',
	'00:00:04.000 --> 00:00:08.000',
	'<v Ben Guest>Thank you for having me.',
	'',
].join( '\n' );

/**
 * An episode's details, as the public API's `data`.
 *
 * @param {string} id    Episode ID.
 * @param {Object} parts The optional parts under test.
 * @return {Object} Episode.
 */
function details( id, parts ) {
	return {
		id,
		slug: 'filmed',
		title: TITLE,
		season_number: 1,
		episode_number: 2,
		published_at: '2026-09-24T09:00:00.000Z',
		audio: {
			url: AUDIO,
			content_type: 'audio/wav',
			duration_seconds: 60,
		},
		artwork: { url: null },
		links: {
			listen: `${ SHOW }/e/filmed`,
			...( parts.report && {
				report: `${ SHOW }/content-reports/${ id }`,
			} ),
		},
		people: [
			{ name: 'Ada Host', role: 'Host', photo_url: PHOTO },
			{ name: 'Ben Guest', role: 'Guest', photo_url: PHOTO_ELSEWHERE },
		],
		transcript: parts.transcript ? { url: VTT, type: 'text/vtt' } : null,
		video: parts.video
			? {
					url: PLAYLIST,
					poster_url: POSTER,
					width: 1280,
					height: 720,
					captions: parts.captions !== false,
				}
			: null,
		podcast: {
			id: randomUUID(),
			slug: 'video-show',
			title: 'The Video Show',
			artwork: { url: null },
			links: { listen: SHOW },
			branding: { show_powered_by: false },
		},
	};
}

/**
 * Publishes a page of Player blocks and opens it as a visitor, with every request to
 * show.fm's hosts answered from fixtures and recorded.
 *
 * @param {Object}   fixtures              Playwright fixtures.
 * @param {Object}   fixtures.browser      Browser.
 * @param {Object}   fixtures.requestUtils Request utilities.
 * @param {Object[]} players               Each Player: its block attributes and the parts of
 *                                         its episode's details.
 * @param {Object}   options               Options.
 * @param {boolean}  options.transcript    Add a Transcript block for the first Player's episode.
 * @return {Promise<Object>} The page, its context, the requests it made and a clean-up.
 */
async function visit( { browser, requestUtils }, players, options = {} ) {
	const episodes = {};
	const blocks = players.map( ( { attributes = {}, ...parts } ) => {
		// A fresh ID: the server's background refresh marks unknown IDs unavailable.
		const id = randomUUID();
		episodes[ id ] = details( id, parts );
		return `<!-- wp:showfm/player ${ JSON.stringify( {
			episode: id,
			snapshot: {
				title: TITLE,
				listenUrl: `${ SHOW }/e/filmed`,
				audioUrl: AUDIO,
			},
			...attributes,
		} ) } /-->`;
	} );
	if ( options.transcript ) {
		blocks.push(
			`<!-- wp:showfm/transcript ${ JSON.stringify( {
				episode: Object.keys( episodes )[ 0 ],
			} ) } /-->`
		);
	}
	// _fields keeps the REST response from rendering the page.
	const post = await requestUtils.rest( {
		method: 'POST',
		path: '/wp/v2/pages',
		params: { _fields: 'id,link' },
		data: {
			title: 'Video and report',
			status: 'publish',
			content: blocks.join( '\n' ),
		},
	} );
	const context = await browser.newContext( {
		storageState: { cookies: [], origins: [] },
	} );
	const page = await context.newPage();
	const requests = [];
	page.on( 'request', ( request ) => requests.push( request.url() ) );
	const cors = { 'access-control-allow-origin': '*' };
	await page.route( 'https://api.show.fm/**', ( route ) => {
		const id = new URL( route.request().url() ).pathname.split( '/' ).pop();
		return route.fulfill( {
			status: episodes[ id ] ? 200 : 404,
			contentType: 'application/json',
			headers: cors,
			body: JSON.stringify(
				episodes[ id ]
					? { data: episodes[ id ] }
					: { error: { code: 'not_found' } }
			),
		} );
	} );
	await page.route( 'https://m.cdn.media/**', ( route ) => {
		const url = route.request().url();
		if ( url === VTT ) {
			return route.fulfill( {
				contentType: 'text/vtt',
				headers: cors,
				body: TRANSCRIPT,
			} );
		}
		if ( url === PHOTO ) {
			return route.fulfill( {
				contentType: 'image/png',
				headers: cors,
				body: PNG,
			} );
		}
		if ( url.startsWith( AUDIO ) ) {
			const range = /bytes=(\d+)-(\d*)/.exec(
				route.request().headers().range || ''
			);
			const start = range ? Number( range[ 1 ] ) : 0;
			const end = range?.[ 2 ] ? Number( range[ 2 ] ) : WAV.length - 1;
			return route.fulfill( {
				status: range ? 206 : 200,
				body: WAV.subarray( start, end + 1 ),
				contentType: 'audio/wav',
				headers: {
					...cors,
					'accept-ranges': 'bytes',
					...( range && {
						'content-range': `bytes ${ start }-${ end }/${ WAV.length }`,
					} ),
				},
			} );
		}
		return route.fulfill( { status: 404, headers: cors } );
	} );
	await page.route( 'https://v.cdn.media/**', ( route ) =>
		route.request().url() === POSTER
			? route.fulfill( {
					contentType: 'image/png',
					headers: cors,
					body: PNG,
				} )
			: route.fulfill( { status: 404, headers: cors } )
	);
	await page.route( 'https://pictures.example/**', ( route ) =>
		route.fulfill( { contentType: 'image/png', headers: cors, body: PNG } )
	);
	// The report form is show.fm's page: if anything asks for it, the test says so.
	await page.route( `${ SHOW }/**`, ( route ) => route.abort() );
	await page.goto( post.link );
	// Every Player has upgraded and loaded its episode.
	const elements = page.locator( 'showfm-player' );
	await expect( elements ).toHaveCount( players.length );
	for ( let index = 0; index < players.length; index++ ) {
		await expect
			.poll( () =>
				elements
					.nth( index )
					.evaluate( ( node ) => node.shadowRoot?.textContent ?? '' )
			)
			.toContain( TITLE );
	}
	return {
		page,
		context,
		requests,
		elements,
		async close() {
			await context.close();
			await requestUtils.rest( {
				method: 'DELETE',
				path: `/wp/v2/pages/${ post.id }`,
				params: { force: true },
			} );
		},
	};
}

test.describe( 'A report link, a video and speakers’ photos in the Player', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await requestUtils.rest( {
			method: 'PUT',
			path: '/wp/v2/plugins/showfm/showfm',
			data: { status: 'active' },
		} );
	} );

	test( '“Report this episode” shows only when the details carry a report link', async ( {
		browser,
		requestUtils,
	} ) => {
		const visited = await visit( { browser, requestUtils }, [
			{ report: true },
			{ report: true, attributes: { size: 'compact' } },
			{ report: false },
			{ report: false, attributes: { size: 'compact' } },
		] );
		const { elements, requests } = visited;
		// The menu is a disclosure: its summary is the "More options" button.
		const more = ( index ) =>
			elements
				.nth( index )
				.locator( 'summary[aria-label="More options"]' );

		// Standard and compact, with the link.
		for ( const index of [ 0, 1 ] ) {
			await expect( more( index ) ).toBeVisible();
			// Closed until a visitor opens it.
			await expect(
				elements
					.nth( index )
					.getByRole( 'link', { name: 'Report this episode' } )
			).toBeHidden();
			await more( index ).click();
			const link = elements
				.nth( index )
				.getByRole( 'link', { name: 'Report this episode' } );
			await expect( link ).toBeVisible();
			await expect( link ).toHaveAttribute(
				'href',
				new RegExp( `^${ SHOW }/content-reports/[0-9a-f-]{36}$` )
			);
			await expect( link ).toHaveAttribute( 'target', '_blank' );
			await expect( link ).toHaveAttribute( 'rel', /noopener/ );
			await more( index ).click();
			await expect( link ).toBeHidden();
		}
		// Standard and compact, without it: no button and no link.
		for ( const index of [ 2, 3 ] ) {
			await expect( more( index ) ).toHaveCount( 0 );
			await expect(
				elements
					.nth( index )
					.getByText( 'Report this episode', { exact: true } )
			).toHaveCount( 0 );
		}
		// Showing the link, and opening the menu, asked show.fm's page for nothing.
		expect( requests.filter( ( url ) => url.startsWith( SHOW ) ) ).toEqual(
			[]
		);
		await visited.close();
	} );

	test( 'an episode with a video plays it in the standard Player only, and loads the video at the press of Play', async ( {
		browser,
		requestUtils,
	} ) => {
		const visited = await visit( { browser, requestUtils }, [
			{ video: true },
			{ video: true, attributes: { size: 'compact' } },
			{ video: false },
		] );
		const { page, elements, requests } = visited;
		const [ standard, compact, audioOnly ] = [ 0, 1, 2 ].map( ( index ) =>
			elements.nth( index )
		);

		// The standard Player shows the picture, with the video's poster.
		const video = standard.locator( 'video' );
		await expect( video ).toHaveCount( 1 );
		await expect( video ).toHaveAttribute( 'poster', POSTER );
		// The compact Player, and an episode without a video, are the audio player.
		await expect( compact.locator( 'video' ) ).toHaveCount( 0 );
		await expect( audioOnly.locator( 'video' ) ).toHaveCount( 0 );
		for ( const element of [ compact, audioOnly ] ) {
			expect(
				await element.evaluate(
					( node ) =>
						node.shadowRoot.querySelectorAll( 'audio' ).length
				)
			).toBe( 1 );
		}

		// Before a press of Play: the poster, and the video's controls from the plugin's own
		// folder. No playlist, no hls.js, and nothing kept in the browser.
		const own = new URL(
			'/wp-content/plugins/showfm/assets/showfm-embed/chunks/',
			page.url()
		).href;
		await expect
			.poll( () => requests.filter( ( url ) => url === POSTER ).length )
			.toBeGreaterThan( 0 );
		expect(
			requests.filter( ( url ) => url.startsWith( `${ own }video-` ) )
		).toHaveLength( 1 );
		expect( requests.filter( ( url ) => url.includes( 'm3u8' ) ) ).toEqual(
			[]
		);
		expect(
			requests.filter( ( url ) => url.includes( '/chunks/hls-' ) )
		).toEqual( [] );
		expect( await page.evaluate( () => window.localStorage.length ) ).toBe(
			0
		);

		// The first press of Play asks for the playlist, and for hls.js from the plugin's own
		// folder and nowhere else.
		await standard.getByRole( 'button', { name: 'Play' } ).first().click();
		await expect
			.poll( () => requests.filter( ( url ) => url === PLAYLIST ).length )
			.toBeGreaterThan( 0 );
		const hls = requests.filter( ( url ) => url.includes( 'hls-' ) );
		expect( hls ).toHaveLength( 1 );
		expect( hls[ 0 ].startsWith( `${ own }hls-` ) ).toBe( true );
		// This playlist answers 404, so the Player plays the episode's audio and says so.
		await expect(
			standard.getByText(
				'The video can’t play right now. Here’s the audio.'
			)
		).toBeVisible();
		await expect( standard.locator( 'video' ) ).toHaveCount( 0 );

		// Every script the page loaded came from the site itself.
		const scripts = await page.evaluate( () =>
			window.performance
				.getEntriesByType( 'resource' )
				.filter( ( entry ) => /\.js(\?|$)/.test( entry.name ) )
				.map( ( entry ) => new URL( entry.name ).origin )
		);
		expect( new Set( scripts ) ).toEqual(
			new Set( [ new URL( page.url() ).origin ] )
		);
		await visited.close();
	} );

	test( 'a video’s Captions button keeps the choice in local storage, at the press only', async ( {
		browser,
		requestUtils,
	} ) => {
		const visited = await visit( { browser, requestUtils }, [
			{ video: true },
		] );
		const { page, elements } = visited;
		const stored = () =>
			page.evaluate( () => ( {
				keys: Object.keys( window.localStorage ),
				captions: window.localStorage.getItem( 'showfm.captions' ),
				cookies: document.cookie,
			} ) );
		expect( await stored() ).toEqual( {
			keys: [],
			captions: null,
			cookies: '',
		} );
		const captions = elements
			.first()
			.getByRole( 'button', { name: /^Captions/ } );
		await captions.click();
		expect( await stored() ).toEqual( {
			keys: [ 'showfm.captions' ],
			captions: 'on',
			cookies: '',
		} );
		await captions.click();
		expect( ( await stored() ).captions ).toBe( 'off' );
		await visited.close();
	} );

	test( 'on a video episode the Transcript button is not offered under the Player, and the reader’s button stays', async ( {
		browser,
		requestUtils,
	} ) => {
		const visited = await visit( { browser, requestUtils }, [
			{ transcript: true, attributes: { transcript: 'on' } },
			{
				video: true,
				transcript: true,
				attributes: { transcript: 'on' },
			},
			{
				video: true,
				transcript: true,
				attributes: { transcript: 'reader' },
			},
		] );
		const { elements } = visited;
		const button = ( index ) =>
			elements.nth( index ).getByRole( 'button', { name: 'Transcript' } );
		await expect( button( 0 ) ).toBeVisible();
		await expect( elements.nth( 1 ).locator( 'video' ) ).toHaveCount( 1 );
		await expect( button( 1 ) ).toHaveCount( 0 );
		// This video has captions, and their button is what the visitor gets instead.
		await expect(
			elements.nth( 1 ).getByRole( 'button', { name: /^Captions/ } )
		).toBeVisible();
		await expect( button( 2 ) ).toBeVisible();
		await visited.close();
	} );

	test( 'a video without captions has no Captions button and no Transcript button, and a Transcript block still shows the transcript', async ( {
		browser,
		requestUtils,
	} ) => {
		const visited = await visit(
			{ browser, requestUtils },
			[
				{
					video: true,
					captions: false,
					transcript: true,
					attributes: { transcript: 'on' },
				},
				{
					video: true,
					captions: false,
					transcript: true,
					attributes: { transcript: 'reader' },
				},
			],
			{ transcript: true }
		);
		const { page, elements } = visited;
		const named = ( index, name ) =>
			elements.nth( index ).getByRole( 'button', { name } );
		await expect( elements.nth( 0 ).locator( 'video' ) ).toHaveCount( 1 );
		// Nothing takes the Transcript button's place.
		await expect( named( 0, 'Transcript' ) ).toHaveCount( 0 );
		await expect( named( 0, /^Captions/ ) ).toHaveCount( 0 );
		// The reader's button stays, without captions too.
		await expect( elements.nth( 1 ).locator( 'video' ) ).toHaveCount( 1 );
		await expect( named( 1, /^Captions/ ) ).toHaveCount( 0 );
		await expect( named( 1, 'Transcript' ) ).toBeVisible();
		// The Transcript block for the same episode is not the Player's to hide.
		await expect( page.locator( 'showfm-transcript' ) ).toContainText(
			'Welcome to the filmed episode.'
		);
		await visited.close();
	} );

	for ( const [ label, photos ] of [
		[ 'loads the speakers’ photos when it opens', true ],
		[ 'loads no photo with speaker-photos="off"', false ],
	] ) {
		test( `transcript="reader": the full-screen reader ${ label }`, async ( {
			browser,
			requestUtils,
		} ) => {
			const visited = await visit( { browser, requestUtils }, [
				{
					transcript: true,
					attributes: {
						transcript: 'reader',
						...( ! photos && { 'speaker-photos': 'off' } ),
					},
				},
			] );
			const { page, elements, requests } = visited;
			const player = elements.first();
			await expect( player ).toHaveAttribute( 'transcript', 'reader' );
			if ( ! photos ) {
				await expect( player ).toHaveAttribute(
					'speaker-photos',
					'off'
				);
			}
			// Nothing of the transcript loads before the press.
			const asked = ( address ) =>
				requests.filter( ( url ) => url === address ).length;
			expect( asked( VTT ) ).toBe( 0 );
			expect( asked( PHOTO ) ).toBe( 0 );
			expect( asked( PHOTO_ELSEWHERE ) ).toBe( 0 );

			await player.getByRole( 'button', { name: 'Transcript' } ).click();
			// A modal dialog, with the transcript's lines and each speaker's name.
			const dialog = player.locator( 'dialog[open]' );
			await expect( dialog ).toHaveCount( 1 );
			await expect(
				page.getByText( 'Welcome to the filmed episode.' )
			).toBeVisible();
			await expect(
				page.getByText( 'Thank you for having me.' )
			).toBeVisible();
			expect( asked( VTT ) ).toBe( 1 );
			if ( photos ) {
				await expect.poll( () => asked( PHOTO ) ).toBe( 1 );
				// The second speaker's photo is on another host, and is asked for there.
				await expect.poll( () => asked( PHOTO_ELSEWHERE ) ).toBe( 1 );
			} else {
				// Initials for everyone, and no photo asked for.
				await expect(
					page.getByText( 'AH', { exact: true } )
				).toBeVisible();
				await page.waitForTimeout( 500 );
				expect( asked( PHOTO ) ).toBe( 0 );
				expect( asked( PHOTO_ELSEWHERE ) ).toBe( 0 );
			}
			// The reader's code came from the plugin's own folder.
			const chunk = requests.filter( ( url ) =>
				url.includes( '/chunks/transcript-' )
			);
			expect( chunk ).toHaveLength( 1 );
			expect(
				chunk[ 0 ].startsWith( new URL( page.url() ).origin )
			).toBe( true );
			await page.keyboard.press( 'Escape' );
			await expect( player.locator( 'dialog[open]' ) ).toHaveCount( 0 );
			await visited.close();
		} );
	}
} );
