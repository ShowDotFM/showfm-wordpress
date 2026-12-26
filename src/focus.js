/**
 * Keyboard focus when a block's controls are swapped for others.
 *
 * A button that swaps a block's controls goes away with them, and would take focus with it.
 * After such a press, focus goes to the first field or button of what the block now shows,
 * or to the block itself when it shows its preview.
 */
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
 * Puts focus on the first field or button of what the block shows, or on the block when it
 * shows none. While the block is loading and has none yet, the block holds focus, and the
 * control gets it as soon as it is there, unless focus has moved on by then.
 *
 * @param {?HTMLElement} block The block's wrapper.
 * @return {() => void} Stops waiting.
 */
export function moveFocusInto( block ) {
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
		// Focus that has moved on while the block loaded stays where it is.
		const { activeElement, body } = block.ownerDocument;
		if (
			control &&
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
	useEffect(
		() => ( swaps ? moveFocusInto( block.current ) : undefined ),
		[ swaps ]
	);
	const swapped = useCallback( () => setSwaps( ( count ) => count + 1 ), [] );
	return [ block, swapped ];
}
