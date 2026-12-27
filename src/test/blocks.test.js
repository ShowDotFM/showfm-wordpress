/**
 * The block flow (show, episode, preview and states), the inspectors, and the post panel.
 */
import {
	act,
	fireEvent,
	render,
	screen,
	waitFor,
} from '@testing-library/react';
import { useState } from '@wordpress/element';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { request } from '../api';
import { PlayerInspector } from '../blocks/player';
import { PlayInspector } from '../blocks/play';
import { EpisodesInspector } from '../blocks/episodes';
import TranscriptEdit from '../blocks/transcript';
import ShowfmBlockEdit from '../components/block-edit';
import SyncPanel from '../sidebar/panel';

vi.mock( '../api', () => ( {
	request: vi.fn(),
	forget: vi.fn(),
	editorPath: ( route, args = {} ) =>
		`/showfm/v1/editor/${ route }?${ new URLSearchParams(
			Object.entries( args ).filter( ( [ , v ] ) => v )
		) }`,
} ) );

vi.mock( '@wordpress/block-editor', () => ( {
	store: 'core/block-editor',
	useBlockEditContext: () => ( {} ),
	useBlockProps: ( props = {} ) => props,
	useSettings: () => [ [ { name: 'Theme', color: '#123456' } ], [] ],
	BlockControls: ( { children } ) => (
		<div data-testid="toolbar">{ children }</div>
	),
	InspectorControls: ( { children } ) => (
		<div data-testid="inspector">{ children }</div>
	),
} ) );

vi.mock( '@wordpress/server-side-render', () => ( {
	default: ( { block } ) => <div data-testid="last-saved">{ block }</div>,
} ) );

const followable = [];
const updateBlockAttributes = vi.fn();
vi.mock( '@wordpress/data', async ( original ) => ( {
	...( await original() ),
	useSelect: ( callback ) =>
		callback( () => ( {
			getBlocksByName: () => followable.map( ( b ) => b.clientId ),
			getBlock: ( id ) => followable.find( ( b ) => b.clientId === id ),
			getBlocks: () => followable,
		} ) ),
	useDispatch: () => ( { updateBlockAttributes } ),
} ) );

const SHOW = {
	id: '33333333-3333-4333-8333-333333333333',
	title: 'The Long Table',
	listen: 'https://the-long-table.show.fm',
	artwork: 'https://m.cdn.media/art.jpg',
	hosting: 'showfm',
};
const EPISODE = {
	id: '22222222-2222-4222-8222-222222222222',
	title: 'Sourdough',
	season: 2,
	number: 4,
	date: '2026-09-24T09:00:00+00:00',
	duration: 3120,
	listen: 'https://the-long-table.show.fm/e/sourdough',
	audio: 'https://m.cdn.media/sourdough.mp3',
	podcast: { id: SHOW.id, title: SHOW.title },
};

/**
 * Answers editor routes from a table.
 *
 * @param {Object} answers Route to answer.
 */
function answer( answers ) {
	request.mockImplementation( ( route ) =>
		Promise.resolve( answers[ route ] || { state: 'error' } )
	);
}

function Harness( { initial = {}, onSet, ...props } ) {
	const [ attributes, setState ] = useState( initial );
	return (
		<ShowfmBlockEdit
			type="player"
			name="showfm/player"
			label="show.fm Player"
			needsEpisode
			headingControl
			attributes={ attributes }
			setAttributes={ ( next ) => {
				onSet?.( next );
				setState( ( current ) => ( { ...current, ...next } ) );
			} }
			renderInspector={ () => <p>inspector</p> }
			{ ...props }
		/>
	);
}

beforeEach( () => {
	request.mockReset();
	request.mockResolvedValue( { state: 'error' } );
	followable.length = 0;
	updateBlockAttributes.mockReset();
	window.showfmEditor = {
		connected: true,
		privateData: true,
		api: 'https://api.show.fm',
	};
} );

afterEach( () => {
	delete window.showfmEditor;
} );

