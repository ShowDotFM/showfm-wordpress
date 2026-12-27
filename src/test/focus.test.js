/**
 * Keyboard focus after a press that swaps a block's controls.
 */
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from '@wordpress/element';
import { moveFocusInto, useSwapFocus } from '../focus';

// What the editor says of the block and of its selection. A block of these tests has no id,
// as outside an editor, unless its test gives it one.
const editor = { clientId: undefined, selected: undefined };
vi.mock( '@wordpress/block-editor', () => ( {
	store: 'core/block-editor',
	useBlockEditContext: () => ( { clientId: editor.clientId } ),
} ) );
vi.mock( '@wordpress/data', async ( original ) => ( {
	...( await original() ),
	useRegistry: () => ( {
		select: () => ( {
			isBlockSelected: ( id ) => editor.selected === id,
		} ),
	} ),
} ) );

/**
 * A block's wrapper with the given markup in it.
 *
 * @param {string} html Markup.
 * @return {HTMLElement} The wrapper, in the document.
 */
function block( html ) {
	const wrapper = document.createElement( 'div' );
	wrapper.tabIndex = 0;
	wrapper.innerHTML = html;
	document.body.replaceChildren( wrapper );
	return wrapper;
}

// What a test put in the page goes with it.
afterEach( () => {
	document.body.replaceChildren();
	editor.clientId = undefined;
	editor.selected = undefined;
} );

describe( 'moveFocusInto', () => {
	it( 'puts focus in the address field', () => {
		const wrapper = block(
			'<form class="showfm-address"><input aria-label="Show address or slug"><button>Continue</button></form><button class="showfm-switch">Choose from your shows</button>'
		);
		moveFocusInto( wrapper );
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();
	} );

	it( 'puts focus in the booking link field', () => {
		const wrapper = block(
			'<form class="showfm-booking-form"><input aria-label="Booking link address"></form>'
		);
		moveFocusInto( wrapper );
		expect( screen.getByLabelText( 'Booking link address' ) ).toHaveFocus();
	} );

	it( 'puts focus in the episode search, not on "Change" before it', () => {
		const wrapper = block(
			'<div class="showfm-picker"><div class="showfm-picker__show"><button>Change</button></div><div class="showfm-picker__filters"><input aria-label="Search episodes"></div></div>'
		);
		moveFocusInto( wrapper );
		expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus();
	} );

	it( 'puts focus on the first of a list of shows or players', () => {
		const wrapper = block(
			'<div class="showfm-shows"><button>The Long Table</button><button>Second Helpings</button></div>'
		);
		moveFocusInto( wrapper );
		expect(
			screen.getByRole( 'button', { name: 'The Long Table' } )
		).toHaveFocus();
	} );

	it( 'puts focus on the first button under a message', () => {
		const wrapper = block(
			'<div class="showfm-state__actions"><button>Check the address</button><button>Use another show</button></div>'
		);
		moveFocusInto( wrapper );
		expect(
			screen.getByRole( 'button', { name: 'Check the address' } )
		).toHaveFocus();
	} );

	it( 'puts focus on the block when it shows its preview', () => {
		const wrapper = block( '<showfm-player></showfm-player>' );
		moveFocusInto( wrapper );
		expect( wrapper ).toHaveFocus();
	} );

	it( 'holds focus on the block while it loads, then gives it to the control', async () => {
		const wrapper = block(
			'<div class="showfm-loading" role="status">Loading show…</div>'
		);
		moveFocusInto( wrapper );
		expect( wrapper ).toHaveFocus();
		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await waitFor( () =>
			expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus()
		);
	} );

	it( 'leaves focus where it went while the block loaded', async () => {
		const wrapper = block( '<div class="showfm-loading"></div>' );
		const outside = document.createElement( 'button' );
		document.body.append( outside );
		moveFocusInto( wrapper );
		outside.focus();
		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await act( () => Promise.resolve() );
		expect( outside ).toHaveFocus();
	} );

	it( 'leaves focus where it went when that is outside the editor’s frame', async () => {
		// The block is in a frame of its own, as in the editor, and the user moves on to
		// a control of the page around it while the block loads.
		const frame = document.createElement( 'iframe' );
		const outside = document.createElement( 'button' );
		document.body.replaceChildren( frame, outside );
		const inFrame = frame.contentDocument;
		const wrapper = inFrame.createElement( 'div' );
		wrapper.tabIndex = 0;
		wrapper.innerHTML = '<div class="showfm-loading"></div>';
		inFrame.body.append( wrapper );
		moveFocusInto( wrapper );
		expect( inFrame.activeElement ).toBe( wrapper );
		outside.focus();

		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await act( () => Promise.resolve() );

		// The frame still names the block as its own focused element. Nothing was moved.
		expect( inFrame.activeElement ).toBe( wrapper );
		expect( outside ).toHaveFocus();
	} );

	it( 'leaves focus alone once the block is no longer the selected one, though the page’s body has focus', async () => {
		// Where the editor's canvas is one editable area, its body has focus while the
		// user writes in a paragraph.
		const wrapper = block( '<div class="showfm-loading"></div>' );
		let selected = true;
		moveFocusInto( wrapper, () => selected );
		expect( wrapper ).toHaveFocus();
		wrapper.blur();
		selected = false;

		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await act( () => Promise.resolve() );

		expect( screen.getByLabelText( 'Search episodes' ) ).not.toHaveFocus();
		expect( document.activeElement ).toBe( document.body );
	} );

	it( 'gives focus to the control from the page’s body while the block is still the selected one', async () => {
		const wrapper = block( '<div class="showfm-loading"></div>' );
		moveFocusInto( wrapper, () => true );
		wrapper.blur();
		expect( document.activeElement ).toBe( document.body );

		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await waitFor( () =>
			expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus()
		);
	} );

	it( 'keeps focus on the block when loading ends in its preview', async () => {
		const wrapper = block( '<div class="showfm-loading"></div>' );
		moveFocusInto( wrapper );
		wrapper.innerHTML = '<showfm-player></showfm-player>';
		await act( () => Promise.resolve() );
		expect( wrapper ).toHaveFocus();
	} );

	it( 'puts focus in a field that is there while a list still loads', () => {
		const wrapper = block(
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div><div class="showfm-loading"></div>'
		);
		moveFocusInto( wrapper );
		expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus();
	} );

	it( 'moves focus once: what the block shows later does not take it back', async () => {
		const wrapper = block(
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div><button>Cancel</button>'
		);
		moveFocusInto( wrapper );
		const cancel = screen.getByRole( 'button', { name: 'Cancel' } );
		cancel.focus();
		wrapper.append( document.createElement( 'p' ) );
		await act( () => Promise.resolve() );
		expect( cancel ).toHaveFocus();
	} );

	it( 'stops waiting when asked to', async () => {
		const wrapper = block( '<div class="showfm-loading"></div>' );
		const outside = document.createElement( 'button' );
		document.body.append( outside );
		const stop = moveFocusInto( wrapper );
		stop();
		outside.focus();
		wrapper.innerHTML =
			'<div class="showfm-picker__filters"><input aria-label="Search episodes"></div>';
		await act( () => Promise.resolve() );
		expect( outside ).toHaveFocus();
	} );

	it( 'does nothing without a block', () => {
		expect( () => moveFocusInto( null )() ).not.toThrow();
	} );
} );

