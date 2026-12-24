import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const source = 'node_modules/@showfm/embed/dist/cdn';
const target = 'assets/showfm-embed';
const pkg = JSON.parse(
	readFileSync( 'node_modules/@showfm/embed/package.json' )
);
assert.equal( pkg.version, '1.8.0' );
assert.equal(
	JSON.parse( readFileSync( 'package.json' ) ).devDependencies[
		'@showfm/embed'
	],
	pkg.version
);
function hashes( root, path = '' ) {
	return readdirSync( join( root, path ), { withFileTypes: true } )
		.sort( ( a, b ) => a.name.localeCompare( b.name ) )
		.flatMap( ( entry ) => {
			const file = join( path, entry.name );
			return entry.isDirectory()
				? hashes( root, file )
				: [
						[
							file,
							createHash( 'sha256' )
								.update( readFileSync( join( root, file ) ) )
								.digest( 'hex' ),
						],
					];
		} );
}
// hls.js is the package's one runtime dependency, built into chunks/hls-*.js. Its notice
// and the Apache License 2.0 ship in assets/showfm-embed-hls-license.txt. A release with
// another dependency stops here until that one's licence ships too.
assert.deepEqual( Object.keys( pkg.dependencies ?? {} ), [ 'hls.js' ] );
const hlsLicence = readFileSync(
	'assets/showfm-embed-hls-license.txt',
	'utf8'
);
assert.ok(
	hlsLicence.includes(
		readFileSync( 'node_modules/hls.js/LICENSE', 'utf8' ).trim()
	),
	'assets/showfm-embed-hls-license.txt must hold the LICENSE file of hls.js unchanged.'
);
assert.ok(
	/^ +Apache License\n +Version 2\.0, January 2004$/m.test( hlsLicence ) &&
		hlsLicence.includes( 'END OF TERMS AND CONDITIONS' ),
	'assets/showfm-embed-hls-license.txt must hold the Apache License 2.0 in full.'
);
if ( ! process.argv.includes( '--check' ) ) {
	rmSync( target, { recursive: true, force: true } );
	cpSync( source, target, { recursive: true } );
	cpSync(
		'node_modules/@showfm/embed/LICENSE',
		'assets/showfm-embed-license.txt'
	);
}
assert.deepEqual( hashes( target ), hashes( source ) );
process.stdout.write(
	`Verified @showfm/embed ${ pkg.version }: SHA-256 matches for every CDN file.\n`
);