describe( 'block flow', () => {
	it( 'goes from show to episode to the real element, and writes the snapshot', async () => {
		answer( {
			shows: { state: 'ok', connected: true, shows: [ SHOW ] },
			show: { state: 'ok', show: SHOW },
			episodes: { state: 'ok', episodes: [ EPISODE ] },
			episode: { state: 'ok', episode: EPISODE },
		} );
		const onSet = vi.fn();
		const { container } = render( <Harness onSet={ onSet } /> );
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Sourdough/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		await waitFor( () =>
			expect( onSet ).toHaveBeenLastCalledWith( {
				snapshot: {
					title: 'Sourdough',
					listenUrl: 'https://the-long-table.show.fm/e/sourdough',
					audioUrl: 'https://m.cdn.media/sourdough.mp3',
				},
			} )
		);
		expect( onSet ).toHaveBeenCalledWith(
			expect.objectContaining( { episode: EPISODE.id, podcast: SHOW.id } )
		);
		const element = await waitFor( () => {
			const found = container.querySelector( 'showfm-player' );
			expect( found ).not.toBeNull();
			return found;
		} );
		expect( element.getAttribute( 'episode' ) ).toBe( EPISODE.id );
		expect( element.getAttribute( 'api' ) ).toBe( 'https://api.show.fm' );
		expect( element.getAttribute( 'credit' ) ).toBe( 'off' );
		expect(
			screen.getByRole( 'button', { name: 'Change episode' } )
		).toBeInTheDocument();
		expect( screen.getByText( 'inspector' ) ).toBeInTheDocument();
	} );

	it( 'stores no snapshot for a scheduled episode', async () => {
		const scheduled = {
			...EPISODE,
			id: '66666666-6666-4666-8666-666666666666',
			title: 'Bread and butter pudding',
			scheduled: true,
			date: '2030-10-14T09:00:00+00:00',
		};
		answer( {
			show: { state: 'ok', show: SHOW },
			episodes: { state: 'ok', keyed: true, episodes: [ scheduled ] },
			episode: { state: 'scheduled', episode: scheduled },
		} );
		const onSet = vi.fn();
		render( <Harness initial={ { podcast: SHOW.id } } onSet={ onSet } /> );
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Bread and butter/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		expect( onSet ).toHaveBeenCalledWith( {
			episode: scheduled.id,
			podcast: SHOW.id,
			snapshot: {},
		} );
		expect(
			await screen.findByText( /Goes live on 14 October/ )
		).toBeInTheDocument();
		expect(
			onSet.mock.calls.every(
				( [ next ] ) => ! next.snapshot || ! next.snapshot.title
			)
		).toBe( true );
	} );

	it( 'stores the show for Latest episode', async () => {
		answer( {
			show: { state: 'ok', show: SHOW },
			episodes: { state: 'ok', episodes: [ EPISODE ] },
		} );
		const onSet = vi.fn();
		render( <Harness initial={ { podcast: SHOW.id } } onSet={ onSet } /> );
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Latest episode/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		expect( onSet ).toHaveBeenCalledWith( {
			episode: undefined,
			podcast: SHOW.id,
			snapshot: {
				title: 'The Long Table',
				listenUrl: 'https://the-long-table.show.fm',
			},
		} );
	} );

	it( 'shows loading, then each state for a saved episode', async () => {
		let resolve;
		request.mockImplementation(
			() => new Promise( ( done ) => ( resolve = done ) )
		);
		const saved = {
			episode: EPISODE.id,
			podcast: SHOW.id,
			snapshot: { title: 'Sourdough' },
		};
		render( <Harness initial={ saved } /> );
		expect( screen.getByText( 'Loading episode…' ) ).toBeInTheDocument();
		resolve( { state: 'deleted' } );
		expect(
			await screen.findByText( 'No longer available on show.fm.' )
		).toBeInTheDocument();
	} );

	it( 'shows a scheduled episode with its date, dimmed', async () => {
		answer( {
			episode: {
				state: 'scheduled',
				episode: {
					...EPISODE,
					title: 'Bread and butter pudding',
					date: '2030-10-14T09:00:00+00:00',
					scheduled: true,
				},
			},
		} );
		render(
			<Harness
				initial={ {
					episode: EPISODE.id,
					podcast: SHOW.id,
					snapshot: { title: 'x' },
				} }
			/>
		);
		expect(
			await screen.findByText( /Goes live on 14 October/ )
		).toBeInTheDocument();
		expect(
			screen.getByText( 'Bread and butter pudding' )
		).toBeInTheDocument();
	} );

	it( 'falls back to the last saved copy when show.fm cannot be reached', async () => {
		answer( { episode: { state: 'error' } } );
		render(
			<Harness
				initial={ {
					episode: EPISODE.id,
					podcast: SHOW.id,
					snapshot: { title: 'x' },
				} }
			/>
		);
		expect( await screen.findByTestId( 'last-saved' ) ).toHaveTextContent(
			'showfm/player'
		);
		expect( screen.getByRole( 'status' ) ).toHaveTextContent(
			'Couldn’t reach show.fm. Showing the last saved copy.'
		);
		answer( { episode: { state: 'ok', episode: EPISODE } } );
		fireEvent.click( screen.getByRole( 'button', { name: 'Try again' } ) );
		await waitFor( () =>
			expect( screen.queryByTestId( 'last-saved' ) ).toBeNull()
		);
	} );

	it( 'shows the heading level only when the title is a heading', async () => {
		answer( { episode: { state: 'ok', episode: EPISODE } } );
		const saved = {
			episode: EPISODE.id,
			podcast: SHOW.id,
			snapshot: { title: 'x' },
		};
		const { unmount } = render( <Harness initial={ saved } /> );
		await screen.findByRole( 'button', { name: 'Change episode' } );
		expect(
			screen.queryByRole( 'button', { name: 'Change level' } )
		).toBeNull();
		unmount();
		render( <Harness initial={ { ...saved, 'heading-level': '2' } } /> );
		expect(
			await screen.findByRole( 'button', { name: 'Change level' } )
		).toBeInTheDocument();
	} );
} );

