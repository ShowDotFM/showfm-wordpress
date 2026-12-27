/**
 * The booking blocks: both insert in the editor and render on the front end, the settings
 * screen makes the thank-you page, and "Load players only after a visitor clicks" holds for
 * them too.
 *
 * Nothing here reaches show.fm. The browser's requests to the booking host are answered by
 * a stand-in in this file (`page.route`), which plays one booking link with two free days
 * and one thank-you reference. It is not the booking host: it only proves that the bundled
 * elements load, ask the booking host what they should, and draw what it answers. Every
 * other request of the browser's that would leave the site is refused and recorded.
 *
 * The test site's server asks no other host either: the outgoing request guard
 * (`tests/e2e/guard.js`) refuses it and fails the run if it tried.
 */
const { randomUUID } = require( 'node:crypto' );
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const BOOKING_HOST = 'https://book.show.fm';
const LINK = `${ BOOKING_HOST }/the-long-table/guest-interview`;
const LINK_PATH = '/api/embed/v1/links/the-long-table/guest-interview';
const REFERENCE = 'e2e-reference-one';
const PLUGIN = '/wp-content/plugins/showfm/assets/showfm-embed/';
const WRONG =
	'That isn’t a booking link’s address. It looks like https://book.show.fm/your-show/your-link.';
const GENERIC = 'Thanks. Your request has been sent.';

/**
 * A date some days from now, as the booking host writes one.
 *
 * @param {number} days Days from today.
 * @return {Date} The date, at noon UTC.
 */
function later( days ) {
	const date = new Date();
	date.setUTCHours( 12, 0, 0, 0 );
	date.setUTCDate( date.getUTCDate() + days );
	return date;
}

/**
 * What the stand-in answers for a path on the booking host, or null for a 404.
 *
 * @param {URL} url The request's address.
 * @return {Object|null} The `data` of the answer.
 */
function answer( url ) {
	const query = url.searchParams;
	if ( url.pathname === LINK_PATH ) {
		return {
			contract: 1,
			show: {
				slug: 'the-long-table',
				title: 'The Long Table',
				cover_image_url: null,
				accent_color: '#C8553D',
			},
			link: {
				slug: 'guest-interview',
				name: 'Guest interview',
				description: 'An hour at the table.',
				kind: 'episode',
				duration_minutes: 60,
				timezone: 'Europe/London',
				max_advance_days: 60,
				collect_phone: false,
				submit_label: null,
				confirmation_message: null,
				allow_additional_guests: false,
				max_additional_guests: 0,
				custom_fields: [],
				research: { enabled: false, fields: [] },
				bookable: { from: null, until: null, state: 'open' },
				meeting_platform: null,
				will_send_calendar_invite: false,
			},
			legal: {
				terms_version: '1',
				privacy_version: '1',
				terms_url: 'https://show.fm/terms',
				privacy_url: 'https://show.fm/privacy',
			},
			check: {
				request: false,
				required: false,
				url: `${ BOOKING_HOST }/embed/check`,
			},
			page_url: LINK,
		};
	}
	if ( url.pathname === `${ LINK_PATH }/availability/month` ) {
		const year = Number( query.get( 'year' ) );
		const month = Number( query.get( 'month' ) );
		const days = [ later( 3 ), later( 4 ) ]
			.filter(
				( date ) =>
					date.getUTCFullYear() === year &&
					date.getUTCMonth() + 1 === month
			)
			.map( ( date ) => ( {
				date: date.toISOString().slice( 0, 10 ),
				slots: 2,
			} ) );
		return {
			year,
			month,
			timezone: query.get( 'timezone' ) || 'Europe/London',
			link_timezone: 'Europe/London',
			bookable_from: null,
			bookable_until: null,
			available_dates: days,
		};
	}
	if ( url.pathname === `${ LINK_PATH }/availability/day` ) {
		return {
			date: query.get( 'date' ),
			timezone: query.get( 'timezone' ) || 'Europe/London',
			link_timezone: 'Europe/London',
			slots: [],
		};
	}
	if ( url.pathname === `/api/embed/v1/receipts/${ REFERENCE }` ) {
		const start = later( 3 );
		const end = new Date( start.getTime() + 60 * 60 * 1000 );
		return {
			first_name: 'Ada',
			start_time: start.toISOString(),
			end_time: end.toISOString(),
			timezone: 'Europe/London',
			link_name: 'Guest interview',
			show_name: 'The Long Table',
			status: 'requested',
		};
	}
	return null;
}

/**
 * Stands in for the booking host, answers the Player's own requests, refuses everything
 * else that would leave the site, and records all of it.
 *
 * @param {import('@playwright/test').Page} page Page.
 * @return {Promise<{booking: string[], media: string[], other: string[], scripts: string[]}>}
 *         What was asked of the booking host, what a Player asked of the media host, what
 *         else would have left the site, and which of the plugin's bundled scripts loaded.
 *         Filled as the page runs.
 */
async function standIn( page ) {
	const seen = { booking: [], media: [], other: [], scripts: [] };
	const cors = { 'access-control-allow-origin': '*' };
	page.on( 'request', ( request ) => {
		const url = new URL( request.url() );
		if ( url.pathname.startsWith( PLUGIN ) ) {
			seen.scripts.push( url.pathname.slice( PLUGIN.length ) );
		}
	} );
	await page.route(
		( url ) =>
			[ 'http:', 'https:' ].includes( url.protocol ) &&
			url.hostname !== 'localhost',
		( route ) => {
			const url = new URL( route.request().url() );
			if ( url.origin === BOOKING_HOST ) {
				seen.booking.push( url.pathname + url.search );
				const data = answer( url );
				return route.fulfill( {
					status: data ? 200 : 404,
					contentType: 'application/json',
					headers: cors,
					body: JSON.stringify(
						data ? { data } : { error: { code: 'not_found' } }
					),
				} );
			}
			if ( url.origin === 'https://api.show.fm' ) {
				const match = /^\/v1\/episodes\/([0-9a-f-]{36})$/.exec(
					url.pathname
				);
				return route.fulfill( {
					status: match ? 200 : 404,
					contentType: 'application/json',
					headers: cors,
					body: JSON.stringify(
						match
							? { data: episode( match[ 1 ] ) }
							: { error: { code: 'not_found' } }
					),
				} );
			}
			if ( url.hostname === 'm.cdn.media' ) {
				// A Player's audio, once it has been pressed.
				seen.media.push( url.href );
			} else if ( url.hostname !== 'secure.gravatar.com' ) {
				// Everything but the author's picture WordPress puts on a post.
				seen.other.push( url.href );
			}
			return route.fulfill( { status: 404, headers: cors } );
		}
	);
	return seen;
}