describe( 'useSwapFocus', () => {
	function Block() {
		const [ wrapper, swapped ] = useSwapFocus();
		const [ editing, setEditing ] = useState( false );
		return (
			<div ref={ wrapper } tabIndex={ 0 } data-testid="block">
				{ editing ? (
					<form className="showfm-address">
						<input aria-label="Show address or slug" />
						<button
							type="button"
							onClick={ () => {
								setEditing( false );
								swapped();
							} }
						>
							Continue
						</button>
					</form>
				) : (
					<button
						type="button"
						onClick={ () => {
							setEditing( true );
							swapped();
						} }
					>
						Change show
					</button>
				) }
			</div>
		);
	}

	it( 'leaves focus alone until a press swaps the controls', () => {
		render( <Block /> );
		expect( screen.getByTestId( 'block' ) ).not.toHaveFocus();
		expect(
			screen.getByRole( 'button', { name: 'Change show' } )
		).not.toHaveFocus();
	} );

	it( 'moves focus to what the press brought, each time', () => {
		render( <Block /> );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Change show' } )
		);
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();
		fireEvent.click( screen.getByRole( 'button', { name: 'Continue' } ) );
		expect( screen.getByTestId( 'block' ) ).toHaveFocus();
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Change show' } )
		);
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();
	} );

	// A block that loads after a press, in an editor: the editor's store says which block
	// is selected at the moment the control comes.
	let show;
	function LoadingBlock() {
		const [ wrapper, swapped ] = useSwapFocus();
		const [ shown, setShown ] = useState( 'preview' );
		show = setShown;
		return (
			<div ref={ wrapper } tabIndex={ 0 } data-testid="block">
				{ shown === 'preview' && (
					<button
						type="button"
						onClick={ () => {
							setShown( 'loading' );
							swapped();
						} }
					>
						Change episode
					</button>
				) }
				{ shown === 'loading' && <div className="showfm-loading" /> }
				{ shown === 'picker' && (
					<div className="showfm-picker__filters">
						<input aria-label="Search episodes" />
					</div>
				) }
			</div>
		);
	}

	it( 'leaves focus with a user who went on to write in another block while this one loaded', async () => {
		editor.clientId = 'block-1';
		editor.selected = 'block-1';
		render( <LoadingBlock /> );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Change episode' } )
		);
		expect( screen.getByTestId( 'block' ) ).toHaveFocus();
		// A paragraph is selected, and the page's body has focus, as where the editor's
		// canvas is one editable area.
		editor.selected = 'paragraph-1';
		screen.getByTestId( 'block' ).blur();

		act( () => show( 'picker' ) );
		await act( () => Promise.resolve() );

		expect( screen.getByLabelText( 'Search episodes' ) ).not.toHaveFocus();
		expect( document.activeElement ).toBe( document.body );
	} );

	it( 'gives focus to the control of a block that is still the selected one, from the page’s body', async () => {
		editor.clientId = 'block-1';
		editor.selected = 'block-1';
		render( <LoadingBlock /> );
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Change episode' } )
		);
		screen.getByTestId( 'block' ).blur();

		act( () => show( 'picker' ) );

		await waitFor( () =>
			expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus()
		);
	} );
} );