describe( 'inspectors', () => {
	it( 'Player: size, theme, accent, waveform, transcript, mini-player and heading', () => {
		const set = vi.fn();
		const { rerender } = render(
			<PlayerInspector
				attributes={ {} }
				setAttributes={ set }
				data={ { episode: EPISODE } }
				startPicking={ vi.fn() }
				blocks={ [
					{
						clientId: 'h',
						name: 'core/heading',
						attributes: { level: 2 },
					},
					{ clientId: 'me', name: 'showfm/player', attributes: {} },
				] }
				clientId="me"
			/>
		);
		expect( screen.getByText( 'Sourdough' ) ).toBeInTheDocument();
		expect(
			screen.getByText( /^The Long Table · S2 · E4 · .+ · 52 min$/ )
		).toBeInTheDocument();
		fireEvent.click( screen.getByRole( 'radio', { name: 'Compact' } ) );
		expect( set ).toHaveBeenCalledWith( { size: 'compact' } );
		fireEvent.click( screen.getByRole( 'radio', { name: 'Dark' } ) );
		expect( set ).toHaveBeenCalledWith( { theme: 'dark' } );
		fireEvent.click( screen.getByLabelText( 'Waveform' ) );
		expect( set ).toHaveBeenCalledWith( { wave: 'false' } );
		fireEvent.click( screen.getByLabelText( 'Transcript' ) );
		expect( set ).toHaveBeenCalledWith( { transcript: 'on' } );
		fireEvent.click(
			screen.getByLabelText( 'Show the title as a heading' )
		);
		expect( set ).toHaveBeenCalledWith( { 'heading-level': '3' } );
		fireEvent.click( screen.getByRole( 'option', { name: /Theme/ } ) );
		expect( set ).toHaveBeenCalledWith( { accent: '#123456' } );
		// The mini-player is off by default, and its corner shows only when it is on.
		expect( screen.getByLabelText( 'Mini-player' ) ).not.toBeChecked();
		expect(
			screen.queryByRole( 'radio', { name: 'Left' } )
		).not.toBeInTheDocument();
		fireEvent.click( screen.getByLabelText( 'Mini-player' ) );
		expect( set ).toHaveBeenCalledWith( { 'mini-player': 'on' } );
		rerender(
			<PlayerInspector
				attributes={ { 'mini-player': 'on' } }
				setAttributes={ set }
				data={ { episode: EPISODE } }
				startPicking={ vi.fn() }
				blocks={ [] }
				clientId="me"
			/>
		);
		expect( screen.getByLabelText( 'Mini-player' ) ).toBeChecked();
		expect( screen.getByRole( 'radio', { name: 'Right' } ) ).toBeChecked();
		fireEvent.click( screen.getByRole( 'radio', { name: 'Left' } ) );
		expect( set ).toHaveBeenCalledWith( {
			'mini-player-position': 'left',
		} );
		rerender(
			<PlayerInspector
				attributes={ {
					'mini-player': 'on',
					'mini-player-position': 'left',
				} }
				setAttributes={ set }
				data={ { episode: EPISODE } }
				startPicking={ vi.fn() }
				blocks={ [] }
				clientId="me"
			/>
		);
		fireEvent.click( screen.getByRole( 'radio', { name: 'Right' } ) );
		expect( set ).toHaveBeenLastCalledWith( {
			'mini-player-position': undefined,
		} );
		fireEvent.click( screen.getByLabelText( 'Mini-player' ) );
		expect( set ).toHaveBeenLastCalledWith( { 'mini-player': undefined } );
	} );

	it.each( [
		[ 'on', true ],
		[ 'open', true ],
		[ 'reader', true ],
		[ 'off', false ],
		[ undefined, false ],
	] )(
		'Player: the Transcript switch for transcript=%s is on: %s',
		( transcript, on ) => {
			const set = vi.fn();
			render(
				<PlayerInspector
					attributes={ { transcript } }
					setAttributes={ set }
					data={ { episode: EPISODE } }
					startPicking={ vi.fn() }
					blocks={ [] }
					clientId="me"
				/>
			);
			const control = screen.getByLabelText( 'Transcript' );
			expect( control.checked ).toBe( on );
			fireEvent.click( control );
			expect( set ).toHaveBeenCalledWith( {
				transcript: on ? undefined : 'on',
			} );
		}
	);

	it( 'Play button: variant, size and the mini-player warning', () => {
		const set = vi.fn();
		const { rerender } = render(
			<PlayInspector
				attributes={ {} }
				setAttributes={ set }
				data={ {} }
				startPicking={ vi.fn() }
			/>
		);
		expect( screen.getByLabelText( 'Mini-player' ) ).toBeChecked();
		expect(
			screen.queryByText( 'Visitors can only play and pause.' )
		).toBeNull();
		fireEvent.click( screen.getByRole( 'radio', { name: 'Left' } ) );
		expect( set ).toHaveBeenCalledWith( {
			'mini-player-position': 'left',
		} );
		fireEvent.click( screen.getByRole( 'radio', { name: 'Text link' } ) );
		expect( set ).toHaveBeenCalledWith( { variant: 'link' } );
		fireEvent.click( screen.getByRole( 'radio', { name: 'Large' } ) );
		expect( set ).toHaveBeenCalledWith( { size: 'lg' } );
		fireEvent.click( screen.getByLabelText( 'Mini-player' ) );
		expect( set ).toHaveBeenCalledWith( { 'mini-player': 'off' } );
		rerender(
			<PlayInspector
				attributes={ { 'mini-player': 'off' } }
				setAttributes={ set }
				data={ {} }
				startPicking={ vi.fn() }
			/>
		);
		expect(
			screen.getAllByText( 'Visitors can only play and pause.' ).length
		).toBeGreaterThan( 0 );
		expect(
			screen.queryByRole( 'radio', { name: 'Left' } )
		).not.toBeInTheDocument();
	} );

	it( 'Episode list: count, season, hidden types, style, layout, descriptions and mini-player', () => {
		const set = vi.fn();
		render(
			<EpisodesInspector
				attributes={ { hide: 'trailer' } }
				setAttributes={ set }
				data={ { show: { ...SHOW, episodes: 8 } } }
				changeShow={ vi.fn() }
				seasons={ [ 2, 1 ] }
			/>
		);
		expect(
			screen.getByText( 'the-long-table.show.fm · 8 episodes' )
		).toBeInTheDocument();
		expect( screen.getByLabelText( 'Hide trailers' ) ).toBeChecked();
		fireEvent.click( screen.getByLabelText( 'Hide bonus episodes' ) );
		expect( set ).toHaveBeenCalledWith( { hide: 'trailer,bonus' } );
		fireEvent.change( screen.getByRole( 'combobox', { name: 'Season' } ), {
			target: { value: '2' },
		} );
		expect( set ).toHaveBeenCalledWith( { season: '2' } );
		fireEvent.change(
			screen.getByRole( 'spinbutton', { name: 'Number of episodes' } ),
			{ target: { value: '3' } }
		);
		expect( set ).toHaveBeenCalledWith( { count: '3' } );
		fireEvent.click( screen.getByRole( 'radio', { name: 'Minimal' } ) );
		expect( set ).toHaveBeenCalledWith( { variant: 'minimal' } );
		fireEvent.click( screen.getByRole( 'radio', { name: 'Grid' } ) );
		expect( set ).toHaveBeenCalledWith( { layout: 'grid' } );
		fireEvent.click( screen.getByLabelText( 'Show descriptions' ) );
		expect( set ).toHaveBeenCalledWith( { descriptions: 'off' } );
		expect(
			screen.queryByRole( 'radio', { name: 'Left' } )
		).not.toBeInTheDocument();
		fireEvent.click( screen.getByLabelText( 'Mini-player' ) );
		expect( set ).toHaveBeenCalledWith( { 'mini-player': 'on' } );
	} );
} );

