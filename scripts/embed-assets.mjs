import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const source = 'node_modules/@showfm/embed/dist/cdn';
const target = 'assets/showfm-embed';
const pkg = JSON.parse(
	readFileSync( 'node_modules/@showfm/embed/package.json' )
);
assert.equal( pkg.version, '1.9.1' );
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
// assets/showfm-embed-third-party-notices.txt holds the licences and notices of the
// third-party code in the bundle: hls.js, the packages compiled into it, Svelte and
// esm-env. 1.9.1 was released before the package's build wrote such a file, so this one
// was written by the package's generator from the v1.9.1 tag and is kept here unchanged.
//
// The SHA-256 of that text is recorded here for each package version. There must be an
// entry for the pinned version, and the file must be that text. So a bump stops here
// until someone adds the entry for the new version, with the text the package's generator
// wrote for it. The script cannot tell whether that text is right for the bundle: it does
// not read the bundled code.
const NOTICES_SHA256 = {
	'1.9.1': '8711fdb8eda4064406ead3fd0c97004b57ab1786b470f4f4791dbfc9aef4a146',
};
assert.ok(
	Object.hasOwn( NOTICES_SHA256, pkg.version ),
	`No third-party notices are recorded for @showfm/embed ${ pkg.version }. Take the notices text for that version from the package and add its SHA-256 to NOTICES_SHA256.`
);
const notices = readFileSync( 'assets/showfm-embed-third-party-notices.txt' );
assert.equal(
	createHash( 'sha256' ).update( notices ).digest( 'hex' ),
	NOTICES_SHA256[ pkg.version ],
	`assets/showfm-embed-third-party-notices.txt must be the notices text written for @showfm/embed ${ pkg.version }, unchanged.`
);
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
