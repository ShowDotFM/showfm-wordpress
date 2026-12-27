/**
 * Keyboard focus when a block's controls are swapped for others.
 *
 * A button that swaps a block's controls goes away with them, and would take focus with it.
 * After such a press, focus goes to the first field or button of what the block now shows,
 * or to the block itself when it shows its preview.
 */
import {
	store as blockEditorStore,
	useBlockEditContext,
} from '@wordpress/block-editor';
import { useRegistry } from '@wordpress/data';
import { useCallback, useEffect, useRef, useState } from '@wordpress/element';

// What a swap brings, in the order a block shows it: the address field, the episode search,
// a list of shows or players, the buttons under a message.
const CONTROLS = [
	'.showfm-address input',
	'.showfm-booking-form input',
	'.showfm-picker__filters input',
	'.showfm-shows button',
	'.showfm-state__actions button',
	'.showfm-state__actions a',
	'.showfm-state__message button',
].join( ', ' );

// Shown while the block waits for show.fm.
const BUSY = '.showfm-loading';

// How long to wait for the controls, in milliseconds.
const WAIT = 10000;

/**
 * Whether focus is in this document, or has left it for the page around it. A block in the
 * editor is in a frame of its own: when the user moves on to the sidebar, the frame goes on
 * naming the element that last had focus in it.
 *
 * @param {Document} doc The document of a block.
 * @return {boolean} False when the document is a frame's and focus is outside that frame.
 */
export function focusIsIn( doc ) {
	const frame = doc.defaultView?.frameElement;
	return ! frame || frame.ownerDocument.activeElement === frame;
}

/**
 * For a block's edit component: a function that says whether the block is still the one
 * selected in the editor, at the moment it is called.
 *
 * Where the editor's canvas is one editable area, the page's body has focus while the user
 * writes in a paragraph, as it has after a button was pressed and then went away. Where
 * focus is cannot tell the two apart; the selection can. The editor's store is asked, which
 * is where the selection is kept: what the block's wrapper shows of it is drawn afterwards.
 *
 * @return {() => boolean} True for the selected block, and outside an editor.
 */
export function useIsSelected() {
	const { clientId } = useBlockEditContext();
	const registry = useRegistry();
	return useCallback(
		() =>
			! clientId ||
			!! registry.select( blockEditorStore ).isBlockSelected( clientId ),
		[ clientId, registry ]
	);
}

/**
 * Puts focus on the first field or button of what the block shows, or on the block when it
 * shows none. While the block is loading and has none yet, the block holds focus, and the
 * control gets it as soon as it is there, unless the user has moved on by then.
 *
 * @param {?HTMLElement}  block      The block's wrapper.
 * @param {() => boolean} isSelected Whether the block is still the selected one.
 * @return {() => void} Stops waiting.
 */
export function moveFocusInto( block, isSelected = () => true ) {
	if ( ! block ) {
		return () => {};
	}
	const first = block.querySelector( CONTROLS );
	if ( first || ! block.querySelector( BUSY ) ) {
		( first || block ).focus();
		return () => {};
	}
	block.focus();
	const { MutationObserver, setTimeout, clearTimeout } =
		block.ownerDocument.defaultView;
	let timer = 0;
	const observer = new MutationObserver( () => {
		const control = block.querySelector( CONTROLS );
		if ( ! control && block.querySelector( BUSY ) ) {
			return;
		}
		stop();
		// A user who has moved on while the block loaded keeps focus: on another control
		// of this document, outside the editor's frame, or in the text of another block.
		const { activeElement, body } = block.ownerDocument;
		if (
			control &&
			isSelected() &&
			focusIsIn( block.ownerDocument ) &&
			( ! activeElement ||
				activeElement === body ||
				activeElement === block )
		) {
			control.focus();
		}
	} );
	function stop() {
		observer.disconnect();
		clearTimeout( timer );
	}
	timer = setTimeout( stop, WAIT );
	observer.observe( block, { childList: true, subtree: true } );
	return stop;
}

/**
 * For a block's edit component: a ref for the block's wrapper, and a function to call from
 * every handler that swaps the block's controls.
 *
 * @return {[Object, () => void]} The ref and the function.
 */
export function useSwapFocus() {
	const block = useRef();
	const [ swaps, setSwaps ] = useState( 0 );
	const isSelected = useRef();
	isSelected.current = useIsSelected();
	useEffect(
		() =>
			swaps
				? moveFocusInto( block.current, () => isSelected.current() )
				: undefined,
		[ swaps ]
	);
	const swapped = useCallback( () => setSwaps( ( count ) => count + 1 ), [] );
	return [ block, swapped ];
}