describe( 'Transcript', () => {
	function renderTranscript( attributes, set = vi.fn() ) {
		render(
			<TranscriptEdit attributes={ attributes } setAttributes={ set } />
		);
		return set;
	}

	it( 'follows a Player on the page and gives it a unique id', () => {
		followable.push(
			{
				clientId: 'aaaaaaaa-1',
				name: 'showfm/player',
				attributes: {
					id: 'dup',
					episode: EPISODE.id,
					snapshot: { title: 'Sourdough' },
				},
			},
			{
				clientId: 'bbbbbbbb-2',
				name: 'showfm/player',
				attributes: { id: 'dup', episode: 'other' },
			}
		);
		const set = renderTranscript( {} );
		fireEvent.click( screen.getByRole( 'button', { name: 'Sourdough' } ) );
		expect( updateBlockAttributes ).toHaveBeenCalledWith( 'aaaaaaaa-1', {
			id: 'showfm-player-aaaaaaaa',
		} );
		expect( set ).toHaveBeenCalledWith( {
			for: 'showfm-player-aaaaaaaa',
			episode: EPISODE.id,
			podcast: undefined,
			snapshot: {},
		} );
	} );

	it( 'previews the transcript element following the player, with height', async () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'p1', episode: EPISODE.id },
		} );
		answer( {
			episode: {
				state: 'ok',
				episode: { ...EPISODE, transcript: true },
			},
		} );
		const set = vi.fn();
		const { container } = render(
			<TranscriptEdit
				attributes={ { for: 'p1', episode: EPISODE.id, height: '400' } }
				setAttributes={ set }
			/>
		);
		await waitFor( () =>
			expect(
				container.querySelector( 'showfm-transcript' )
			).not.toBeNull()
		);
		const element = container.querySelector( 'showfm-transcript' );
		expect( element.getAttribute( 'for' ) ).toBe( 'p1' );
		expect( element.getAttribute( 'height' ) ).toBe( '400' );
		expect(
			screen.getByRole( 'button', { name: 'Change player' } )
		).toBeInTheDocument();
		fireEvent.change( screen.getByRole( 'combobox', { name: 'Player' } ), {
			target: { value: '' },
		} );
		expect( set ).toHaveBeenCalledWith( { for: undefined } );
	} );

	it( 'says when the followed episode has no transcript', async () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'p1', episode: EPISODE.id },
		} );
		answer( {
			episode: {
				state: 'ok',
				episode: { ...EPISODE, transcript: false },
			},
		} );
		const { container } = render(
			<TranscriptEdit
				attributes={ { for: 'p1', episode: EPISODE.id } }
				setAttributes={ vi.fn() }
			/>
		);
		expect(
			await screen.findByText(
				'There’s no transcript for this episode yet, so visitors won’t see this block.'
			)
		).toBeInTheDocument();
		expect( container.querySelector( 'showfm-transcript' ) ).toBeNull();
	} );

	/**
	 * A Transcript whose attributes are kept, as the editor keeps them.
	 *
	 * @param {Object}                 props
	 * @param {Object}                 props.initial Attributes to start with.
	 * @param {(next: Object) => void} props.onSet   Told what the block sets.
	 * @param {Object}                 props.editor  Given `undoTo`, which puts earlier attributes back
	 *                                               as the editor's Undo does.
	 */
	function KeptTranscript( { initial, onSet, editor } ) {
		const [ attributes, setState ] = useState( initial );
		if ( editor ) {
			editor.undoTo = setState;
		}
		return (
			<TranscriptEdit
				attributes={ attributes }
				setAttributes={ ( next ) => {
					onSet?.( next );
					setState( ( current ) => ( { ...current, ...next } ) );
				} }
			/>
		);
	}

	const playerSelect = () =>
		screen.getByRole( 'combobox', { name: 'Player' } );

	it( 'keeps the sidebar’s "Player" select, and focus on it, to and from "This episode only"', async () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'showfm-p1', episode: EPISODE.id },
		} );
		answer( {
			episode: {
				state: 'ok',
				episode: { ...EPISODE, transcript: true },
			},
		} );
		const { container } = render(
			<KeptTranscript
				initial={ { for: 'showfm-p1', episode: EPISODE.id } }
			/>
		);
		const select = playerSelect();
		const block = container.firstChild;
		select.focus();

		fireEvent.change( select, { target: { value: '' } } );
		await waitFor( () =>
			expect(
				screen.getByRole( 'button', { name: 'Change episode' } )
			).toBeInTheDocument()
		);
		expect( playerSelect() ).toBe( select );
		expect( select ).toHaveValue( '' );
		expect( select ).toHaveFocus();
		expect( container.firstChild ).toBe( block );

		fireEvent.change( select, { target: { value: 'aaaaaaaa-1' } } );
		await waitFor( () =>
			expect(
				screen.getByRole( 'button', { name: 'Change player' } )
			).toBeInTheDocument()
		);
		expect( playerSelect() ).toBe( select );
		expect( select ).toHaveValue( 'aaaaaaaa-1' );
		expect( select ).toHaveFocus();
		expect( container.firstChild ).toBe( block );
	} );

	it( 'keeps the select, and focus on it, when it goes to "Whatever plays on the page"', () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: {
				id: 'showfm-p1',
				podcast: SHOW.id,
				snapshot: { title: 'The Long Table' },
			},
		} );
		render( <KeptTranscript initial={ { for: 'showfm-p1' } } /> );
		const select = playerSelect();
		select.focus();

		fireEvent.change( select, { target: { value: '' } } );
		// The list of players is back in the block, and the select is still in the sidebar.
		expect(
			screen.getByRole( 'button', { name: 'The Long Table' } )
		).toBeInTheDocument();
		expect( playerSelect() ).toBe( select );
		expect( select ).toHaveFocus();

		fireEvent.change( select, { target: { value: 'aaaaaaaa-1' } } );
		expect( playerSelect() ).toBe( select );
		expect( select ).toHaveValue( 'aaaaaaaa-1' );
		expect( select ).toHaveFocus();
	} );

	it( 'asks show.fm about a followed episode once, not twice', async () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'showfm-p1', episode: EPISODE.id },
		} );
		answer( {
			episode: {
				state: 'ok',
				episode: { ...EPISODE, transcript: true },
			},
		} );
		const { container } = render(
			<KeptTranscript
				initial={ { for: 'showfm-p1', episode: EPISODE.id } }
			/>
		);
		await waitFor( () =>
			expect(
				container.querySelector( 'showfm-transcript' )
			).not.toBeNull()
		);
		expect( request ).toHaveBeenCalledTimes( 1 );
	} );

	it( '"Change player" brings the list of players back, with focus on the first and a spoken line', async () => {
		followable.push(
			{
				clientId: 'aaaaaaaa-1',
				name: 'showfm/player',
				attributes: {
					id: 'showfm-p1',
					episode: EPISODE.id,
					snapshot: { title: 'Sourdough' },
				},
			},
			{
				clientId: 'bbbbbbbb-2',
				name: 'showfm/player',
				attributes: {
					id: 'showfm-p2',
					snapshot: { title: 'The Long Table' },
				},
			}
		);
		answer( {
			episode: {
				state: 'ok',
				episode: { ...EPISODE, transcript: true },
			},
		} );
		render(
			<KeptTranscript
				initial={ { for: 'showfm-p1', episode: EPISODE.id } }
			/>
		);

		fireEvent.click(
			screen.getByRole( 'button', { name: 'Change player' } )
		);

		const first = await screen.findByRole( 'button', {
			name: 'Sourdough',
		} );
		expect(
			screen.getByRole( 'button', { name: 'The Long Table' } )
		).toBeInTheDocument();
		expect(
			screen.queryByRole( 'button', { name: 'Change episode' } )
		).toBeNull();
		expect( first ).toHaveFocus();
		expect(
			document.getElementById( 'a11y-speak-polite' )
		).toHaveTextContent( 'Choose the player this transcript follows.' );
		// The select says the same: no player is followed.
		expect( playerSelect() ).toHaveValue( '' );
	} );

	it( '"Change player" after the followed player was taken away brings what there is to choose', async () => {
		const { unmount } = render(
			<KeptTranscript initial={ { for: 'gone', episode: EPISODE.id } } />
		);
		fireEvent.click(
			screen.getAllByRole( 'button', { name: 'Change player' } )[ 0 ]
		);
		// No player on the page: the transcript keeps the episode it has.
		expect(
			await screen.findByRole( 'button', { name: 'Change episode' } )
		).toBeInTheDocument();
		expect( screen.queryByLabelText( 'Show address or slug' ) ).toBeNull();
		unmount();

		followable.push( {
			clientId: 'bbbbbbbb-2',
			name: 'showfm/player',
			attributes: {
				id: 'showfm-p2',
				snapshot: { title: 'The Long Table' },
			},
		} );
		render(
			<KeptTranscript initial={ { for: 'gone', episode: EPISODE.id } } />
		);
		fireEvent.click(
			screen.getAllByRole( 'button', { name: 'Change player' } )[ 0 ]
		);
		expect(
			screen.getByRole( 'button', { name: 'The Long Table' } )
		).toHaveFocus();
	} );

	// A Player with one episode, a Player set to the latest episode, and an Episode list.
	const PLAYERS = [
		{
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: {
				id: 'showfm-p1',
				episode: EPISODE.id,
				snapshot: { title: 'Sourdough' },
			},
		},
		{
			clientId: 'bbbbbbbb-2',
			name: 'showfm/player',
			attributes: {
				id: 'showfm-p2',
				podcast: SHOW.id,
				snapshot: { title: 'Supper Club' },
			},
		},
		{
			clientId: 'cccccccc-3',
			name: 'showfm/episodes',
			attributes: { id: 'showfm-l1', podcast: SHOW.id },
		},
	];
	const OWN = {
		shows: { state: 'ok', connected: true, shows: [ SHOW ] },
		show: { state: 'ok', show: SHOW },
		episodes: { state: 'ok', episodes: [ EPISODE ] },
		episode: { state: 'ok', episode: { ...EPISODE, transcript: true } },
	};

	/**
	 * Chooses an episode of the transcript's own, from the list of players.
	 */
	async function chooseOwnEpisode() {
		fireEvent.click(
			screen.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
		);
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Sourdough/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		await screen.findByRole( 'button', { name: 'Change episode' } );
	}

	/**
	 * Changes the select's value, and holds it to staying where it is: the same element,
	 * with focus, beside the "Size" panel.
	 *
	 * @param {HTMLSelectElement} select The "Player" select.
	 * @param {string}            value  The value to choose.
	 */
	async function choose( select, value ) {
		fireEvent.change( select, { target: { value } } );
		// What the change started (an effect, an answer from show.fm) ends first.
		await act( async () => {} );
		expect( playerSelect() ).toBe( select );
		expect( select ).toHaveValue( value );
		expect( select ).toHaveFocus();
		expect(
			screen.getByRole( 'button', { name: 'Size' } )
		).toBeInTheDocument();
	}

	it.each( [
		[ 'an Episode list', 2, 'Episode list 1' ],
		[ 'a Player set to the latest episode', 1, 'Supper Club' ],
	] )(
		'keeps the select when an own episode was chosen in this visit, then %s is followed and left',
		async ( _, index, label ) => {
			followable.push( PLAYERS[ index ] );
			answer( OWN );
			render( <KeptTranscript initial={ {} } /> );
			await chooseOwnEpisode();
			const select = playerSelect();
			select.focus();

			await choose( select, PLAYERS[ index ].clientId );
			await choose( select, '' );

			// The block asks which player to follow. It is not a block that was never set up.
			expect(
				screen.getByRole( 'button', { name: label } )
			).toBeInTheDocument();
			expect( select.options[ 0 ] ).toHaveTextContent(
				'Whatever plays on the page'
			);
			expect(
				screen.queryByLabelText( 'Show address or slug' )
			).toBeNull();
			expect( screen.queryByText( 'The Long Table' ) ).toBeNull();
		}
	);

	// Every change from one value of the select to another, once each: the four values are
	// "no player" and the three kinds of block, and the walk comes back to where it began.
	const WALK = [ 0, 1, 2, 3, 1, 3, 2, 1, 0, 2, 0, 3 ];

	it.each( [
		[ 'a new block', {}, 0 ],
		[
			'a followed Player with one episode',
			{ for: 'showfm-p1', episode: EPISODE.id },
			1,
		],
		[
			'a followed Player set to the latest episode',
			{ for: 'showfm-p2' },
			2,
		],
		[ 'a followed Episode list', { for: 'showfm-l1' }, 3 ],
		[
			'an own episode saved in an earlier visit',
			{
				episode: EPISODE.id,
				podcast: SHOW.id,
				snapshot: { title: 'Sourdough' },
			},
			0,
		],
		[ 'an own episode chosen in this visit', null, 0 ],
	] )(
		'keeps the select, and focus on it, through every change of its value from %s',
		async ( _, initial, start ) => {
			followable.push( ...PLAYERS );
			answer( OWN );
			render( <KeptTranscript initial={ initial || {} } /> );
			if ( ! initial ) {
				await chooseOwnEpisode();
			}
			const values = [
				'',
				...PLAYERS.map( ( block ) => block.clientId ),
			];
			const select = playerSelect();
			expect( select ).toHaveValue( values[ start ] );
			select.focus();

			const from = WALK.indexOf( start );
			const pairs = new Set();
			let last = start;
			for ( let step = 1; step <= WALK.length; step++ ) {
				const next = WALK[ ( from + step ) % WALK.length ];
				pairs.add( `${ last }>${ next }` );
				last = next;
				await choose( select, values[ next ] );
			}
			expect( pairs.size ).toBe( 12 );
		}
	);

	it( 'forgets an episode list that was cancelled, once the transcript follows a player', async () => {
		answer( OWN );
		const { rerender } = render( <KeptTranscript initial={ {} } /> );
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		await screen.findByLabelText( 'Search episodes' );
		fireEvent.click( screen.getByRole( 'button', { name: 'Cancel' } ) );

		// A Player is added to the page, and the block lists it.
		followable.push( PLAYERS[ 0 ] );
		rerender( <KeptTranscript initial={ {} } /> );
		const select = playerSelect();
		select.focus();

		await choose( select, PLAYERS[ 0 ].clientId );
		await choose( select, '' );
		expect(
			screen.getByRole( 'button', { name: 'Change episode' } )
		).toBeInTheDocument();
		expect( screen.queryByLabelText( 'Search episodes' ) ).toBeNull();
	} );

	it.each( [
		[ 'the episode list', false ],
		[ 'the list of shows', true ],
	] )(
		'forgets %s left open when an undo brings the followed player back',
		async ( _, shows ) => {
			followable.push( PLAYERS[ 0 ] );
			answer( OWN );
			const editor = {};
			const following = { for: 'showfm-p1', episode: EPISODE.id };
			render(
				<KeptTranscript initial={ following } editor={ editor } />
			);
			let select = playerSelect();
			select.focus();
			await choose( select, '' );
			fireEvent.click(
				screen.getByRole( 'button', { name: 'Change episode' } )
			);
			await screen.findByLabelText( 'Search episodes' );
			if ( shows ) {
				fireEvent.click(
					screen.getByRole( 'button', { name: 'Change' } )
				);
				await screen.findByText( 'The Long Table' );
			}

			act( () => editor.undoTo( following ) );
			select = playerSelect();
			select.focus();
			await choose( select, '' );

			expect(
				screen.getByRole( 'button', { name: 'Change episode' } )
			).toBeInTheDocument();
			expect( screen.queryByLabelText( 'Search episodes' ) ).toBeNull();
			expect( screen.queryByText( 'The Long Table' ) ).toBeNull();
		}
	);

	it( 'forgets the choice of an own episode when an undo brings the followed player back', async () => {
		followable.push( PLAYERS[ 1 ] );
		answer( OWN );
		const editor = {};
		const following = { for: 'showfm-p2' };
		render( <KeptTranscript initial={ following } editor={ editor } /> );
		fireEvent.click(
			screen.getAllByRole( 'button', { name: 'Change player' } )[ 0 ]
		);
		await chooseOwnEpisode();

		act( () => editor.undoTo( following ) );
		const select = playerSelect();
		select.focus();
		await choose( select, '' );

		expect(
			screen.getByRole( 'button', { name: 'Supper Club' } )
		).toBeInTheDocument();
	} );

	it( 'ignores an answer about the own episode that comes after the transcript follows a player', async () => {
		followable.push( PLAYERS[ 1 ] );
		const late = [];
		request.mockImplementation( ( route ) =>
			route === 'episode'
				? new Promise( ( resolve ) => late.push( resolve ) )
				: Promise.resolve( OWN[ route ] )
		);
		const onSet = vi.fn();
		render( <KeptTranscript initial={ {} } onSet={ onSet } /> );
		await chooseOwnEpisode();
		const select = playerSelect();
		select.focus();
		await choose( select, PLAYERS[ 1 ].clientId );
		expect( late.length ).toBeGreaterThan( 0 );
		const before = onSet.mock.calls.length;

		await act( async () => {
			late.forEach( ( resolve ) => resolve( OWN.episode ) );
		} );

		expect( onSet.mock.calls.slice( before ) ).toEqual( [] );
	} );

	// A transcript saved in an earlier visit with an episode of its own.
	const SAVED = {
		episode: EPISODE.id,
		podcast: SHOW.id,
		snapshot: { title: 'Sourdough' },
	};

	/**
	 * Chooses another show for a transcript that has an episode of its own.
	 */
	async function changeShow() {
		fireEvent.click(
			await screen.findByRole( 'button', { name: 'Change episode' } )
		);
		await screen.findByLabelText( 'Search episodes' );
		fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
	}

	it( 'brings the chosen show’s episodes when a transcript saved with an own episode changes show, and says so', async () => {
		followable.push( PLAYERS[ 0 ] );
		answer( OWN );
		render( <KeptTranscript initial={ SAVED } /> );

		await changeShow();

		// What is read out says what is shown: the show's episodes, not the players.
		expect(
			await screen.findByLabelText( 'Search episodes' )
		).toBeInTheDocument();
		expect(
			document.getElementById( 'a11y-speak-polite' )
		).toHaveTextContent(
			'Show set to The Long Table. Choose an episode next.'
		);
		expect(
			screen.queryByText( 'Choose the player this transcript follows.' )
		).toBeNull();
		expect(
			screen.queryByRole( 'button', { name: 'Sourdough' } )
		).toBeNull();
	} );

	it( 'keeps the select in the sidebar while the episode list is open, as the way back to a player', async () => {
		followable.push( PLAYERS[ 0 ], PLAYERS[ 1 ] );
		answer( OWN );
		render( <KeptTranscript initial={ SAVED } /> );
		const select = playerSelect();
		await changeShow();
		await screen.findByLabelText( 'Search episodes' );
		expect( playerSelect() ).toBe( select );
		select.focus();

		// A player from the select takes the episode list's place.
		await choose( select, PLAYERS[ 1 ].clientId );
		expect( screen.queryByLabelText( 'Search episodes' ) ).toBeNull();
		// And from there to no player: the block lists the players.
		await choose( select, '' );
		expect(
			screen.getByRole( 'button', { name: 'Supper Club' } )
		).toBeInTheDocument();
	} );

	it( 'keeps the select in the sidebar while the address form is open', async () => {
		window.showfmEditor = { connected: false };
		followable.push( PLAYERS[ 0 ] );
		render( <KeptTranscript initial={ {} } /> );
		const select = playerSelect();

		fireEvent.click(
			screen.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
		);
		expect(
			screen.getByLabelText( 'Show address or slug' )
		).toBeInTheDocument();
		expect( playerSelect() ).toBe( select );
		select.focus();

		await choose( select, PLAYERS[ 0 ].clientId );
		expect( screen.queryByLabelText( 'Show address or slug' ) ).toBeNull();
	} );

	it( 'keeps the followed player’s episode', () => {
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'p1', episode: 'new-episode' },
		} );
		const set = renderTranscript( { for: 'p1', episode: 'old-episode' } );
		expect( set ).toHaveBeenCalledWith( { episode: 'new-episode' } );
	} );

	it( 'says when the followed player is gone', () => {
		renderTranscript( { for: 'gone', episode: EPISODE.id } );
		expect(
			screen.getAllByText(
				'The player this transcript followed is no longer on the page.'
			).length
		).toBeGreaterThan( 0 );
	} );
} );

