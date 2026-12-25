/**
 * Global setup: the `@wordpress/scripts` one (it signs in and saves the session), then the
 * outgoing request guard.
 */
const baseSetup = require( '@wordpress/scripts/config/playwright/global-setup.js' );
const guard = require( './guard' );

module.exports = async function globalSetup( config ) {
	await baseSetup( config );
	await guard.start( config );
};
