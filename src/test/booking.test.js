/**
 * The booking blocks in the editor: the address check, the form's flow, the notices and
 * the preview's attributes.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from '@wordpress/element';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bookingReceiptMetadata from '../../blocks/booking-receipt/block.json';
import bookingMetadata from '../../blocks/booking/block.json';
import shared from '../../tests/fixtures/booking-links.json';
import BookingEdit, { exampleAddress } from '../blocks/booking';
import BookingReceiptEdit from '../blocks/booking-receipt';
import { bookingLinkAddress, PRODUCTION_BOOKING_HOST } from '../booking-link';
import {
	ELEMENT_ATTRIBUTES,
	elementAttributes,
} from '../components/element-preview';
import { getSettings } from '../settings';

vi.mock( '@wordpress/block-editor', () => ( {
	store: 'core/block-editor',
	useBlockEditContext: () => ( {} ),
	useBlockProps: ( props = {} ) => props,
	useSettings: () => [ [ { name: 'Theme', color: '#123456' } ], [] ],
	BlockControls: ( { children } ) => (
		<div data-testid="toolbar">{ children }</div>
	),
	InspectorControls: ( { children } ) => (
		<div data-testid="inspector">{ children }</div>
	),
} ) );

const LINK = 'https://book.show.fm/the-long-table/guest-interview';

/**
 * Text on the screen. WordPress also reads notices and instructions out through hidden
 * live regions, which stay in the page between tests: those are left out.
 *
 * @param {string|RegExp} text What to look for.
 * @return {Element[]} The visible elements with that text.
 */
function shown( text ) {
	return screen
		.queryAllByText( text )
		.filter( ( element ) => ! element.closest( '.a11y-speak-region' ) );
}

function Form( { initial = {}, onSet } ) {
	const [ attributes, setState ] = useState( initial );
	return (
		<BookingEdit
			attributes={ attributes }
			setAttributes={ ( next ) => {
				onSet?.( next );
				setState( ( current ) => ( { ...current, ...next } ) );
			} }
		/>
	);
}

function Thanks( { initial = {}, onSet } ) {
	const [ attributes, setState ] = useState( initial );
	return (
		<BookingReceiptEdit
			attributes={ attributes }
			setAttributes={ ( next ) => {
				onSet?.( next );
				setState( ( current ) => ( { ...current, ...next } ) );
			} }
		/>
	);
}

beforeEach( () => {
	window.showfmEditor = {
		api: 'https://api.show.fm',
		bookingHost: 'https://book.show.fm',
		loadOnClick: false,
	};
} );

afterEach( () => {
	delete window.showfmEditor;
} );

describe( 'booking link address', () => {
	it.each( shared.cases.map( ( c ) => [ c.name, c.typed, c.kept ] ) )(
		'%s',
		( name, typed, kept ) => {
			expect( bookingLinkAddress( typed, PRODUCTION_BOOKING_HOST ) ).toBe(
				kept === null ? null : `https://book.show.fm/${ kept }`
			);
		}
	);

	it( 'holds every shared case', () => {
		expect( shared.cases.length ).toBeGreaterThanOrEqual( 52 );
	} );

	it.each( [
		[ 7 ],
		[ true ],
		[ [ LINK ] ],
		[ null ],
		[ undefined ],
		[ {} ],
	] )( 'keeps nothing that is not text: %j', ( value ) => {
		expect(
			bookingLinkAddress( value, PRODUCTION_BOOKING_HOST )
		).toBeNull();
	} );

	it( 'keeps an address only on the booking host it is given', () => {
		const other = 'https://book.example.test';
		expect(
			bookingLinkAddress(
				'https://book.example.test/the-long-table/guest-interview',
				other
			)
		).toBe( 'https://book.example.test/the-long-table/guest-interview' );
		expect( bookingLinkAddress( LINK, other ) ).toBeNull();
		expect(
			bookingLinkAddress( 'the-long-table/guest-interview', other )
		).toBe( 'https://book.example.test/the-long-table/guest-interview' );
	} );

	it( 'keeps nothing where there is no booking host', () => {
		expect( bookingLinkAddress( LINK, null ) ).toBeNull();
		expect( bookingLinkAddress( LINK, '' ) ).toBeNull();
		expect(
			bookingLinkAddress( 'the-long-table/guest-interview', null )
		).toBeNull();
	} );
} );