describe( 'keyboard focus after a press that swaps the controls', () => {
	const ANSWERS = {
		shows: { state: 'ok', connected: true, shows: [ SHOW ] },
		show: { state: 'ok', show: SHOW },
		episodes: { state: 'ok', episodes: [ EPISODE ] },
		episode: { state: 'ok', episode: EPISODE },
	};

	it( 'goes from the list of shows to the episode search, back to the list, and to the address field', async () => {
		answer( ANSWERS );
		render( <Harness /> );

		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		await waitFor( () =>
			expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus()
		);

		fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
		await waitFor( () =>
			expect(
				screen.getByText( 'The Long Table' ).closest( 'button' )
			).toHaveFocus()
		);

		fireEvent.click(
			screen.getByRole( 'button', {
				name: 'Use the address of another public show',
			} )
		);
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();

		fireEvent.click(
			screen.getByRole( 'button', { name: 'Choose from your shows' } )
		);
		await waitFor( () =>
			expect(
				screen.getByText( 'The Long Table' ).closest( 'button' )
			).toHaveFocus()
		);
	} );

	it( 'goes to the episode search from "Change episode"', async () => {
		answer( ANSWERS );
		render(
			<Harness
				initial={ {
					episode: EPISODE.id,
					podcast: SHOW.id,
					snapshot: { title: 'Sourdough' },
				} }
			/>
		);

		fireEvent.click(
			await screen.findByRole( 'button', { name: 'Change episode' } )
		);
		await waitFor( () =>
			expect( screen.getByLabelText( 'Search episodes' ) ).toHaveFocus()
		);
	} );

	it( 'goes to the address field from a message’s "Check the address"', async () => {
		window.showfmEditor = { connected: false };
		answer( { show: { state: 'not_found' } } );
		render(
			<Harness
				needsEpisode={ false }
				initial={ { podcast: 'nobody', snapshot: {} } }
			/>
		);

		fireEvent.click(
			await screen.findByRole( 'button', { name: 'Check the address' } )
		);
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();
	} );

	it( 'says once, politely, what each press did', async () => {
		answer( ANSWERS );
		const { unmount } = render( <Harness /> );
		const said = () => document.getElementById( 'a11y-speak-polite' );

		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		expect( said() ).toHaveTextContent(
			'Show set to The Long Table. Choose an episode next.'
		);

		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Sourdough/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		expect( said() ).toHaveTextContent( 'Episode set to Sourdough.' );
		unmount();

		// A block that takes a show and no episode.
		render( <Harness needsEpisode={ false } /> );
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		expect( said() ).toHaveTextContent( 'Show set to The Long Table.' );
		expect( said() ).not.toHaveTextContent( 'Choose an episode' );
	} );

	it( 'says so for the latest episode', async () => {
		answer( ANSWERS );
		render( <Harness /> );

		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Latest episode/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		expect(
			document.getElementById( 'a11y-speak-polite' )
		).toHaveTextContent( 'Set to the latest episode of The Long Table.' );
	} );

	it( 'takes no focus for a block that was only added', async () => {
		answer( ANSWERS );
		render( <Harness /> );

		const show = ( await screen.findByText( 'The Long Table' ) ).closest(
			'button'
		);
		expect( show ).not.toHaveFocus();
	} );

	it( 'Transcript: goes to the address field from "Show one episode’s transcript instead"', () => {
		window.showfmEditor = { connected: false };
		followable.push( {
			clientId: 'aaaaaaaa-1',
			name: 'showfm/player',
			attributes: { id: 'p1', snapshot: { title: 'The Long Table' } },
		} );
		render(
			<TranscriptEdit attributes={ {} } setAttributes={ vi.fn() } />
		);

		fireEvent.click(
			screen.getByRole( 'button', {
				name: 'Show one episode’s transcript instead',
			} )
		);
		expect( screen.getByLabelText( 'Show address or slug' ) ).toHaveFocus();
	} );
} );

