/**
 * Playwright config: the `@wordpress/scripts` defaults, pointed at tests/e2e.
 *
 * The tests run on the wp-env tests site (port 8889): `wp-scripts test-playwright` sets
 * WP_BASE_URL to it before this file loads, and the outgoing request guard is on in that
 * site alone. The default below applies only when Playwright is started another way, and
 * the suite stops in its global setup there. PHPUnit runs in `tests-cli`, and the core test
 * installer resets the tests site's tables: after a PHPUnit run, `npx wp-env clean tests`
 * puts the site back for the browser tests.
 */
process.env.WP_BASE_URL ??= 'http://localhost:8888';

const baseConfig = require( '@wordpress/scripts/config/playwright.config.js' );

module.exports = {
	...baseConfig,
	testDir: './tests/e2e',
	// The test site's server asks no other host: see tests/e2e/guard.js.
	globalSetup: require.resolve( './tests/e2e/global-setup.js' ),
	globalTeardown: require.resolve( './tests/e2e/global-teardown.js' ),
	webServer: {
		...baseConfig.webServer,
		command: 'npm run env:start',
	},
};