describe( 'editor settings', () => {
	it( 'start with the production booking host and load on click off', () => {
		delete window.showfmEditor;
		expect( getSettings().bookingHost ).toBe( 'https://book.show.fm' );
		expect( getSettings().loadOnClick ).toBe( false );
	} );

	it( 'take no booking host from an environment that has none', () => {
		window.showfmEditor = { bookingHost: null };
		expect( getSettings().bookingHost ).toBeNull();
	} );
} );

describe( 'block metadata', () => {
	it( 'lets a page hold the thank-you block once, and the form as often as it likes', () => {
		expect( bookingReceiptMetadata.supports.multiple ).toBe( false );
		expect( bookingMetadata.supports ).not.toHaveProperty( 'multiple' );
	} );

	it( 'names the blocks as a site owner reads them', () => {
		expect( bookingMetadata.name ).toBe( 'showfm/booking' );
		expect( bookingMetadata.title ).toBe( 'show.fm Booking form' );
		expect( bookingReceiptMetadata.name ).toBe( 'showfm/booking-receipt' );
		expect( bookingReceiptMetadata.title ).toBe(
			'show.fm Booking thank-you'
		);
	} );

	it( 'gives the thank-you block no attribute that could hold a guest', () => {
		expect( Object.keys( bookingReceiptMetadata.attributes ) ).toEqual( [
			'theme',
			'accent',
			'lang',
		] );
		expect( Object.keys( bookingMetadata.attributes ) ).toEqual( [
			'link',
			'theme',
			'accent',
			'lang',
		] );
	} );

	it( 'says "thank-you" and "request", never the words a host has not earned yet', () => {
		for ( const metadata of [ bookingMetadata, bookingReceiptMetadata ] ) {
			const read = [
				metadata.title,
				metadata.description,
				...metadata.keywords,
			].join( ' ' );
			expect( read ).not.toMatch( /receipt|confirm/i );
		}
	} );
} );

describe( 'preview attributes', () => {
	it( 'passes the form its link, theme and accent, and nothing of the players', () => {
		expect( ELEMENT_ATTRIBUTES.booking ).toEqual( [
			'link',
			'theme',
			'accent',
		] );
		expect(
			elementAttributes( 'booking', {
				link: LINK,
				theme: 'dark',
				accent: '#5B3DF5',
				episode: 'e',
				podcast: 'p',
				load: 'click',
				host: 'https://example.com',
				api: 'https://example.com',
			} )
		).toEqual( { link: LINK, theme: 'dark', accent: '#5B3DF5' } );
	} );

	it( 'passes the thank-you message nothing but its look', () => {
		expect(
			elementAttributes( 'booking-receipt', {
				link: LINK,
				theme: 'light',
				name: 'Ada',
				email: 'ada@example.com',
				showfm_receipt: 'r_abc',
			} )
		).toEqual( { theme: 'light' } );
	} );

	it( 'names the booking host only when it is not production’s', () => {
		window.showfmEditor = { bookingHost: 'https://book.example.test' };
		expect(
			elementAttributes( 'booking', {
				link: 'https://book.example.test/a/b',
			} )
		).toEqual( {
			link: 'https://book.example.test/a/b',
			host: 'https://book.example.test',
		} );
		expect( elementAttributes( 'booking-receipt', {} ) ).toEqual( {
			host: 'https://book.example.test',
		} );
	} );

	it( 'gives neither element the players’ API, credit or platform', () => {
		for ( const type of [ 'booking', 'booking-receipt' ] ) {
			const attributes = elementAttributes( type, { link: LINK } );
			expect( attributes ).not.toHaveProperty( 'api' );
			expect( attributes ).not.toHaveProperty( 'credit' );
			expect( attributes ).not.toHaveProperty( 'platform' );
			expect( attributes ).not.toHaveProperty( 'host' );
		}
	} );
} );

