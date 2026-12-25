/**
 * The suite's side of the outgoing request guard (the test plugin `showfm-e2e-guard`, which
 * wp-env keeps on in the tests site): the global setup checks that it is on and refusing,
 * the global teardown reads what the test site's server asked for, and fails the run if a
 * test made it ask any other host. WordPress's own calls to WordPress.org are refused too,
 * and counted apart.
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { request } = require( '@playwright/test' );
const { RequestUtils } = require( '@wordpress/e2e-test-utils-playwright' );

const PLUGIN = 'showfm-e2e-guard/showfm-e2e-guard';
const ROUTE = '/showfm-e2e-guard/v1';

/**
 * Runs `work` with REST access to the test site as the administrator.
 *
 * @param {import('@playwright/test').FullConfig}      config The run's configuration.
 * @param {(requestUtils: Object) => Promise<unknown>} work   Receives the request utilities.
 * @return {Promise<unknown>} What `work` returns.
 */
async function withSite( config, work ) {
	const { storageState, baseURL } = config.projects[ 0 ].use;
	const requestContext = await request.newContext( { baseURL } );
	const requestUtils = new RequestUtils( requestContext, {
		storageStatePath:
			typeof storageState === 'string' ? storageState : undefined,
	} );
	try {
		await requestUtils.setupRest();
		return await work( requestUtils );
	} finally {
		await requestContext.dispose();
	}
}

/**
 * Makes sure the guard is on, empties its list and checks that it refuses.
 *
 * @param {import('@playwright/test').FullConfig} config The run's configuration.
 */
async function start( config ) {
	await withSite( config, async ( requestUtils ) => {
		await requestUtils.rest( {
			method: 'PUT',
			path: `/wp/v2/plugins/${ PLUGIN }`,
			data: { status: 'active' },
		} );
		await requestUtils.rest( {
			method: 'DELETE',
			path: `${ ROUTE }/outgoing`,
		} );
		const probe = await requestUtils.rest( {
			method: 'POST',
			path: `${ ROUTE }/probe`,
		} );
		if ( probe.refused !== true ) {
			throw new Error(
				'The outgoing request guard is on but did not refuse a request to another host.'
			);
		}
	} );
}

/**
 * Reads the guard's list and throws if the test site's server asked any other host during
 * the run. The guard stays on. The whole list is kept in the artifacts folder.
 *
 * @param {import('@playwright/test').FullConfig} config The run's configuration.
 */
async function finish( config ) {
	const { requests } = await withSite( config, async ( requestUtils ) => {
		const list = await requestUtils.rest( {
			method: 'GET',
			path: `${ ROUTE }/outgoing`,
		} );
		await requestUtils.rest( {
			method: 'DELETE',
			path: `${ ROUTE }/outgoing`,
		} );
		return list;
	} );
	const folder =
		process.env.WP_ARTIFACTS_PATH ||
		path.join( process.cwd(), 'artifacts' );
	fs.mkdirSync( folder, { recursive: true } );
	fs.writeFileSync(
		path.join( folder, 'outgoing-requests.json' ),
		JSON.stringify( requests, null, '\t' ) + '\n'
	);
	if ( ! requests.some( ( { what } ) => what === 'probe' ) ) {
		throw new Error(
			'The outgoing request guard’s list has lost the entry the setup made, so it cannot be trusted for this run.'
		);
	}
	const refused = requests.filter( ( { what } ) => what === 'refused' );
	if ( refused.length ) {
		throw new Error(
			`The test site’s server asked another host ${ refused.length } time(s). ` +
				'Each was refused and nothing was sent, but a test must not cause it:\n' +
				refused
					.map(
						( entry ) =>
							`  ${ entry.method } ${ entry.url } (during ${ entry.during }; from ${ entry.from })`
					)
					.join( '\n' )
		);
	}
	const count = ( kind ) =>
		requests.filter( ( { what } ) => what === kind ).length;
	// eslint-disable-next-line no-console
	console.log(
		`Outgoing request guard: no test made the site’s server ask another host. ` +
			`Refused and listed apart: ${ count(
				'wordpress.org'
			) } of WordPress’s own request(s) to WordPress.org. ` +
			`Answered on the site: ${ count(
				'answered'
			) } show.fm API request(s) for made-up shows and episodes.`
	);
}

module.exports = { start, finish };
