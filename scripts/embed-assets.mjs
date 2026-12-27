import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const source = 'node_modules/@showfm/embed/dist/cdn';
const target = 'assets/showfm-embed';
const pkg = JSON.parse(
	readFileSync( 'node_modules/@showfm/embed/package.json' )
);
assert.equal( pkg.version, '1.11.0' );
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
// THIRD-PARTY-NOTICES.txt holds the licences and notices of the third-party code in the
// bundle: hls.js, the packages compiled into it, Svelte and esm-env. From 1.10.0 the
// package's build writes it into dist/cdn, so it is copied with the other files and held
// byte for byte with them below. The script cannot tell whether that text is right for the
// bundle: it does not read the bundled code.
const notices = readFileSync( join( source, 'THIRD-PARTY-NOTICES.txt' ) );
// The hls.js version the notices name is the one the hls chunk carries.
const namedHls = /^={78}\nhls\.js (\d+\.\d+\.\d+)\n/m.exec(
	notices.toString( 'utf8' )
);
assert.ok( namedHls, 'The notices must name hls.js and its version.' );
const hlsChunks = readdirSync( join( source, 'chunks' ) ).filter( ( name ) =>
	/^hls-.+\.js$/.test( name )
);
assert.equal( hlsChunks.length, 1 );
assert.ok(
	readFileSync( join( source, 'chunks', hlsChunks[ 0 ] ), 'utf8' ).includes(
		`="${ namedHls[ 1 ] }"`
	),
	`The notices name hls.js ${ namedHls[ 1 ] }, and the hls chunk does not carry that version.`
);
// What the package declares under dependencies in its package.json. A release that
// declares another package there stops here, so that someone checks the notices name it
// before adding it to this list. This reads that one key and nothing else: not the peer
// dependencies (the package declares one, svelte), not code compiled into a dependency,
// and not the packages the build compiles in.
assert.deepEqual(
	Object.keys( pkg.dependencies ?? {} ),
	[ 'hls.js' ],
	'@showfm/embed declares a package under dependencies that this script does not know. Check that the notices name it, then add it here.'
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
