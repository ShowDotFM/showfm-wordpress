/**
 * Settings > show.fm > Migrate: the full flow on two seeded posts, a Buzzsprout embed and a
 * PowerPress shortcode. Scan, read the dry run, pick an episode, confirm, then check the
 * results and the changed posts, at 1440px and at 390px. Then the same on an episode of a
 * custom post type without revisions, whose only player is the old plugin's automatic one,
 * with Undo to change it back.
 *
 * The test-only plugin in tests/e2e/plugin stores a local connection, seeds the posts,
 * registers the episode type, and answers the migrator's episode list requests without
 * contacting show.fm.
 */
const { test, expect } = require( '@wordpress/e2e-test-utils-playwright' );

const PAGE = 'options-general.php';
const QUERY = 'page=showfm&tab=migrate';

/**
 * Puts the connection into a state.
 *
 * @param {Object} requestUtils Request utilities.
 * @param {string} state        State name.
 */
async function setState( requestUtils, state ) {
	await requestUtils.rest( {
		method: 'POST',
		path: '/showfm-e2e/v1/state',
		data: { state },
	} );
}

/**
 * Sets up the migration: `reset` clears it, `catalogue` (`up`, `down` or '') sets how the
 * episode lists are answered, `posts` adds the two posts with old players, and `episodes`
 * registers the episode post type and adds one episode to it.
 *
 * @param {Object}  requestUtils      Request utilities.
 * @param {Object}  options           Options.
 * @param {boolean} options.reset     Clear any migration.
 * @param {string}  options.catalogue How the episode lists are answered.
 * @param {boolean} options.posts     Add the two posts.
 * @param {boolean} options.episodes  Add the episode type and its episode.
 * @return {Promise<Object>} The seeded post IDs.
 */