describe( 'post panel', () => {
	const options = [
		{ value: 'e-knives', label: 'Knives', meta: 'S2 · E2 · 20 Aug 2026' },
		{ value: 'e-sourdough', label: 'Sourdough', meta: 'S2 · E4' },
	];

	it( 'shows the status, the episode and Open in show.fm', () => {
		const onChange = vi.fn();
		render(
			<SyncPanel
				sync={ { synced: true, state: 'synced', edited: true } }
				episodeId="e-sourdough"
				options={ options }
				appUrl="https://my.show.fm/p/x/e/sourdough"
				onChange={ onChange }
			/>
		);
		expect(
			screen.getByText(
				'Edited here, so show.fm now only updates the date and status.'
			)
		).toBeInTheDocument();
		expect(
			screen.getByRole( 'combobox', { name: 'Episode for this post' } )
		).toHaveValue( 'Sourdough' );
		expect(
			screen.getByRole( 'link', { name: /Open in show.fm/ } )
		).toHaveAttribute( 'href', 'https://my.show.fm/p/x/e/sourdough' );
		const input = screen.getByRole( 'combobox', {
			name: 'Episode for this post',
		} );
		fireEvent.focus( input );
		fireEvent.change( input, { target: { value: 'kni' } } );
		fireEvent.click( screen.getByRole( 'option', { name: /Knives/ } ) );
		expect( onChange ).toHaveBeenCalledWith( 'e-knives' );
	} );

	it( 'asks for another episode once the episode was deleted', () => {
		render(
			<SyncPanel
				sync={ { synced: true, state: 'deleted' } }
				episodeId="e-sourdough"
				options={ options }
				appUrl="https://my.show.fm/p/x/e/sourdough"
				onChange={ vi.fn() }
			/>
		);
		expect(
			screen.getByText( 'The episode was deleted on show.fm.' )
		).toBeInTheDocument();
		expect(
			screen.getByRole( 'combobox', { name: 'Episode for this post' } )
		).toHaveValue( '' );
		expect( screen.queryByRole( 'link' ) ).toBeNull();
	} );
} );

