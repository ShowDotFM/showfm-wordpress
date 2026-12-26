import apiFetch from '@wordpress/api-fetch';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import BookingTab, {
	BOOKING_PATH,
	reportBlocker,
	savedNotice,
} from '../../src/admin/booking-tab';

vi.mock( '@wordpress/api-fetch', () => ( { default: vi.fn() } ) );

const EMPTY = {
	available: true,
	canCreate: true,
	connected: true,
	report: false,
	reportable: false,
	page: null,
};

const PAGE = {
	id: 42,
	title: 'Thank you',
	published: true,
	hasBlock: true,
	url: 'https://example.org/thank-you/',
	editUrl: 'https://example.org/wp-admin/post.php?post=42&action=edit',
};

const WITH_PAGE = { ...EMPTY, reportable: true, page: PAGE };

const REPORT = 'Tell show.fm the address of this page';

describe( 'Booking tab', () => {
	it( 'reads its own route', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );

		await screen.findByRole( 'button', {
			name: 'Create a thank-you page',
		} );
		expect( BOOKING_PATH ).toBe( '/showfm/v1/admin/booking' );
		expect( apiFetch ).toHaveBeenCalledWith( { path: BOOKING_PATH } );
	} );

	it( 'creates the page with a request that carries nothing', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockResolvedValueOnce( { ...WITH_PAGE, created: true } );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		expect( apiFetch ).toHaveBeenLastCalledWith( {
			path: '/showfm/v1/admin/booking/thank-you-page',
			method: 'POST',
			data: undefined,
		} );
		expect(
			await screen.findByText( 'The thank-you page is published.', {
				selector: 'p',
			} )
		).toBeInTheDocument();
		expect(
			screen.getByRole( 'link', { name: /example\.org\/thank-you/ } )
		).toHaveAttribute( 'href', PAGE.url );
		expect(
			screen.getByRole( 'link', { name: 'Edit the page' } )
		).toHaveAttribute( 'href', PAGE.editUrl );
		expect(
			screen.getByText(
				'This page is yours, like any page on your site. It stays if you remove the plugin: put it in the bin if you no longer want it.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
		// Once there is a page, the button that makes one is gone.
		expect(
			screen.queryByRole( 'button', { name: 'Create a thank-you page' } )
		).toBeNull();
	} );

	it( 'puts focus on "Edit the page" once the page is made', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockResolvedValueOnce( { ...WITH_PAGE, created: true } );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		// The button that was pressed is gone: focus is on the link that took its place.
		await waitFor( () =>
			expect(
				screen.getByRole( 'link', { name: 'Edit the page' } )
			).toHaveFocus()
		);
	} );

	it( 'puts focus back on the report switch once its request has ended', async () => {
		apiFetch.mockResolvedValueOnce( WITH_PAGE );
		render( <BookingTab /> );
		const report = await screen.findByRole( 'checkbox', { name: REPORT } );
		let finish;
		apiFetch.mockReturnValueOnce(
			new Promise( ( resolve ) => {
				finish = resolve;
			} )
		);
		await userEvent.click( report );

		// The switch is off while its request runs. A browser takes focus from a control
		// that is switched off; this test does it by hand, as the test page does not.
		expect( report ).toBeDisabled();
		const elsewhere = document.createElement( 'button' );
		document.body.append( elsewhere );
		elsewhere.focus();
		elsewhere.remove();
		expect( report ).not.toHaveFocus();

		finish( { ...WITH_PAGE, report: true } );
		await waitFor( () =>
			expect(
				screen.getByRole( 'checkbox', { name: REPORT } )
			).toHaveFocus()
		);
		expect(
			screen.getByRole( 'checkbox', { name: REPORT } )
		).toBeChecked();
	} );

	it( 'puts focus back on the button when the page couldn’t be made', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockRejectedValueOnce( { code: 'other', message: 'No.' } );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		await waitFor( () =>
			expect(
				screen.getByRole( 'button', {
					name: 'Create a thank-you page',
				} )
			).toHaveFocus()
		);
	} );

	it( 'says so when the site already had its page', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockResolvedValueOnce( { ...WITH_PAGE, created: false } );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		expect(
			await screen.findByText(
				'This site already has its thank-you page.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
	} );

	it( 'shows the server’s own sentence when the page could not be made', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockRejectedValueOnce( {
			code: 'showfm_busy',
			message:
				'The thank-you page is being created. Try again in a moment.',
		} );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		expect(
			await screen.findByText(
				'The thank-you page is being created. Try again in a moment.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
		expect(
			screen.getByRole( 'button', { name: 'Create a thank-you page' } )
		).toBeEnabled();
	} );

	it( 'shows its own sentence for an error that is not the plugin’s', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );
		apiFetch.mockRejectedValueOnce( {
			code: 'rest_cookie_invalid_nonce',
			message: 'Cookie check failed',
		} );

		await userEvent.click(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		);

		expect(
			await screen.findByText(
				'The thank-you page couldn’t be created. Try again.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
		expect(
			screen.queryByText( 'Cookie check failed', { selector: 'p' } )
		).toBeNull();
	} );

	it( 'cannot be pressed by someone who cannot publish pages', async () => {
		apiFetch.mockResolvedValueOnce( { ...EMPTY, canCreate: false } );
		render( <BookingTab /> );

		expect(
			await screen.findByRole( 'button', {
				name: 'Create a thank-you page',
			} )
		).toBeDisabled();
		expect(
			screen.getByText( 'Your account can’t publish pages on this site.' )
		).toBeInTheDocument();
	} );

	it( 'keeps the report switch off and locked until there is a page', async () => {
		apiFetch.mockResolvedValueOnce( EMPTY );
		render( <BookingTab /> );

		const report = await screen.findByRole( 'checkbox', { name: REPORT } );
		expect( report ).not.toBeChecked();
		expect( report ).toBeDisabled();
		expect(
			screen.getByText( 'Create the thank-you page first.' )
		).toBeInTheDocument();
	} );

	it( 'turns the report on and off with a boolean and nothing else', async () => {
		apiFetch.mockResolvedValueOnce( WITH_PAGE );
		render( <BookingTab /> );
		const report = await screen.findByRole( 'checkbox', { name: REPORT } );
		expect( report ).not.toBeChecked();
		expect( report ).toBeEnabled();

		apiFetch.mockResolvedValueOnce( { ...WITH_PAGE, report: true } );
		await userEvent.click( report );

		expect( apiFetch ).toHaveBeenLastCalledWith( {
			path: '/showfm/v1/admin/booking/report',
			method: 'POST',
			data: { report: true },
		} );
		await waitFor( () =>
			expect(
				screen.getByRole( 'checkbox', { name: REPORT } )
			).toBeChecked()
		);
		expect(
			screen.getByText(
				'Saved. show.fm is told the page’s address within a few minutes on most sites, and at the latest with this site’s daily report.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();

		apiFetch.mockResolvedValueOnce( WITH_PAGE );
		await userEvent.click(
			screen.getByRole( 'checkbox', { name: REPORT } )
		);

		expect( apiFetch ).toHaveBeenLastCalledWith( {
			path: '/showfm/v1/admin/booking/report',
			method: 'POST',
			data: { report: false },
		} );
		expect(
			await screen.findByText(
				'Saved. show.fm is told that the address is no longer shared within a few minutes on most sites, and at the latest with this site’s daily report.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
	} );

	it( 'says when show.fm hears of the choice, and only on a connected site', () => {
		expect( savedNotice( { connected: true, report: true } ) ).toBe(
			'Saved. show.fm is told the page’s address within a few minutes on most sites, and at the latest with this site’s daily report.'
		);
		expect( savedNotice( { connected: true, report: false } ) ).toBe(
			'Saved. show.fm is told that the address is no longer shared within a few minutes on most sites, and at the latest with this site’s daily report.'
		);
		for ( const report of [ true, false ] ) {
			expect( savedNotice( { connected: false, report } ) ).toBe(
				'Settings saved.'
			);
		}
	} );

	it.each( [
		[
			'the site is not connected',
			{ ...WITH_PAGE, connected: false },
			'Connect this site to show.fm on the Connection tab first.',
		],
		[
			'the page is not published',
			{
				...WITH_PAGE,
				reportable: false,
				page: { ...PAGE, published: false },
			},
			'The page isn’t published, so its address isn’t sent.',
		],
		[
			'the page’s address is not an https address on the site',
			{ ...WITH_PAGE, reportable: false },
			'The page’s address isn’t an https address on this site, so it isn’t sent.',
		],
		[
			'there is no page and the site is not connected',
			{ ...EMPTY, connected: false },
			'Create the thank-you page first.',
		],
	] )(
		'keeps the report switch off and locked while %s',
		async ( name, view, reason ) => {
			apiFetch.mockResolvedValueOnce( view );
			render( <BookingTab /> );

			const report = await screen.findByRole( 'checkbox', {
				name: REPORT,
			} );
			expect( report ).not.toBeChecked();
			expect( report ).toBeDisabled();
			expect( screen.getByText( reason ) ).toBeInTheDocument();

			// A press does nothing: no request beyond the one that read the tab.
			await userEvent.click( report );
			expect( apiFetch ).toHaveBeenCalledTimes( 1 );
		}
	);

	it( 'leaves the report switch live once nothing stands in its way', async () => {
		apiFetch.mockResolvedValueOnce( WITH_PAGE );
		render( <BookingTab /> );

		const report = await screen.findByRole( 'checkbox', { name: REPORT } );
		expect( report ).not.toBeChecked();
		expect( report ).toBeEnabled();
	} );

	it( 'can always be turned off, even when the address is not being sent', async () => {
		apiFetch.mockResolvedValueOnce( {
			...WITH_PAGE,
			report: true,
			reportable: false,
			page: { ...PAGE, published: false },
		} );
		render( <BookingTab /> );

		const report = await screen.findByRole( 'checkbox', { name: REPORT } );
		expect( report ).toBeChecked();
		expect( report ).toBeEnabled();
		expect(
			screen.getByText(
				'The page isn’t published, so its address isn’t sent.'
			)
		).toBeInTheDocument();
		expect( screen.getByText( /not published/ ) ).toBeInTheDocument();
	} );

	it( 'warns when the page no longer holds the block', async () => {
		apiFetch.mockResolvedValueOnce( {
			...WITH_PAGE,
			page: { ...PAGE, hasBlock: false },
		} );
		render( <BookingTab /> );

		expect(
			await screen.findByText(
				'This page no longer has the show.fm Booking thank-you block. Add it back, or guests won’t be thanked there.',
				{ selector: '.components-notice__content' }
			)
		).toBeInTheDocument();
	} );

	it( 'says why the address cannot be reported', () => {
		expect( reportBlocker( EMPTY ) ).toBe(
			'Create the thank-you page first.'
		);
		expect( reportBlocker( { ...WITH_PAGE, connected: false } ) ).toBe(
			'Connect this site to show.fm on the Connection tab first.'
		);
		expect(
			reportBlocker( {
				...WITH_PAGE,
				page: { ...PAGE, published: false },
			} )
		).toBe( 'The page isn’t published, so its address isn’t sent.' );
		expect( reportBlocker( { ...WITH_PAGE, reportable: false } ) ).toBe(
			'The page’s address isn’t an https address on this site, so it isn’t sent.'
		);
		expect( reportBlocker( WITH_PAGE ) ).toBeNull();
	} );

	it( 'offers nothing where booking is not available', async () => {
		apiFetch.mockResolvedValueOnce( { ...EMPTY, available: false } );
		render( <BookingTab /> );

		expect(
			await screen.findByText(
				'Booking forms aren’t available in the show.fm environment this site uses.'
			)
		).toBeInTheDocument();
		expect(
			screen.queryByRole( 'button', { name: 'Create a thank-you page' } )
		).toBeNull();
		expect( screen.queryByRole( 'checkbox', { name: REPORT } ) ).toBeNull();
	} );

	it( 'says so when its data cannot be loaded', async () => {
		apiFetch.mockRejectedValueOnce( new Error( 'offline' ) );
		render( <BookingTab /> );

		expect(
			await screen.findByText(
				'The booking settings couldn’t be loaded. Reload the page to try again.',
				{ selector: 'p' }
			)
		).toBeInTheDocument();
	} );

	it( 'says "thank-you" and "request", never the words a host has not earned yet', async () => {
		apiFetch.mockResolvedValueOnce( WITH_PAGE );
		const { container } = render( <BookingTab /> );
		await screen.findByRole( 'checkbox', { name: REPORT } );

		expect( container.textContent ).not.toMatch( /receipt|confirm/i );
	} );
} );