async function setMigrate(
	requestUtils,
	{ reset = true, catalogue = '', posts = false, episodes = false }
) {
	return requestUtils.rest( {
		method: 'POST',
		path: '/showfm-e2e/v1/migrate',
		data: { reset, catalogue, posts, episodes },
	} );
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
 * Checks the page doesn't scroll sideways.
 *
 * @param {Object} page Page.
 */
async function expectNoSideScroll( page ) {
	const widths = await page.evaluate( () => ( {
		scroll: document.documentElement.scrollWidth,
		view: window.innerWidth,
	} ) );
	expect( widths.scroll ).toBeLessThanOrEqual( widths.view );
}

for ( const [ label, width, height ] of [
	[ '1440px', 1440, 900 ],
	[ '390px', 390, 844 ],
] ) {
	test.describe( `show.fm Migrate tab at ${ label }`, () => {
		test.beforeAll( async ( { requestUtils } ) => {
			await setPlugin( requestUtils, 'showfm/showfm', 'active' );
			await setPlugin(
				requestUtils,
				'showfm-e2e-states/showfm-e2e-states',
				'active'
			);
		} );

		test.afterAll( async ( { requestUtils } ) => {
			await setMigrate( requestUtils, {} );
			await setState( requestUtils, 'not_connected' );
			await requestUtils.deleteAllPosts();
			await setPlugin(
				requestUtils,
				'showfm-e2e-states/showfm-e2e-states',
				'inactive'
			);
		} );

		test( 'scans, reviews, picks, confirms and links the results', async ( {
			admin,
			page,
			requestUtils,
		} ) => {
			await requestUtils.deleteAllPosts();
			await requestUtils.deleteAllPages();
			await setState( requestUtils, 'connected' );
			const { posts } = await setMigrate( requestUtils, {
				catalogue: 'up',
				posts: true,
			} );
			await page.setViewportSize( { width, height } );
			await admin.visitAdminPage( PAGE, QUERY );

			// 4a: the intro.
			await expect(
				page.getByRole( 'tab', { name: 'Migrate' } )
			).toHaveAttribute( 'aria-selected', 'true' );
			await expect(
				page.getByRole( 'heading', {
					name: 'Swap old podcast embeds for show.fm blocks',
				} )
			).toBeVisible();
			await expect( page.getByText( 'Buzzsprout' ) ).toBeVisible();
			await expect(
				page.getByText( 'Seriously Simple Podcasting' )
			).toBeVisible();
			await expect(
				page.getByText(
					'Checks 2 published items in Posts and Pages.',
					{ exact: false }
				)
			).toBeVisible();
			await expectNoSideScroll( page );
			const scan = await page
				.getByRole( 'button', { name: 'Scan posts' } )
				.boundingBox();
			expect( scan.height ).toBeGreaterThanOrEqual(
				width < 600 ? 44 : 36
			);

			// 4b and 4c: scan, then the dry-run report.
			await page.getByRole( 'button', { name: 'Scan posts' } ).click();
			const report = page.getByRole( 'heading', {
				name: 'Dry run · 2 embeds in 2 posts',
			} );
			await expect( report ).toBeVisible();
			await expect( report ).toBeFocused();
			await expect(
				page.getByText( 'nothing has changed yet', { exact: false } )
			).toBeVisible();
			const ready = page
				.getByRole( 'link', { name: 'We’re launching a podcast' } )
				.locator( 'xpath=ancestor::tr' );
			await expect( ready ).toContainText( 'PowerPress' );
			await expect( ready ).toContainText( 'Welcome to The Long Table' );
			await expect( ready ).toContainText( 'Audio file' );
			await expect( ready ).toContainText( 'Ready' );
			const { link } = await requestUtils.rest( {
				path: `/wp/v2/posts/${ posts[ 0 ] }`,
			} );
			await expect(
				page.getByRole( 'link', { name: 'We’re launching a podcast' } )
			).toHaveAttribute( 'href', link );
			const choose = page
				.getByRole( 'link', { name: 'Leftovers, part one' } )
				.locator( 'xpath=ancestor::tr' );
			await expect( choose ).toContainText( 'Buzzsprout' );
			await expect( choose ).toContainText( 'Title and date' );
			await expect( choose ).toContainText( 'Choose one' );
			await expect( choose ).toContainText( '2 possible matches' );
			const swap = page.getByRole( 'button', { name: 'Swap 1 embed' } );
			await expect( swap ).toBeVisible();
			await expectNoSideScroll( page );

			// The pick.
			const pick = page.getByRole( 'combobox', {
				name: 'Episode for “Leftovers, part one”',
			} );
			const saved = page.waitForResponse(
				( response ) =>
					response.url().includes( 'migrate%2Fchoice' ) ||
					response.url().includes( 'migrate/choice' )
			);
			await pick.selectOption( { index: 2 } );
			expect( ( await saved ).status() ).toBe( 200 );
			await expect( choose ).toContainText( 'Ready' );
			await expect(
				page.getByRole( 'button', { name: 'Swap 2 embeds' } )
			).toBeVisible();

			// 4d: confirm.
			await page.getByRole( 'button', { name: 'Swap 2 embeds' } ).click();
			const dialog = page.getByRole( 'dialog', {
				name: 'Swap 2 embeds?',
			} );
			await expect( dialog ).toContainText(
				'We’ll replace them with show.fm Player blocks in 2 posts.'
			);
			await expect( dialog ).toContainText(
				'We save a copy of every post before we change it, so you can undo any of them afterwards.'
			);
			await dialog
				.getByRole( 'button', { name: 'Swap 2 embeds' } )
				.click();

			// 4e: the results.
			const changed = page.getByRole( 'heading', {
				name: 'What changed',
			} );
			await expect( changed ).toBeVisible();
			await expect( changed ).toBeFocused();
			await expect(
				page.getByText( 'Swapped 2 embeds in 2 posts.', {
					exact: true,
				} )
			).toBeVisible();
			const powerpress = page
				.getByRole( 'link', { name: 'We’re launching a podcast' } )
				.locator( 'xpath=ancestor::tr' );
			await expect( powerpress ).toContainText(
				'PowerPress shortcode → show.fm Player'
			);
			await expect(
				powerpress.getByRole( 'link', { name: 'Compare revisions' } )
			).toHaveAttribute( 'href', /revision\.php\?revision=\d+/ );
			await expect(
				powerpress.getByRole( 'button', {
					name: 'Undo the change to “We’re launching a podcast”',
				} )
			).toBeVisible();
			await expect(
				page
					.getByRole( 'link', { name: 'Leftovers, part one' } )
					.locator( 'xpath=ancestor::tr' )
			).toContainText( 'Buzzsprout embed → show.fm Player' );
			await expectNoSideScroll( page );

			// The posts now hold show.fm Player blocks, with the pick.
			for ( const id of posts ) {
				const post = await requestUtils.rest( {
					path: `/wp/v2/posts/${ id }`,
					params: { context: 'edit' },
				} );
				expect( post.content.raw ).toContain( '<!-- wp:showfm/player' );
			}
			const picked = await requestUtils.rest( {
				path: `/wp/v2/posts/${ posts[ 1 ] }`,
				params: { context: 'edit' },
			} );
			expect( picked.content.raw ).toContain(
				'a1b2c3d4-0003-4000-8000-000000000003'
			);

			// The revision link opens the compare screen.
			await powerpress
				.getByRole( 'link', { name: 'Compare revisions' } )
				.click();
			await expect( page ).toHaveURL( /revision\.php/ );

			// Undo puts a post back as it was, and says so.
			await admin.visitAdminPage( PAGE, QUERY );
			const undoRow = page
				.getByRole( 'link', { name: 'We’re launching a podcast' } )
				.locator( 'xpath=ancestor::tr' );
			await undoRow
				.getByRole( 'button', {
					name: 'Undo the change to “We’re launching a podcast”',
				} )
				.click();
			await expect( undoRow.getByText( 'Changed back' ) ).toBeFocused();
			const restored = await requestUtils.rest( {
				path: `/wp/v2/posts/${ posts[ 0 ] }`,
				params: { context: 'edit' },
			} );
			expect( restored.content.raw ).toBe(
				'<!-- wp:shortcode -->\n[powerpress url="https://media.example/welcome.mp3"]\n<!-- /wp:shortcode -->'
			);
			await expectNoSideScroll( page );
		} );

		test( 'migrates an episode of a custom post type without revisions, then undoes it', async ( {
			admin,
			page,
			requestUtils,
		} ) => {
			await requestUtils.deleteAllPosts();
			await requestUtils.deleteAllPages();
			await setState( requestUtils, 'connected' );
			const { episodes } = await setMigrate( requestUtils, {
				catalogue: 'up',
				episodes: true,
			} );
			const title = 'Episode one: the starter';
			const before = await requestUtils.rest( {
				path: `/wp/v2/podcast/${ episodes[ 0 ] }`,
				params: { context: 'edit' },
			} );
			const front = before.link;
			await page.setViewportSize( { width, height } );

			// The old plugin shows its own player on the episode; the content holds none.
			await page.goto( front );
			await expect(
				page.locator( '.showfm-e2e-old-player' )
			).toHaveCount( 1 );
			expect( before.content.raw ).not.toContain( 'wp:showfm/player' );

			// The intro counts the episode and names its post type.
			await admin.visitAdminPage( PAGE, QUERY );
			await expect(
				page.getByText(
					'Checks 1 published item in Posts, Pages and Episodes.',
					{ exact: false }
				)
			).toBeVisible();
			await expectNoSideScroll( page );

			// The dry run reports one player, found in the episode's audio field.
			await page.getByRole( 'button', { name: 'Scan posts' } ).click();
			await expect(
				page.getByRole( 'heading', {
					name: 'Dry run · 1 embed in 1 post',
				} )
			).toBeFocused();
			const ready = page
				.getByRole( 'link', { name: title } )
				.locator( 'xpath=ancestor::tr' );
			await expect( ready ).toContainText(
				'Seriously Simple Podcasting'
			);
			await expect( ready ).toContainText( 'audio_file field' );
			await expect( ready ).toContainText( 'Welcome to The Long Table' );
			await expect( ready ).toContainText( 'Ready' );

			// The swap adds one Player block, above the notes, and nothing else changes.
			await page.getByRole( 'button', { name: 'Swap 1 embed' } ).click();
			await page
				.getByRole( 'dialog', { name: 'Swap 1 embed?' } )
				.getByRole( 'button', { name: 'Swap 1 embed' } )
				.click();
			await expect(
				page.getByRole( 'heading', { name: 'What changed' } )
			).toBeFocused();
			await expect(
				page.getByText( 'Swapped 1 embed in 1 post.', { exact: true } )
			).toBeVisible();
			const changed = page
				.getByRole( 'link', { name: title } )
				.locator( 'xpath=ancestor::tr' );
			await expect( changed ).toContainText(
				'Seriously Simple Podcasting episode file → show.fm Player'
			);
			// WordPress has no revision screen for this type, so there is no link to one.
			await expect(
				changed.getByRole( 'link', { name: 'Compare revisions' } )
			).toHaveCount( 0 );
			const undo = changed.getByRole( 'button', {
				name: `Undo the change to “${ title }”`,
			} );
			await expect( undo ).toBeVisible();
			const box = await undo.boundingBox();
			// Firefox measures this button a few hundred-thousandths of a pixel under
			// its height: the floor allows a hundredth of a pixel for that.
			expect( box.height ).toBeGreaterThanOrEqual(
				( width < 600 ? 44 : 32 ) - 0.01
			);
			await expectNoSideScroll( page );
			const swapped = await requestUtils.rest( {
				path: `/wp/v2/podcast/${ episodes[ 0 ] }`,
				params: { context: 'edit' },
			} );
			expect(
				swapped.content.raw.match( /<!-- wp:showfm\/player /g )
			).toHaveLength( 1 );
			expect(
				swapped.content.raw.startsWith( '<!-- wp:showfm/player ' )
			).toBe( true );
			expect( swapped.content.raw.endsWith( before.content.raw ) ).toBe(
				true
			);

			// The old automatic player is no longer output.
			await page.goto( front );
			await expect(
				page.getByText( 'Starter, flour and patience.' )
			).toBeVisible();
			await expect(
				page.locator( '.showfm-e2e-old-player' )
			).toHaveCount( 0 );

			// Undo: the episode is byte for byte what it was, and the old player is back.
			await admin.visitAdminPage( PAGE, QUERY );
			await page
				.getByRole( 'button', {
					name: `Undo the change to “${ title }”`,
				} )
				.click();
			await expect(
				page
					.getByRole( 'link', { name: title } )
					.locator( 'xpath=ancestor::tr' )
					.getByText( 'Changed back' )
			).toBeFocused();
			await expect(
				page.locator( '.showfm-notice p' ).filter( {
					hasText: '1 post has been changed back.',
				} )
			).toBeVisible();
			// The Undo is what is read out, not the whole banner again.
			await expect( page.locator( '#a11y-speak-polite' ) ).toHaveText(
				`“${ title }” is back as it was before the swap.`
			);
			await expect(
				page.getByRole( 'button', { name: /^Undo the change/ } )
			).toHaveCount( 0 );
			await expectNoSideScroll( page );
			const after = await requestUtils.rest( {
				path: `/wp/v2/podcast/${ episodes[ 0 ] }`,
				params: { context: 'edit' },
			} );
			expect( after.content.raw ).toBe( before.content.raw );
			await page.goto( front );
			await expect(
				page.locator( '.showfm-e2e-old-player' )
			).toHaveCount( 1 );

			// A reload keeps the row as changed back, with nothing left to undo.
			await admin.visitAdminPage( PAGE, QUERY );
			await expect(
				page
					.getByRole( 'link', { name: title } )
					.locator( 'xpath=ancestor::tr' )
			).toContainText( 'Changed back' );
		} );

		test( 'says show.fm is unreachable, survives a reload, then finds nothing to migrate', async ( {
			admin,
			page,
			requestUtils,
		} ) => {
			await requestUtils.deleteAllPosts();
			await requestUtils.deleteAllPages();
			await setState( requestUtils, 'connected' );
			await setMigrate( requestUtils, { catalogue: 'down' } );
			await requestUtils.rest( {
				method: 'POST',
				path: '/wp/v2/posts',
				data: {
					title: 'Just words',
					content: 'No players here.',
					status: 'publish',
				},
			} );
			await page.setViewportSize( { width, height } );
			await admin.visitAdminPage( PAGE, QUERY );

			await page.getByRole( 'button', { name: 'Scan posts' } ).click();
			const unreachable = page
				.locator( '.showfm-migrate__problem' )
				.getByText(
					'We couldn’t reach show.fm to list your episodes. Your progress is saved. Try again in a moment.',
					{ exact: true }
				);
			await expect( unreachable ).toBeVisible();
			await expectNoSideScroll( page );

			// The problem and the scan survive a reload; show.fm comes back.
			await setMigrate( requestUtils, { reset: false, catalogue: 'up' } );
			await page.reload();
			await expect( unreachable ).toBeVisible();
			await expect(
				page.getByRole( 'heading', { name: 'Scan paused' } )
			).toBeVisible();
			// The engine waits at least five seconds before asking show.fm again.
			await page.waitForTimeout( 6000 );
			await page.getByRole( 'button', { name: 'Try again' } ).click();

			const empty = page.getByRole( 'heading', {
				name: 'Nothing to migrate.',
			} );
			await expect( empty ).toBeVisible();
			await expect( empty ).toBeFocused();
			await expect(
				page.getByText(
					'We checked 1 published item in Posts and Pages and didn’t find embeds from other podcast hosts.'
				)
			).toBeVisible();
			await expectNoSideScroll( page );
		} );
	} );
}
