/**
 * A booking link's address, checked by the server's rules (`Attributes::booking_link()`).
 */

/** The production booking host, which the booking elements use when given no other. */
export const PRODUCTION_BOOKING_HOST = 'https://book.show.fm';

const SLUG = '[a-z0-9-]{1,100}';
const SHORT = new RegExp( `^(${ SLUG })/(${ SLUG })$` );
const PATH = new RegExp( `^/(${ SLUG })/(${ SLUG })/?$` );

/**
 * The address written out in full on the booking host, or null when it is not a booking
 * link's address there.
 *
 * It takes the address of the booking page (https, that host, no port or sign-in part,
 * exactly the show and the link in the path; a trailing slash, a query and a fragment are
 * dropped) and the short form `show/link`.
 *
 * @param {unknown}     value  What was pasted.
 * @param {string|null} origin The booking host's origin, such as https://book.show.fm.
 * @return {string|null} The address, or null.
 */
export function bookingLinkAddress( value, origin ) {
	if ( ! origin || typeof value !== 'string' ) {
		return null;
	}
	const text = value.trim();
	const short = SHORT.exec( text );
	if ( short ) {
		return `${ origin }/${ short[ 1 ] }/${ short[ 2 ] }`;
	}
	if ( text.length > 2048 || ! /^https:\/\/[^\s\\]+$/i.test( text ) ) {
		return null;
	}
	let url;
	try {
		url = new URL( text );
	} catch {
		return null;
	}
	// The path is read from what was typed, as the server reads it: URL would tidy dot
	// segments away before the check.
	const typed = text
		.replace( /^https:\/\/[^/?#]*/i, '' )
		.split( /[?#]/ )[ 0 ];
	const path = PATH.exec( typed );
	if (
		url.protocol !== 'https:' ||
		url.username ||
		url.password ||
		url.port ||
		/^https:\/\/[^/?#]*[@:]/i.test( text ) ||
		`https://${ url.hostname }` !== origin ||
		! path
	) {
		return null;
	}
	return `${ origin }/${ path[ 1 ] }/${ path[ 2 ] }`;
}
