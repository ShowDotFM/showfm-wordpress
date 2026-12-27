/**
 * The real show.fm element inside the editor iframe. `v1.js` is enqueued there by
 * `Assets::editor_assets`, so this is the element visitors get.
 */
import { createElement } from '@wordpress/element';
import { PRODUCTION_BOOKING_HOST } from '../booking-link';
import { getSettings } from '../settings';

/** Element attributes each block passes through, as in `Attributes::names()`. */
export const ELEMENT_ATTRIBUTES = {
	player: [
		'id',
		'episode',
		'podcast',
		'theme',
		'accent',
		'size',
		'wave',
		'heading-level',
		'transcript',
		'speaker-photos',
		'mini-player',
		'mini-player-position',
	],
	episodes: [
		'id',
		'podcast',
		'theme',
		'accent',
		'variant',
		'layout',
		'count',
		'season',
		'hide',
		'descriptions',
		'mini-player',
		'mini-player-position',
		'heading-level',
	],
	play: [
		'episode',
		'podcast',
		'theme',
		'accent',
		'variant',
		'size',
		'mini-player',
		'mini-player-position',
	],
	transcript: [ 'episode', 'for', 'height', 'theme', 'accent' ],
	booking: [ 'link', 'theme', 'accent' ],
	'booking-receipt': [ 'theme', 'accent' ],
};

/** The booking elements: they take a booking host, and nothing of the players' API. */
const BOOKING = [ 'booking', 'booking-receipt' ];

/** Height each element reserves before it upgrades, so the editor does not jump. */
const RESERVED = {
	player: ( attributes ) =>
		attributes.size === 'compact' ? '83px' : '252px',
	episodes: () => '240px',
	play: () => '40px',
	transcript: ( attributes ) =>
		`${ ( Number( attributes.height ) || 320 ) + 57 }px`,
	// The booking elements grow with their steps and reserve nothing.
	booking: () => undefined,
	'booking-receipt': () => undefined,
};

/**
 * The attributes the element gets, as strings.
 *
 * @param {string} type       Element type.
 * @param {Object} attributes Block attributes.
 * @return {Object} Element attributes.
 */
export function elementAttributes( type, attributes ) {
	const settings = getSettings();
	const out = {};
	for ( const name of ELEMENT_ATTRIBUTES[ type ] ) {
		const value = attributes[ name ];
		if ( value !== undefined && value !== null && value !== '' ) {
			out[ name ] = String( value );
		}
	}
	if ( BOOKING.includes( type ) ) {
		// The element uses the production booking host unless it is given another.
		if (
			settings.bookingHost &&
			settings.bookingHost !== PRODUCTION_BOOKING_HOST
		) {
			out.host = settings.bookingHost;
		}
		return out;
	}
	out.api = settings.api;
	out.credit = 'off';
	// The WordPress plugin: with credit="off", no show's preview shows "Powered by".
	out.platform = 'wordpress';
	return out;
}

/**
 * @param {Object} props
 * @param {string} props.type       Element type.
 * @param {Object} props.attributes Block attributes.
 */
export default function ElementPreview( { type, attributes } ) {
	return createElement( `showfm-${ type }`, {
		...elementAttributes( type, attributes ),
		className: 'showfm-element',
		style: {
			display: type === 'play' ? 'inline-block' : 'block',
			minHeight: RESERVED[ type ]( attributes ),
		},
	} );
}
