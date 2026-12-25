/**
 * Global teardown: fails the run if the test site's server asked any other host.
 */
const guard = require( './guard' );

module.exports = async function globalTeardown( config ) {
	await guard.finish( config );
};