describe( 'what show.fm says about a chosen episode, when it comes after the block has moved on', () => {
	const OTHER = {
		...SHOW,
		id: '44444444-4444-4444-8444-444444444444',
		title: 'Second Helpings',
		listen: 'https://second-helpings.show.fm',
	};
	// The episode as the list of episodes has it, without its addresses, and as show.fm
	// answers about it alone, with them.
	const LISTED = { ...EPISODE, listen: undefined, audio: undefined };
	const FULL = {
		title: 'Sourdough',
		listenUrl: 'https://the-long-table.show.fm/e/sourdough',
		audioUrl: 'https://m.cdn.media/sourdough.mp3',
	};
	const PLAYER = {
		clientId: 'bbbbbbbb-2',
		name: 'showfm/player',
		attributes: {
			id: 'showfm-p2',
			podcast: SHOW.id,
			snapshot: { title: 'Supper Club' },
		},
	};

	/**
	 * A Player or a Transcript whose attributes are kept, as the editor keeps them.
	 *
	 * @param {Object}                 props
	 * @param {boolean}                props.transcript Whether the block is a Transcript.
	 * @param {Object}                 props.editor     Given `attributes`, and `undoTo`, which puts
	 *                                                  earlier attributes back as the editor's Undo
	 *                                                  and Redo do.
	 * @param {(next: Object) => void} props.onSet      Told what the block sets.
	 */
	function Kept( { transcript, editor, onSet } ) {
		const [ attributes, setState ] = useState( {} );
		editor.attributes = attributes;
		editor.undoTo = setState;
		const setAttributes = ( next ) => {
			onSet( next );
			setState( ( current ) => ( { ...current, ...next } ) );
		};
		return transcript ? (
			<TranscriptEdit
				attributes={ attributes }
				setAttributes={ setAttributes }
			/>
		) : (
			<ShowfmBlockEdit
				type="player"
				name="showfm/player"
				label="show.fm Player"
				needsEpisode
				attributes={ attributes }
				setAttributes={ setAttributes }
			/>
		);
	}

	/**
	 * Holds every answer about one episode until the function it returns is called.
	 *
	 * @return {() => Promise<void>} Lets the answers come.
	 */
	function holdEpisode() {
		const late = [];
		request.mockImplementation( ( route, args = {} ) => {
			if ( route === 'episode' ) {
				return new Promise( ( resolve ) => late.push( resolve ) );
			}
			if ( route === 'shows' ) {
				return Promise.resolve( {
					state: 'ok',
					connected: true,
					shows: [ SHOW, OTHER ],
				} );
			}
			if ( route === 'show' ) {
				return Promise.resolve( {
					state: 'ok',
					show: args.ref === OTHER.id ? OTHER : SHOW,
				} );
			}
			return Promise.resolve( { state: 'ok', episodes: [ LISTED ] } );
		} );
		return () =>
			act( async () => {
				expect( late.length ).toBeGreaterThan( 0 );
				late.splice( 0 ).forEach( ( resolve ) =>
					resolve( {
						state: 'ok',
						episode: { ...EPISODE, transcript: true },
					} )
				);
			} );
	}

	/**
	 * Chooses the show and its episode.
	 *
	 * @param {Object} editor The editor's side of `Kept`.
	 * @return {Promise<Object[]>} The attributes before the episode was chosen, and after.
	 */
	async function chooseEpisode( editor ) {
		fireEvent.click( await screen.findByText( 'The Long Table' ) );
		const before = editor.attributes;
		fireEvent.click(
			await screen.findByRole( 'radio', { name: /Sourdough/ } )
		);
		fireEvent.click(
			screen.getByRole( 'button', { name: 'Use this episode' } )
		);
		expect( editor.attributes ).toEqual( {
			episode: EPISODE.id,
			podcast: SHOW.id,
			snapshot: { title: 'Sourdough' },
		} );
		return [ before, editor.attributes ];
	}

	const BLOCKS = [
		[ 'Player', false ],
		[ 'Transcript', true ],
	];

	it.each( BLOCKS )(
		'%s: writes nothing when the choice was undone before the answer came, and keeps the episode list and focus in its search',
		async ( _, transcript ) => {
			const editor = {};
			const onSet = vi.fn();
			const letGo = holdEpisode();
			render(
				<Kept
					transcript={ transcript }
					editor={ editor }
					onSet={ onSet }
				/>
			);
			const [ before ] = await chooseEpisode( editor );

			act( () => editor.undoTo( before ) );
			const search = await screen.findByLabelText( 'Search episodes' );
			await waitFor( () => expect( search ).toHaveFocus() );
			onSet.mockClear();
			await letGo();

			expect( onSet ).not.toHaveBeenCalled();
			expect( editor.attributes ).toEqual( before );
			expect( screen.getByLabelText( 'Search episodes' ) ).toBe( search );
			expect( search ).toHaveFocus();
		}
	);

	it.each( BLOCKS )(
		'%s: writes the answer once a redo brings the chosen episode back',
		async ( _, transcript ) => {
			const editor = {};
			const onSet = vi.fn();
			const letGo = holdEpisode();
			render(
				<Kept
					transcript={ transcript }
					editor={ editor }
					onSet={ onSet }
				/>
			);
			const [ before, chosen ] = await chooseEpisode( editor );
			act( () => editor.undoTo( before ) );
			await screen.findByLabelText( 'Search episodes' );
			await letGo();

			act( () => editor.undoTo( chosen ) );

			await waitFor( () =>
				expect( editor.attributes ).toEqual( {
					...chosen,
					snapshot: FULL,
				} )
			);
		}
	);

	it.each( BLOCKS )(
		'%s: writes nothing under another show that was chosen before the answer came',
		async ( _, transcript ) => {
			const editor = {};
			const onSet = vi.fn();
			const letGo = holdEpisode();
			render(
				<Kept
					transcript={ transcript }
					editor={ editor }
					onSet={ onSet }
				/>
			);
			await chooseEpisode( editor );

			fireEvent.click(
				screen.getByRole( 'button', { name: 'Change episode' } )
			);
			await screen.findByLabelText( 'Search episodes' );
			fireEvent.click( screen.getByRole( 'button', { name: 'Change' } ) );
			fireEvent.click( await screen.findByText( 'Second Helpings' ) );
			const search = await screen.findByLabelText( 'Search episodes' );
			await waitFor( () => expect( search ).toHaveFocus() );
			const other = {
				podcast: OTHER.id,
				episode: undefined,
				snapshot: {},
			};
			expect( editor.attributes ).toEqual( other );
			onSet.mockClear();
			await letGo();

			expect( onSet ).not.toHaveBeenCalled();
			expect( editor.attributes ).toEqual( other );
			expect( screen.getByLabelText( 'Search episodes' ) ).toBe( search );
			expect( search ).toHaveFocus();
		}
	);

	it.each( [
		[ 'the answer came while the transcript followed a player', true ],
		[ 'the answer comes after the undo', false ],
	] )(
		'Transcript: an undo brings an own episode back from following a player, and it gets its addresses: %s',
		async ( _, answerFirst ) => {
			followable.push( PLAYER );
			const editor = {};
			const onSet = vi.fn();
			const letGo = holdEpisode();
			render( <Kept transcript editor={ editor } onSet={ onSet } /> );
			fireEvent.click(
				screen.getByRole( 'button', {
					name: 'Show one episode’s transcript instead',
				} )
			);
			const [ , own ] = await chooseEpisode( editor );

			// The select goes to the player before show.fm has answered.
			fireEvent.change(
				screen.getByRole( 'combobox', { name: 'Player' } ),
				{ target: { value: PLAYER.clientId } }
			);
			await act( async () => {} );
			expect( editor.attributes.for ).toBe( 'showfm-p2' );
			onSet.mockClear();
			if ( answerFirst ) {
				await letGo();
			}
			// Nothing is written into a transcript that follows a player.
			expect( onSet ).not.toHaveBeenCalled();

			act( () => editor.undoTo( own ) );
			if ( ! answerFirst ) {
				await letGo();
			}

			await waitFor( () =>
				expect( editor.attributes ).toEqual( {
					...own,
					snapshot: FULL,
				} )
			);
		}
	);
} );
