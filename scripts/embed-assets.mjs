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
// assets/showfm-embed-third-party-notices.txt holds the licences and notices of the
// third-party code in the bundle: hls.js, the packages compiled into it, Svelte and
// esm-env. 1.8.0 was released before the package's build wrote such a file, so this one
// was written by the package's generator from the v1.8.0 tag and is kept here unchanged.
// Two things are held here: the file is that text, by its SHA-256, and the hls.js version
// it names is the one the hls chunk carries. Neither reads the bundled code for other
// packages: a bump takes the notices for the new release and their hash with it.
const NOTICES_SHA256 =
	'2d95bfdd3b7d111bc5abc3058900f2a98ae6362e9bd70f69af5b32f318d7dc72';
const notices = readFileSync( 'assets/showfm-embed-third-party-notices.txt' );
assert.equal(
	createHash( 'sha256' ).update( notices ).digest( 'hex' ),
	NOTICES_SHA256,
	'assets/showfm-embed-third-party-notices.txt must be the notices text written for this release, unchanged.'
);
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