describe( 'Booking form block', () => {
	it( 'leaves focus where it is when a new block shows its field', () => {
		render( <Form /> );

		expect(
			screen.getByLabelText( 'Booking link address' )
		).not.toHaveFocus();
	} );

	it( 'starts with the address field and saves a good address', () => {
		const onSet = vi.fn();
		const { container } = render( <Form onSet={ onSet } /> );

		const field = screen.getByLabelText( 'Booking link address' );
		expect( field ).toHaveAttribute(
			'placeholder',
			'https://book.show.fm/your-show/your-link'
		);
		expect( container.querySelector( 'showfm-booking' ) ).toBeNull();

		fireEvent.change( field, { target: { value: `  ${ LINK }/?x=1 ` } } );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);

		expect( onSet ).toHaveBeenCalledWith( { link: LINK } );
		const element = container.querySelector( 'showfm-booking' );
		expect( element ).toHaveAttribute( 'link', LINK );
		expect( element ).not.toHaveAttribute( 'host' );
		expect( element ).not.toHaveAttribute( 'load' );
	} );

	it( 'takes the short form and writes it out in full', () => {
		const onSet = vi.fn();
		render( <Form onSet={ onSet } /> );

		fireEvent.change( screen.getByLabelText( 'Booking link address' ), {
			target: { value: 'the-long-table/guest-interview' },
		} );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);

		expect( onSet ).toHaveBeenCalledWith( { link: LINK } );
	} );

	it.each( [
		[ 'https://example.com/the-long-table/guest-interview' ],
		[ 'http://book.show.fm/the-long-table/guest-interview' ],
		[ 'https://book.show.fm/the-long-table' ],
		[ 'https://the-long-table.show.fm/e/sourdough' ],
		[ '' ],
	] )( 'refuses %s, says why and saves nothing', ( typed ) => {
		const onSet = vi.fn();
		const { container } = render( <Form onSet={ onSet } /> );

		fireEvent.change( screen.getByLabelText( 'Booking link address' ), {
			target: { value: typed },
		} );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);

		expect(
			shown(
				'That isn’t a booking link’s address. It looks like https://book.show.fm/your-show/your-link.'
			)
		).toHaveLength( 1 );
		expect( onSet ).not.toHaveBeenCalled();
		expect( container.querySelector( 'showfm-booking' ) ).toBeNull();
		// What was typed is still there to correct.
		expect( screen.getByLabelText( 'Booking link address' ) ).toHaveValue(
			typed
		);
	} );

	it( 'clears the sentence as soon as the address is typed again', () => {
		render( <Form /> );
		const field = screen.getByLabelText( 'Booking link address' );
		fireEvent.change( field, { target: { value: 'nope' } } );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);
		expect( shown( /That isn’t a booking link’s address/ ) ).toHaveLength(
			1
		);

		fireEvent.change( field, { target: { value: 'nope2' } } );

		expect( shown( /That isn’t a booking link’s address/ ) ).toHaveLength(
			0
		);
	} );

	it( 'marks a refused address’s field as wrong, ties the sentence to it and puts focus in it', () => {
		render( <Form /> );
		const field = screen.getByLabelText( 'Booking link address' );
		expect( field ).not.toHaveAttribute( 'aria-invalid' );
		expect( field ).not.toHaveAttribute( 'aria-describedby' );

		fireEvent.change( field, { target: { value: 'nope' } } );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);

		const sentence = shown( /That isn’t a booking link’s address/ )[ 0 ];
		expect( field ).toHaveAttribute( 'aria-invalid', 'true' );
		expect( field ).toHaveAttribute( 'aria-describedby', sentence.id );
		expect( sentence.id ).not.toBe( '' );
		expect( field ).toHaveAccessibleDescription(
			/That isn’t a booking link’s address/
		);
		expect( field ).toHaveFocus();

		fireEvent.change( field, { target: { value: 'nope2' } } );

		expect( field ).not.toHaveAttribute( 'aria-invalid' );
		expect( field ).not.toHaveAttribute( 'aria-describedby' );
	} );

	it( 'says once, politely, that the link is saved', () => {
		render( <Form /> );
		fireEvent.change( screen.getByLabelText( 'Booking link address' ), {
			target: { value: LINK },
		} );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);

		expect(
			document.getElementById( 'a11y-speak-polite' )
		).toHaveTextContent( 'Booking link saved.' );
	} );

	it( 'shows a saved address that is not one as wrong, with the field to fix it', () => {
		const { container } = render(
			<Form initial={ { link: 'https://example.com/a/b' } } />
		);

		expect( screen.getByLabelText( 'Booking link address' ) ).toHaveValue(
			'https://example.com/a/b'
		);
		expect( shown( /That isn’t a booking link’s address/ ) ).toHaveLength(
			1
		);
		expect( container.querySelector( 'showfm-booking' ) ).toBeNull();
	} );

	it( 'previews a saved link, and lets the owner change it or go back', () => {
		const onSet = vi.fn();
		const { container } = render(
			<Form initial={ { link: LINK } } onSet={ onSet } />
		);

		expect( container.querySelector( 'showfm-booking' ) ).toHaveAttribute(
			'link',
			LINK
		);
		expect( screen.getByTestId( 'inspector' ) ).toHaveTextContent( LINK );

		fireEvent.click(
			screen.getAllByRole( 'button', {
				name: 'Change booking link',
			} )[ 0 ]
		);
		expect( screen.getByLabelText( 'Booking link address' ) ).toHaveValue(
			LINK
		);
		// The button that was pressed is gone, so focus is in the field that replaced it.
		expect( screen.getByLabelText( 'Booking link address' ) ).toHaveFocus();
		fireEvent.change( screen.getByLabelText( 'Booking link address' ), {
			target: { value: 'not an address' },
		} );
		fireEvent.click( screen.getByRole( 'button', { name: 'Cancel' } ) );

		expect( container.querySelector( 'showfm-booking' ) ).toHaveAttribute(
			'link',
			LINK
		);
		expect( onSet ).not.toHaveBeenCalled();
	} );

	it( 'sets the theme and the accent, and stores nothing for the defaults', () => {
		const onSet = vi.fn();
		const { container } = render(
			<Form initial={ { link: LINK } } onSet={ onSet } />
		);

		fireEvent.click( screen.getByRole( 'radio', { name: 'Dark' } ) );
		expect( onSet ).toHaveBeenLastCalledWith( { theme: 'dark' } );
		expect( container.querySelector( 'showfm-booking' ) ).toHaveAttribute(
			'theme',
			'dark'
		);

		fireEvent.click(
			screen.getByRole( 'radio', { name: 'Follow visitor' } )
		);
		expect( onSet ).toHaveBeenLastCalledWith( { theme: undefined } );
		expect(
			container.querySelector( 'showfm-booking' )
		).not.toHaveAttribute( 'theme' );
	} );

	it( 'says what a visitor sees while players load only after a click', () => {
		window.showfmEditor.loadOnClick = true;
		const { container } = render( <Form initial={ { link: LINK } } /> );

		expect(
			shown(
				'“Load players only after a visitor clicks” is on for this site. Visitors see a link to the booking page until your consent tool loads show.fm content.'
			)
		).toHaveLength( 1 );
		// The editor still previews the form.
		expect( container.querySelector( 'showfm-booking' ) ).not.toBeNull();
	} );

	it( 'shows no such notice while that setting is off', () => {
		render( <Form initial={ { link: LINK } } /> );
		expect(
			shown( /Load players only after a visitor clicks/ )
		).toHaveLength( 0 );
	} );

	it( 'says booking is not available where the environment has no booking host', () => {
		window.showfmEditor.bookingHost = null;
		const { container } = render( <Form initial={ { link: LINK } } /> );

		expect(
			shown(
				'Booking forms aren’t available in the show.fm environment this site uses.'
			)
		).toHaveLength( 1 );
		expect( screen.queryByLabelText( 'Booking link address' ) ).toBeNull();
		expect( container.querySelector( 'showfm-booking' ) ).toBeNull();
	} );

	it( 'checks the address against the environment’s own booking host', () => {
		window.showfmEditor.bookingHost = 'https://book.example.test';
		const onSet = vi.fn();
		const { container } = render( <Form onSet={ onSet } /> );
		const field = screen.getByLabelText( 'Booking link address' );
		expect( field ).toHaveAttribute(
			'placeholder',
			'https://book.example.test/your-show/your-link'
		);

		fireEvent.change( field, { target: { value: LINK } } );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);
		expect( onSet ).not.toHaveBeenCalled();
		expect(
			shown(
				'That isn’t a booking link’s address. It looks like https://book.example.test/your-show/your-link.'
			)
		).toHaveLength( 1 );

		fireEvent.change( field, {
			target: { value: 'https://book.example.test/a/b' },
		} );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Add booking form' } )
		);
		expect( onSet ).toHaveBeenCalledWith( {
			link: 'https://book.example.test/a/b',
		} );
		expect( container.querySelector( 'showfm-booking' ) ).toHaveAttribute(
			'host',
			'https://book.example.test'
		);
	} );

	it( 'gives an example on the host it is asked about', () => {
		expect( exampleAddress( 'https://book.show.fm' ) ).toBe(
			'https://book.show.fm/your-show/your-link'
		);
	} );
} );