/**
 * An episode, as the public API gives one to the Player.
 *
 * @param {string} id Episode ID.
 * @return {Object} The episode.
 */
function episode( id ) {
	const podcast = {
		id: '33333333-3333-4333-8333-333333333333',
		slug: 'the-long-table',
		title: 'The Long Table',
		artwork: { url: null },
		links: { listen: 'https://the-long-table.show.fm' },
		branding: { show_powered_by: false },
	};
	return {
		id,
		slug: 'sourdough',
		title: 'Sourdough',
		season_number: 2,
		episode_number: 4,
		published_at: '2026-09-24T09:00:00.000Z',
		audio: {
			url: 'https://m.cdn.media/e2e/sourdough.mp3',
			content_type: 'audio/mpeg',
			duration_seconds: 3120,
		},
		artwork: { url: null },
		links: { listen: 'https://the-long-table.show.fm/e/sourdough' },
		transcript: null,
		podcast,
	};
}

/**
 * A Player block for a made-up episode, with the saved copy the server prints.
 *
 * @return {string} Block markup.
 */
function playerBlock() {
	return `<!-- wp:showfm/player ${ JSON.stringify( {
		episode: randomUUID(),
		snapshot: {
			title: 'Fallback player',
			listenUrl: 'https://the-long-table.show.fm/e/sourdough',
			audioUrl: 'https://m.cdn.media/e2e/sourdough.mp3',
		},
	} ) } /-->`;
}

const FORM_BLOCK = `<!-- wp:showfm/booking ${ JSON.stringify( {
	link: LINK,
} ) } /-->`;
const THANKS_BLOCK = '<!-- wp:showfm/booking-receipt /-->';

/**
 * A logged-out visitor's page, with the stand-in.
 *
 * @param {Object} browser   Browser.
 * @param {Object} [options] Context options.
 * @return {Promise<Object>} The context, the page and what was recorded.
 */
async function visitor( browser, options = {} ) {
	const context = await browser.newContext( {
		storageState: { cookies: [], origins: [] },
		...options,
	} );
	const page = await context.newPage();
	const seen = await standIn( page );
	return { context, page, seen };
}

/**
 * Publishes the post being edited and returns its address.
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

/**
 * The booking element's markup in a page's HTML, as the server sent it.
 *
 * @param {string} html Page HTML.
 * @param {string} tag  Element name.
 * @return {string} The element, or ''.
 */
function served( html, tag ) {
	const match = new RegExp( `<${ tag }[\\s>][\\s\\S]*?</${ tag }>` ).exec(
		html
	);
	return match ? match[ 0 ] : '';
}

/**
 * Whether the bundled element has drawn itself.
 *
 * @param {import('@playwright/test').Locator} element The element.
 * @return {Promise<boolean>} True once it has a shadow root with content.
 */
function drawn( element ) {
	return element.evaluate(
		( node ) => ( node.shadowRoot?.childElementCount ?? 0 ) > 0
	);
}

/**
 * What the bundled element has drawn, as text. The words the server sent stay inside the
 * element, out of sight, so they are not what this reads.
 *
 * @param {import('@playwright/test').Locator} element The element.
 * @return {Promise<string>} The text in its shadow root, or ''.
 */
function said( element ) {
	return element.evaluate( ( node ) => node.shadowRoot?.textContent ?? '' );
}

/**
 * What the page keeps in the visitor's browser, WordPress's own emoji check aside.
 *
 * @param {import('@playwright/test').Page} page Page.
 * @return {Promise<{local: string[], session: string[], cookie: string}>} Storage keys and cookies.
 */
function kept( page ) {
	return page.evaluate( () => ( {
		local: Object.keys( window.localStorage ),
		session: Object.keys( window.sessionStorage ).filter(
			( key ) => key !== 'wpEmojiSettingsSupports'
		),
		cookie: document.cookie,
	} ) );
}

/**
 * Activates or deactivates a plugin by its file.
 *
 * @param {Object} requestUtils Request utilities.
 * @param {string} plugin       Plugin file without `.php`.
 * @param {string} status       `active` or `inactive`.
 */
async function setPlugin( requestUtils, plugin, status ) {
	await requestUtils.rest( {
		method: 'PUT',
		path: `/wp/v2/plugins/${ plugin }`,
		data: { status },
	} );
}

/**
 * Whether the editor's inserter offers a block, or shows it as unavailable.
 *
 * @param {import('@playwright/test').Page} page Page.
 * @param {string}                          name Block name.
 * @return {Promise<boolean>} True when it can be inserted.
 */
function offered( page, name ) {
	return page.evaluate(
		( block ) =>
			window.wp.data
				.select( 'core/block-editor' )
				.getInserterItems()
				.find( ( item ) => item.name === block )?.isDisabled === false,
		name
	);
}