describe( 'Booking thank-you block', () => {
	it( 'previews the element with nothing about a guest', () => {
		const { container } = render( <Thanks /> );

		const element = container.querySelector( 'showfm-booking-receipt' );
		expect( element ).not.toBeNull();
		// Only what the preview itself adds for layout.
		expect(
			element
				.getAttributeNames()
				.filter(
					( name ) => ! /^(class|classname|style)$/.test( name )
				)
		).toEqual( [] );
		expect( screen.getByTestId( 'inspector' ) ).toHaveTextContent(
			'Anyone else sees “Thanks. Your request has been sent.”'
		);
	} );

	it( 'sets its look and nothing else', () => {
		const onSet = vi.fn();
		const { container } = render( <Thanks onSet={ onSet } /> );

		fireEvent.click( screen.getByRole( 'radio', { name: 'Light' } ) );

		expect( onSet ).toHaveBeenCalledWith( { theme: 'light' } );
		expect(
			container.querySelector( 'showfm-booking-receipt' )
		).toHaveAttribute( 'theme', 'light' );
	} );

	it( 'says what a visitor sees while players load only after a click', () => {
		window.showfmEditor.loadOnClick = true;
		render( <Thanks /> );

		expect(
			shown(
				'“Load players only after a visitor clicks” is on for this site. Visitors see “Thanks. Your request has been sent.” until your consent tool loads show.fm content.'
			)
		).toHaveLength( 1 );
	} );

	it( 'says booking is not available where the environment has no booking host', () => {
		window.showfmEditor.bookingHost = null;
		const { container } = render( <Thanks /> );

		expect(
			shown(
				'Booking forms aren’t available in the show.fm environment this site uses.'
			)
		).toHaveLength( 1 );
		expect(
			container.querySelector( 'showfm-booking-receipt' )
		).toBeNull();
	} );
} );