test.describe( 'show.fm booking blocks', () => {
	test.beforeAll( async ( { requestUtils } ) => {
		await requestUtils.rest( {
			method: 'PUT',
			path: '/wp/v2/plugins/showfm/showfm',
			data: { status: 'active' },
		} );
		await requestUtils.updateSiteSettings( {
			showfm_load_on_click: false,
		} );
		await requestUtils.deleteAllPosts();
		await requestUtils.deleteAllPages();
	} );

	test.afterAll( async ( { requestUtils } ) => {
		await requestUtils.updateSiteSettings( {
			showfm_load_on_click: false,
		} );
		await requestUtils.deleteAllPosts();
		await requestUtils.deleteAllPages();
	} );

	test( 'Booking form: a wrong address, the right one, the preview and the front end', async ( {
		admin,
		browser,
		editor,
		page,
	} ) => {
		const seen = await standIn( page );
		await admin.createNewPost();
		await editor.insertBlock( { name: 'showfm/booking' } );

		const field = editor.canvas.getByLabel( 'Booking link address' );
		const add = editor.canvas.getByRole( 'button', {
			name: 'Add booking form',
		} );
		await field.fill(
			'https://example.com/the-long-table/guest-interview'
		);
		await add.click();
		await expect(
			editor.canvas
				.locator( '.components-notice__content' )
				.getByText( WRONG )
		).toBeVisible();
		await expect( editor.canvas.locator( 'showfm-booking' ) ).toHaveCount(
			0
		);
		expect( seen.booking ).toEqual( [] );

		// The address as someone copies it from the booking page, with a query on the end.
		await field.fill( `${ LINK }/?utm_source=newsletter` );
		await add.click();
		const preview = editor.canvas.locator(
			`showfm-booking[link="${ LINK }"]`
		);
		await expect( preview ).toHaveCount( 1 );
		// The real element in the editor iframe, drawing what the stand-in answered.
		await expect(
			preview.getByText( 'Guest interview' ).first()
		).toBeVisible();
		expect( seen.booking ).toContain( `${ LINK_PATH }?contract=1` );

		const link = await publish( editor, page );

		// What the server sends: the element around a plain link, and nothing else.
		const html = await ( await page.request.get( link ) ).text();
		expect( served( html, 'showfm-booking' ) ).toBe(
			`<showfm-booking link="${ LINK }"><a href="${ LINK }">Book a time on show.fm</a></showfm-booking>`
		);

		const visit = await visitor( browser );
		await visit.page.goto( link );
		const form = visit.page.locator( 'showfm-booking' );
		await expect(
			form.getByText( 'Guest interview' ).first()
		).toBeVisible();
		await expect.poll( () => drawn( form ) ).toBe( true );
		// It asked the booking host for the link and its free days, and nobody else.
		expect( visit.seen.booking ).toContain( `${ LINK_PATH }?contract=1` );
		await expect
			.poll( () =>
				visit.seen.booking.some( ( path ) =>
					path.startsWith( `${ LINK_PATH }/availability/month?` )
				)
			)
			.toBe( true );
		expect( visit.seen.other ).toEqual( [] );
		// The form's code came from the plugin's own folder, once.
		expect(
			visit.seen.scripts.filter( ( name ) =>
				/^chunks\/booking-[\w-]+\.js$/.test( name )
			)
		).toHaveLength( 1 );
		expect( visit.seen.scripts ).toContain( 'v1.js' );
		// Nothing is kept in the browser until the visitor presses the clock switch.
		expect( await kept( visit.page ) ).toEqual( {
			local: [],
			session: [],
			cookie: '',
		} );
		await visit.context.close();

		// Without JavaScript the visitor still has the link to the booking page.
		const plain = await visitor( browser, { javaScriptEnabled: false } );
		await plain.page.goto( link );
		await expect(
			plain.page.locator( 'showfm-booking a' )
		).toHaveAttribute( 'href', LINK );
		await expect( plain.page.locator( 'showfm-booking a' ) ).toHaveText(
			'Book a time on show.fm'
		);
		expect( plain.seen.booking ).toEqual( [] );
		await plain.context.close();
	} );

	test( 'Booking form: "Change booking link" pressed by keyboard puts focus in the field', async ( {
		admin,
		editor,
		page,
	} ) => {
		await standIn( page );
		await admin.createNewPost();
		await editor.insertBlock( {
			name: 'showfm/booking',
			attributes: { link: LINK },
		} );
		await expect(
			editor.canvas.locator( `showfm-booking[link="${ LINK }"]` )
		).toHaveCount( 1 );
		const field = editor.canvas.getByLabel( 'Booking link address' );

		// From the block toolbar.
		await editor.showBlockToolbar();
		await page
			.getByRole( 'toolbar', { name: 'Block tools' } )
			.getByRole( 'button', { name: 'Change booking link' } )
			.focus();
		await page.keyboard.press( 'Enter' );
		await expect( field ).toBeFocused();
		await expect( field ).toHaveValue( LINK );
		// What is typed next goes into the field, with no click.
		await page.keyboard.press( 'End' );
		await page.keyboard.type( '-two' );
		await expect( field ).toHaveValue( `${ LINK }-two` );
		await editor.canvas.getByRole( 'button', { name: 'Cancel' } ).click();
		await expect(
			editor.canvas.locator( `showfm-booking[link="${ LINK }"]` )
		).toHaveCount( 1 );

		// From the sidebar.
		await editor.openDocumentSettingsSidebar();
		await page
			.getByRole( 'region', { name: 'Editor settings' } )
			.getByRole( 'button', { name: 'Change booking link' } )
			.focus();
		await page.keyboard.press( 'Enter' );
		await expect( field ).toBeFocused();
		await page.keyboard.press( 'End' );
		await page.keyboard.type( '-three' );
		await expect( field ).toHaveValue( `${ LINK }-three` );
	} );

	test( 'Booking form: "Add booking form" and "Cancel" pressed by keyboard put focus on the block', async ( {
		admin,
		editor,
		page,
	} ) => {
		await standIn( page );
		await admin.createNewPost();
		await editor.insertBlock( { name: 'showfm/booking' } );
		const block = editor.canvas.locator( '[data-type="showfm/booking"]' );
		const field = editor.canvas.getByLabel( 'Booking link address' );

		// Enter in the field: the form goes and the preview comes.
		await field.fill( LINK );
		await field.press( 'Enter' );
		await expect(
			editor.canvas.locator( `showfm-booking[link="${ LINK }"]` )
		).toHaveCount( 1 );
		await expect.soft( block ).toBeFocused();

		// Cancel: the same.
		await editor.showBlockToolbar();
		await page
			.getByRole( 'toolbar', { name: 'Block tools' } )
			.getByRole( 'button', { name: 'Change booking link' } )
			.focus();
		await page.keyboard.press( 'Enter' );
		await expect( field ).toBeFocused();
		await editor.canvas.getByRole( 'button', { name: 'Cancel' } ).focus();
		await page.keyboard.press( 'Enter' );
		await expect(
			editor.canvas.locator( `showfm-booking[link="${ LINK }"]` )
		).toHaveCount( 1 );
		await expect.soft( block ).toBeFocused();

		// "Add booking form", the button itself.
		await editor.showBlockToolbar();
		await page
			.getByRole( 'toolbar', { name: 'Block tools' } )
			.getByRole( 'button', { name: 'Change booking link' } )
			.focus();
		await page.keyboard.press( 'Enter' );
		await expect( field ).toBeFocused();
		const add = editor.canvas.getByRole( 'button', {
			name: 'Add booking form',
		} );
		await add.focus();
		await page.keyboard.press( 'Enter' );
		await expect(
			editor.canvas.locator( `showfm-booking[link="${ LINK }"]` )
		).toHaveCount( 1 );
		await expect.soft( block ).toBeFocused();

		// An address that is refused: focus goes to the field, which is marked as wrong.
		await editor.showBlockToolbar();
		await page
			.getByRole( 'toolbar', { name: 'Block tools' } )
			.getByRole( 'button', { name: 'Change booking link' } )
			.focus();
		await page.keyboard.press( 'Enter' );
		await field.fill( 'https://example.com/not/a-link' );
		await add.focus();
		await page.keyboard.press( 'Enter' );
		await expect( field ).toBeFocused();
		await expect( field ).toHaveAttribute( 'aria-invalid', 'true' );
		await expect( field ).toHaveAccessibleDescription(
			/That isn’t a booking link’s address/
		);
	} );

	test( 'Booking thank-you: the editor lets a page hold one, and a page may hold several forms', async ( {
		admin,
		editor,
		page,
	} ) => {
		await standIn( page );
		await admin.createNewPost();
		expect( await offered( page, 'showfm/booking-receipt' ) ).toBe( true );
		expect( await offered( page, 'showfm/booking' ) ).toBe( true );

		await editor.insertBlock( { name: 'showfm/booking-receipt' } );
		await editor.insertBlock( {
			name: 'showfm/booking',
			attributes: { link: LINK },
		} );

		expect( await offered( page, 'showfm/booking-receipt' ) ).toBe( false );
		expect( await offered( page, 'showfm/booking' ) ).toBe( true );
	} );

	test( 'Booking thank-you: two on one page by shortcode both show, and the first thanks the guest', async ( {
		browser,
		page,
		requestUtils,
	} ) => {
		// The editor allows one. Two shortcodes are the way a page can still hold two.
		const made = await requestUtils.rest( {
			method: 'POST',
			path: '/wp/v2/pages',
			data: {
				title: 'Two thank-yous',
				status: 'publish',
				content:
					'<!-- wp:shortcode -->[showfm type="booking-receipt"]<!-- /wp:shortcode -->\n\n<!-- wp:shortcode -->[showfm type="booking-receipt"]<!-- /wp:shortcode -->',
			},
		} );
		const withReference = new URL( made.link );
		withReference.searchParams.set( 'showfm_receipt', REFERENCE );

		const html = await (
			await page.request.get( withReference.href )
		).text();
		expect( html.split( '<showfm-booking-receipt>' ) ).toHaveLength( 3 );
		expect( html ).not.toContain( 'Ada' );
		expect( html ).not.toContain( REFERENCE );

		const guest = await visitor( browser );
		await guest.page.goto( withReference.href );
		const both = guest.page.locator( 'showfm-booking-receipt' );
		await expect( both ).toHaveCount( 2 );
		await expect
			.poll( () => said( both.nth( 0 ) ) )
			.toContain( 'Thanks, Ada.' );
		await expect.poll( () => said( both.nth( 1 ) ) ).toContain( GENERIC );
		expect( await said( both.nth( 1 ) ) ).not.toContain( 'Ada' );
		// The reference is asked about once and taken out of the address.
		expect( guest.seen.booking ).toEqual( [
			`/api/embed/v1/receipts/${ REFERENCE }?contract=1`,
		] );
		expect( guest.page.url() ).toBe( made.link );
		await guest.context.close();
		await requestUtils.rest( {
			method: 'DELETE',
			path: `/wp/v2/pages/${ made.id }`,
			params: { force: true },
		} );
	} );

	test( 'Booking thank-you: the preview, the plain page and a guest’s page', async ( {
		admin,
		browser,
		editor,
		page,
	} ) => {
		const seen = await standIn( page );
		await admin.createNewPost();
		await editor.insertBlock( { name: 'showfm/booking-receipt' } );

		const preview = editor.canvas.locator( 'showfm-booking-receipt' );
		await expect( preview ).toHaveCount( 1 );
		await expect.poll( () => said( preview ) ).toContain( GENERIC );
		// No guest in the editor: nothing is asked of the booking host.
		expect( seen.booking ).toEqual( [] );

		const link = await publish( editor, page );
		const withReference = new URL( link );
		withReference.searchParams.set( 'showfm_receipt', REFERENCE );

		// The server sends the same empty element whoever asks, reference or not.
		const plainHtml = await ( await page.request.get( link ) ).text();
		const guestHtml = await (
			await page.request.get( withReference.href )
		).text();
		const element = `<showfm-booking-receipt><p>${ GENERIC }</p></showfm-booking-receipt>`;
		expect( served( plainHtml, 'showfm-booking-receipt' ) ).toBe( element );
		expect( served( guestHtml, 'showfm-booking-receipt' ) ).toBe( element );
		expect( guestHtml ).not.toContain( 'Ada' );

		// Someone who opens the page with no reference.
		const anyone = await visitor( browser );
		await anyone.page.goto( link );
		const thanks = anyone.page.locator( 'showfm-booking-receipt' );
		await expect.poll( () => said( thanks ) ).toContain( GENERIC );
		expect( anyone.seen.booking ).toEqual( [] );
		expect( anyone.seen.other ).toEqual( [] );
		await anyone.context.close();

		// A guest, sent here by a booking link with a reference.
		const guest = await visitor( browser );
		await guest.page.goto( withReference.href );
		const named = guest.page.locator( 'showfm-booking-receipt' );
		await expect.poll( () => said( named ) ).toContain( 'Thanks, Ada.' );
		expect( await said( named ) ).not.toContain( GENERIC );
		expect( guest.seen.booking ).toEqual( [
			`/api/embed/v1/receipts/${ REFERENCE }?contract=1`,
		] );
		expect( guest.seen.other ).toEqual( [] );
		// The reference is taken out of the address, and the page's own part stays.
		expect( guest.page.url() ).not.toContain( 'showfm_receipt' );
		expect( guest.page.url() ).toBe( link );
		// The name is in the guest's browser only: no cookie and nothing stored.
		expect( await kept( guest.page ) ).toEqual( {
			local: [],
			session: [],
			cookie: '',
		} );
		await guest.context.close();
	} );

	test( 'Settings: "Create a thank-you page" makes one page, and a second press gives the same one', async ( {
		admin,
		browser,
		page,
		requestUtils,
	} ) => {
		const listPages = () =>
			requestUtils.rest( {
				path: '/wp/v2/pages',
				params: {
					status: 'publish,draft,pending,private,future',
					context: 'edit',
					_fields: 'id,title,content,status,link',
				},
			} );
		// A page the site already has, which must stay as it is.
		const own = await requestUtils.rest( {
			method: 'POST',
			path: '/wp/v2/pages',
			data: {
				title: 'Thank you',
				slug: 'thank-you',
				status: 'publish',
				content:
					'<!-- wp:paragraph --><p>Mine.</p><!-- /wp:paragraph -->',
			},
		} );

		await admin.visitAdminPage(
			'options-general.php',
			'page=showfm&tab=booking'
		);
		await expect(
			page.getByRole( 'tab', { name: 'Booking' } )
		).toHaveAttribute( 'aria-selected', 'true' );
		const report = page.getByRole( 'checkbox', {
			name: 'Tell show.fm the address of this page',
		} );
		await expect( report ).not.toBeChecked();
		await expect( report ).toBeDisabled();

		await page
			.getByRole( 'button', { name: 'Create a thank-you page' } )
			.click();
		await expect(
			page
				.locator( '.showfm-notice' )
				.getByText( 'The thank-you page is published.' )
		).toBeVisible();
		await expect(
			page.getByRole( 'button', { name: 'Create a thank-you page' } )
		).toHaveCount( 0 );
		await expect(
			page.getByRole( 'link', { name: 'Edit the page' } )
		).toBeVisible();

		let pages = await listPages();
		expect( pages ).toHaveLength( 2 );
		const made = pages.find( ( entry ) => entry.id !== own.id );
		expect( made.title.raw ).toBe( 'Thank you' );
		expect( made.status ).toBe( 'publish' );
		expect( made.content.raw ).toBe( THANKS_BLOCK );
		expect(
			pages.find( ( entry ) => entry.id === own.id ).content.raw
		).toBe( '<!-- wp:paragraph --><p>Mine.</p><!-- /wp:paragraph -->' );

		// A second press, as from another tab that still shows the button.
		const again = await requestUtils.rest( {
			method: 'POST',
			path: '/showfm/v1/admin/booking/thank-you-page',
		} );
		expect( again.created ).toBe( false );
		expect( again.page.id ).toBe( made.id );
		pages = await listPages();
		expect( pages ).toHaveLength( 2 );

		// The tab still shows that page after a reload. The site is not connected, so its
		// address can't be reported, and the switch says why.
		await page.reload();
		await expect(
			page.getByRole( 'link', { name: made.link } )
		).toBeVisible();
		await expect( report ).toBeDisabled();
		await expect(
			page.getByText(
				'Connect this site to show.fm on the Connection tab first.'
			)
		).toBeVisible();

		// The page thanks a visitor.
		const visit = await visitor( browser );
		await visit.page.goto( made.link );
		await expect
			.poll( () =>
				said( visit.page.locator( 'showfm-booking-receipt' ) )
			)
			.toContain( GENERIC );
		expect( visit.seen.booking ).toEqual( [] );
		await visit.context.close();
	} );

	test( 'Settings: "Create a thank-you page" pressed by keyboard puts focus on "Edit the page", or back on itself', async ( {
		admin,
		page,
		requestUtils,
	} ) => {
		await requestUtils.deleteAllPages();
		await admin.visitAdminPage(
			'options-general.php',
			'page=showfm&tab=booking'
		);
		const create = page.getByRole( 'button', {
			name: 'Create a thank-you page',
		} );

		// The page can't be made the first time: the button is back, with focus on it.
		await page.route(
			( url ) =>
				decodeURIComponent( url.href ).includes(
					'/showfm/v1/admin/booking/thank-you-page'
				),
			( route ) =>
				route.fulfill( {
					status: 500,
					contentType: 'application/json',
					body: JSON.stringify( { code: 'other', message: 'No.' } ),
				} ),
			{ times: 1 }
		);
		await create.focus();
		await page.keyboard.press( 'Enter' );
		await expect(
			page
				.locator( '.showfm-notice' )
				.getByText(
					'The thank-you page couldn’t be created. Try again.'
				)
		).toBeVisible();
		await expect.soft( create ).toBeFocused();

		await create.focus();
		await page.keyboard.press( 'Enter' );
		await expect(
			page
				.locator( '.showfm-notice' )
				.getByText( 'The thank-you page is published.' )
		).toBeVisible();

		// The button is gone: focus is on the link that took its place.
		await expect
			.poll(
				() =>
					page.locator( 'body' ).evaluate( ( body ) => {
						const element = body.ownerDocument.activeElement;
						return element && element !== body
							? `${ element.tagName.toLowerCase() } "${ element.textContent.trim() }"`
							: 'nothing';
					} ),
				{
					message: 'Where focus is after "Create a thank-you page"',
					timeout: 5000,
				}
			)
			.toBe( 'a "Edit the page"' );
		await requestUtils.deleteAllPages();
	} );

	test( 'Settings: "Create a thank-you page" leaves focus where the user moved it while its request ran', async ( {
		admin,
		page,
		requestUtils,
	} ) => {
		await requestUtils.deleteAllPages();
		await admin.visitAdminPage(
			'options-general.php',
			'page=showfm&tab=booking'
		);
		const create = page.getByRole( 'button', {
			name: 'Create a thank-you page',
		} );
		const report = page.getByRole( 'checkbox', {
			name: 'Tell show.fm the address of this page',
		} );

		// The button's request is held open until the test lets it go.
		let asked = 0;
		let letGo = () => {};
		await page.route(
			( url ) =>
				decodeURIComponent( url.href ).includes(
					'/showfm/v1/admin/booking/thank-you-page'
				),
			async ( route ) => {
				asked++;
				await new Promise( ( resolve ) => {
					letGo = resolve;
				} );
				await route.continue();
			}
		);
		try {
			await create.focus();
			await page.keyboard.press( 'Enter' );
			await expect.poll( () => asked ).toBe( 1 );
			// The user moves on while the page is made, to the switch before the button.
			await page.keyboard.press( 'Shift+Tab' );
			await expect( report ).toBeFocused();

			letGo();
			await expect(
				page
					.locator( '.showfm-notice' )
					.getByText( 'The thank-you page is published.' )
			).toBeVisible();
			await expect(
				page.getByRole( 'link', { name: 'Edit the page' } )
			).toBeVisible();
			// "Edit the page" has taken the button's place, and did not take focus.
			await expect( report ).toBeFocused();
		} finally {
			await requestUtils.deleteAllPages();
		}
	} );

	test( 'Settings: the page button pressed in two tabs makes one page, and the switch turns on and off', async ( {
		admin,
		page,
		requestUtils,
	} ) => {
		const STATES = 'showfm-e2e-states/showfm-e2e-states';
		const REPORT = 'Tell show.fm the address of this page';
		const tab = () =>
			requestUtils.rest( { path: '/showfm/v1/admin/booking' } );
		const httpsPages = ( on ) =>
			requestUtils.rest( {
				method: 'POST',
				path: '/showfm-e2e/v1/https-pages',
				data: { on },
			} );
		const setState = ( state ) =>
			requestUtils.rest( {
				method: 'POST',
				path: '/showfm-e2e/v1/state',
				data: { state, result: '', revoke: 'unreachable' },
			} );
		const button = ( view ) =>
			view.getByRole( 'button', { name: 'Create a thank-you page' } );
		const notice = ( view, text ) =>
			view.locator( '.showfm-notice' ).getByText( text );

		await requestUtils.deleteAllPages();
		await setPlugin( requestUtils, STATES, 'active' );
		try {
			// A connected site whose pages have https addresses, as a real one's do.
			await setState( 'connected' );
			await httpsPages( true );

			await admin.visitAdminPage(
				'options-general.php',
				'page=showfm&tab=booking'
			);
			// A second tab that still shows the button after the first has made the page.
			const second = await page.context().newPage();
			await second.goto( page.url() );
			await expect( button( second ) ).toBeVisible();
			const report = page.getByRole( 'checkbox', { name: REPORT } );
			await expect( report ).toBeDisabled();

			await button( page ).focus();
			await page.keyboard.press( 'Enter' );
			await expect(
				notice( page, 'The thank-you page is published.' )
			).toBeVisible();
			await expect( button( page ) ).toHaveCount( 0 );

			await button( second ).click();
			await expect(
				notice( second, 'This site already has its thank-you page.' )
			).toBeVisible();
			await expect( button( second ) ).toHaveCount( 0 );
			await second.close();
			const pages = await requestUtils.rest( {
				path: '/wp/v2/pages',
				params: {
					status: 'publish,draft,pending,private,future',
					context: 'edit',
					_fields: 'id,content,status',
				},
			} );
			expect( pages ).toHaveLength( 1 );
			expect( pages[ 0 ].status ).toBe( 'publish' );
			expect( pages[ 0 ].content.raw ).toBe( THANKS_BLOCK );

			// With the page there, the switch is live and off. On, by keyboard.
			await expect( report ).toBeEnabled();
			await expect( report ).not.toBeChecked();
			expect( ( await tab() ).report ).toBe( false );
			await report.focus();
			await page.keyboard.press( 'Space' );
			await expect( report ).toBeChecked();
			await expect(
				notice(
					page,
					'Saved. show.fm is told the page’s address within a few minutes on most sites, and at the latest with this site’s daily report.'
				)
			).toBeVisible();
			// The switch was off while its request ran, and kept focus.
			await expect.soft( report ).toBeFocused();
			let view = await tab();
			expect( view.report ).toBe( true );
			expect( view.connected ).toBe( true );
			expect( view.reportable ).toBe( true );

			// It is still on after a reload, and a press turns it off again.
			await page.reload();
			await expect( report ).toBeChecked();
			await report.click();
			await expect( report ).not.toBeChecked();
			await expect(
				notice(
					page,
					'Saved. show.fm is told that the address is no longer shared within a few minutes on most sites, and at the latest with this site’s daily report.'
				)
			).toBeVisible();
			view = await tab();
			expect( view.report ).toBe( false );
			await page.reload();
			await expect( report ).not.toBeChecked();
			await expect( report ).toBeEnabled();
		} finally {
			await httpsPages( false );
			await setState( 'not_connected' );
			await setPlugin( requestUtils, STATES, 'inactive' );
		}
	} );

	test( 'Settings: the switch keeps focus through its request, and a press does nothing while it is off', async ( {
		admin,
		page,
		requestUtils,
	} ) => {
		const STATES = 'showfm-e2e-states/showfm-e2e-states';
		const REPORT = 'Tell show.fm the address of this page';
		const NOT_PUBLISHED =
			'The page isn’t published, so its address isn’t sent.';
		const httpsPages = ( on ) =>
			requestUtils.rest( {
				method: 'POST',
				path: '/showfm-e2e/v1/https-pages',
				data: { on },
			} );
		const setState = ( state ) =>
			requestUtils.rest( {
				method: 'POST',
				path: '/showfm-e2e/v1/state',
				data: { state, result: '', revoke: 'unreachable' },
			} );

		// The switch's request is counted, and held open while `hold` is set, until
		// letGo() is called.
		let requests = 0;
		let hold = false;
		let letGo = () => {};
		await page.route(
			( url ) =>
				decodeURIComponent( url.href ).includes(
					'/showfm/v1/admin/booking/report'
				),
			async ( route ) => {
				requests++;
				if ( hold ) {
					await new Promise( ( resolve ) => {
						letGo = resolve;
					} );
				}
				await route.continue();
			}
		);

		await requestUtils.deleteAllPages();
		await setPlugin( requestUtils, STATES, 'active' );
		try {
			await setState( 'connected' );
			await httpsPages( true );
			const made = await requestUtils.rest( {
				method: 'POST',
				path: '/showfm/v1/admin/booking/thank-you-page',
			} );
			await admin.visitAdminPage(
				'options-general.php',
				'page=showfm&tab=booking'
			);
			const report = page.getByRole( 'checkbox', { name: REPORT } );
			const edit = page.getByRole( 'link', { name: 'Edit the page' } );
			await expect( report ).toBeEnabled();
			await expect( report ).not.toBeChecked();

			// Off, within reach of the keyboard, and drawn as WordPress draws a toggle
			// that is off, with a focus ring that stands out from what is behind it.
			const expectOff = async () => {
				await expect( report ).toHaveAttribute(
					'aria-disabled',
					'true'
				);
				await expect( report ).toHaveJSProperty( 'disabled', false );
				const shown = await report.evaluate( ( input ) => {
					const field = input.closest(
						'.components-base-control__field'
					);
					const view = input.ownerDocument.defaultView;
					const ring = view.getComputedStyle( field );
					const light = ( colour ) => {
						const [ r, g, b ] = colour
							.match( /[\d.]+/g )
							.slice( 0, 3 )
							.map( ( part ) => {
								const value = Number( part ) / 255;
								return value <= 0.03928
									? value / 12.92
									: ( ( value + 0.055 ) / 1.055 ) ** 2.4;
							} );
						return 0.2126 * r + 0.7152 * g + 0.0722 * b;
					};
					let behind = 'rgba(0, 0, 0, 0)';
					for (
						let node = field;
						node &&
						/^(rgba\(0, 0, 0, 0\)|transparent)$/.test( behind );
						node = node.parentElement
					) {
						behind = view.getComputedStyle( node ).backgroundColor;
					}
					const [ darker, lighter ] = [
						light( ring.outlineColor ),
						light( behind ),
					].sort( ( a, b ) => a - b );
					return {
						class: input.parentElement.classList.contains(
							'is-disabled'
						),
						ring: ring.outlineStyle,
						width: parseFloat( ring.outlineWidth ),
						contrast: ( lighter + 0.05 ) / ( darker + 0.05 ),
					};
				} );
				expect( shown.class ).toBe( true );
				expect( shown.ring ).toBe( 'solid' );
				expect( shown.width ).toBeGreaterThanOrEqual( 2 );
				expect( shown.contrast ).toBeGreaterThanOrEqual( 3 );
			};

			// On, by keyboard. Focus is on the switch all the while its request runs.
			hold = true;
			await report.focus();
			await page.keyboard.press( 'Space' );
			await expect.poll( () => requests ).toBe( 1 );
			await expect( report ).toBeFocused();
			await expectOff();

			// A press while it runs, by Space, by Enter and by pointer: no second request,
			// and the switch never shows another state, not for one frame.
			await report.evaluate( ( input ) => {
				const view = input.ownerDocument.defaultView;
				view.showfmSeen = new Set();
				const look = () => {
					if ( view.showfmSeen ) {
						view.showfmSeen.add( input.checked );
						view.requestAnimationFrame( look );
					}
				};
				look();
			} );
			await page.keyboard.press( 'Space' );
			await page.keyboard.press( 'Enter' );
			const box = await report.boundingBox();
			await page.mouse.click(
				box.x + box.width / 2,
				box.y + box.height / 2
			);
			const seen = await page.evaluate(
				() =>
					new Promise( ( resolve ) =>
						window.requestAnimationFrame( () =>
							window.requestAnimationFrame( () => {
								const all = [ ...window.showfmSeen ];
								window.showfmSeen = null;
								resolve( all );
							} )
						)
					)
			);
			expect( seen ).toEqual( [ false ] );
			expect( requests ).toBe( 1 );
			await expect( report ).toBeFocused();

			letGo();
			await expect( report ).toBeChecked();
			await expect( report ).toBeFocused();
			await expect( report ).toBeEnabled();
			await expect( report ).not.toHaveAttribute(
				'aria-disabled',
				'true'
			);
			expect( requests ).toBe( 1 );

			// Off again, and Tab is pressed while the request runs: focus stays where the
			// user put it when the request ends.
			await page.keyboard.press( 'Space' );
			await expect.poll( () => requests ).toBe( 2 );
			await page.keyboard.press( 'Tab' );
			await expect( edit ).toBeFocused();
			letGo();
			await expect( report ).not.toBeChecked();
			await expect( report ).toBeEnabled();
			await expect( edit ).toBeFocused();

			// On again, and the page is taken back to a draft: the switch can still be
			// turned off, and then cannot be turned on.
			hold = false;
			await report.focus();
			await page.keyboard.press( 'Space' );
			await expect( report ).toBeChecked();
			await requestUtils.rest( {
				method: 'POST',
				path: `/wp/v2/pages/${ made.page.id }`,
				data: { status: 'draft' },
			} );
			await page.reload();
			await expect( report ).toBeChecked();
			await expect( report ).toBeEnabled();
			await expect( report ).toHaveAccessibleDescription( NOT_PUBLISHED );

			hold = true;
			await report.focus();
			await page.keyboard.press( 'Space' );
			await expect.poll( () => requests ).toBe( 4 );
			await expect( report ).toBeFocused();
			letGo();
			await expect( report ).not.toBeChecked();
			// Focus is still on the switch, which says why it is off.
			await expect( report ).toBeFocused();
			await expectOff();
			await expect( report ).toHaveAccessibleDescription( NOT_PUBLISHED );

			// A press does nothing, and Tab still finds the switch.
			await page.keyboard.press( 'Space' );
			await page.keyboard.press( 'Tab' );
			await expect( edit ).toBeFocused();
			await page.keyboard.press( 'Shift+Tab' );
			await expect( report ).toBeFocused();
			await expect( report ).not.toBeChecked();
			expect( requests ).toBe( 4 );
		} finally {
			await httpsPages( false );
			await setState( 'not_connected' );
			await setPlugin( requestUtils, STATES, 'inactive' );
			await requestUtils.deleteAllPages();
		}
	} );

	test( 'Load on click: the booking blocks wait, a Player’s own press loads the Player alone, and showfm.load() then loads the rest', async ( {
		browser,
		requestUtils,
	} ) => {
		await requestUtils.updateSiteSettings( {
			showfm_load_on_click: true,
		} );
		const post = await requestUtils.rest( {
			method: 'POST',
			path: '/wp/v2/pages',
			params: { _fields: 'id,link' },
			data: {
				title: 'Booking, load on click',
				status: 'publish',
				content: [ playerBlock(), FORM_BLOCK, THANKS_BLOCK ].join(
					'\n'
				),
			},
		} );
		const address = new URL( post.link );
		address.searchParams.set( 'showfm_receipt', REFERENCE );

		const { context, page, seen } = await visitor( browser );
		await page.goto( address.href );
		const form = page.locator( 'showfm-booking' );
		const thanks = page.locator( 'showfm-booking-receipt' );
		const facade = page.locator(
			'showfm-player [data-showfm-facade-ui] button'
		);

		await expect( form ).toHaveAttribute( 'load', 'click' );
		await expect( thanks ).toHaveAttribute( 'load', 'click' );
		// The visitor sees the link to the booking page and the plain sentence.
		await expect( form.locator( 'a' ) ).toBeVisible();
		await expect( form.locator( 'a' ) ).toHaveAttribute( 'href', LINK );
		await expect( form.locator( 'a' ) ).toHaveText(
			'Book a time on show.fm'
		);
		await expect( thanks.locator( 'p' ) ).toHaveText( GENERIC );
		// The plugin draws no button for either: only the Player has one.
		await expect( form.locator( 'button' ) ).toHaveCount( 0 );
		await expect( thanks.locator( 'button' ) ).toHaveCount( 0 );
		await expect( facade ).toBeVisible();
		// The click loader is on the page, and v1.js is not.
		await expect(
			page.locator( 'script[src*="showfm-embed/click-loader-local.js"]' )
		).toHaveCount( 1 );
		await expect(
			page.locator( 'script[src*="showfm-embed/v1.js"]' )
		).toHaveCount( 0 );
		await page.waitForTimeout( 500 );
		expect( seen.booking ).toEqual( [] );
		expect( seen.other ).toEqual( [] );
		expect( seen.scripts ).toEqual( [ 'click-loader-local.js' ] );
		expect( await drawn( form ) ).toBe( false );
		expect( await drawn( thanks ) ).toBe( false );

		// The Player's own press loads the Player. The booking blocks still wait.
		await facade.click();
		await expect
			.poll( () => drawn( page.locator( 'showfm-player' ) ) )
			.toBe( true );
		expect(
			seen.scripts.filter( ( name ) => name === 'v1.js' )
		).toHaveLength( 1 );
		await page.waitForTimeout( 500 );
		expect( seen.booking ).toEqual( [] );
		expect( await drawn( form ) ).toBe( false );
		expect( await drawn( thanks ) ).toBe( false );
		await expect( form.locator( 'a' ) ).toBeVisible();
		expect(
			seen.scripts.filter( ( name ) =>
				name.startsWith( 'chunks/booking-' )
			)
		).toEqual( [] );

		// The site's consent tool loads show.fm content.
		await page.evaluate( () => window.showfm.load() );
		await expect(
			form.getByText( 'Guest interview' ).first()
		).toBeVisible();
		await expect(
			thanks.getByText( 'Thanks, Ada.' ).first()
		).toBeVisible();
		expect( seen.booking ).toContain( `${ LINK_PATH }?contract=1` );
		expect( seen.booking ).toContain(
			`/api/embed/v1/receipts/${ REFERENCE }?contract=1`
		);
		expect( seen.other ).toEqual( [] );
		await context.close();
	} );

	// The consent path: the site's consent tool runs showfm.load() once, when the visitor
	// agrees, before anything on the page has been pressed and before v1.js is there.
	const CONSENT = [
		[
			'a booking form alone',
			() => FORM_BLOCK,
			{ form: true, thanks: false, player: false },
		],
		[
			'a thank-you block alone',
			() => THANKS_BLOCK,
			{ form: false, thanks: true, player: false },
		],
		[
			'a Player and both booking blocks',
			() => [ playerBlock(), FORM_BLOCK, THANKS_BLOCK ].join( '\n' ),
			{ form: true, thanks: true, player: true },
		],
	];
	for ( const [ name, content, has ] of CONSENT ) {
		test( `Load on click: one showfm.load() loads ${ name }`, async ( {
			browser,
			requestUtils,
		} ) => {
			await requestUtils.updateSiteSettings( {
				showfm_load_on_click: true,
			} );
			const post = await requestUtils.rest( {
				method: 'POST',
				path: '/wp/v2/pages',
				params: { _fields: 'id,link' },
				data: {
					title: `Consent: ${ name }`,
					status: 'publish',
					content: content(),
				},
			} );
			const address = new URL( post.link );
			address.searchParams.set( 'showfm_receipt', REFERENCE );

			const { context, page, seen } = await visitor( browser );
			await page.goto( address.href );
			const form = page.locator( 'showfm-booking' );
			const thanks = page.locator( 'showfm-booking-receipt' );
			// Before consent: the fallback, the click loader alone, and nothing asked.
			if ( has.form ) {
				await expect( form.locator( 'a' ) ).toHaveAttribute(
					'href',
					LINK
				);
			}
			if ( has.thanks ) {
				await expect( thanks.locator( 'p' ) ).toHaveText( GENERIC );
			}
			await page.waitForTimeout( 500 );
			expect( seen.scripts ).toEqual( [ 'click-loader-local.js' ] );
			expect( seen.booking ).toEqual( [] );
			expect( seen.other ).toEqual( [] );

			await page.evaluate( () => window.showfm.load() );

			// After it: the bundled v1.js, once, and every show.fm block on the page.
			if ( has.form ) {
				await expect
					.poll( () => said( form ) )
					.toContain( 'Guest interview' );
				expect( seen.booking ).toContain( `${ LINK_PATH }?contract=1` );
			}
			if ( has.thanks ) {
				await expect
					.poll( () => said( thanks ) )
					.toContain( 'Thanks, Ada.' );
				expect( seen.booking ).toContain(
					`/api/embed/v1/receipts/${ REFERENCE }?contract=1`
				);
				expect( page.url() ).not.toContain( 'showfm_receipt' );
			}
			if ( has.player ) {
				await expect
					.poll( () => drawn( page.locator( 'showfm-player' ) ) )
					.toBe( true );
			}
			expect(
				seen.scripts.filter( ( script ) => script === 'v1.js' )
			).toHaveLength( 1 );
			expect( seen.other ).toEqual( [] );
			await context.close();
		} );
	}

	test( 'A page without a booking block loads none of the booking code', async ( {
		browser,
		requestUtils,
	} ) => {
		await requestUtils.updateSiteSettings( {
			showfm_load_on_click: false,
		} );
		const post = await requestUtils.rest( {
			method: 'POST',
			path: '/wp/v2/pages',
			params: { _fields: 'id,link' },
			data: {
				title: 'A Player and no booking',
				status: 'publish',
				content: playerBlock(),
			},
		} );

		const { context, page, seen } = await visitor( browser );
		await page.goto( post.link );
		await expect
			.poll( () => drawn( page.locator( 'showfm-player' ) ) )
			.toBe( true );
		await page.waitForTimeout( 500 );
		expect( seen.scripts ).toContain( 'v1.js' );
		expect(
			seen.scripts.filter( ( name ) =>
				name.startsWith( 'chunks/booking-' )
			)
		).toEqual( [] );
		expect( seen.booking ).toEqual( [] );
		await context.close();
	} );
} );
