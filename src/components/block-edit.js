/**
 * The shared flow for every block: choose a show, choose an episode, then preview the real
 * element with whatever state show.fm reports (6e to 6p).
 */
import {
	BlockControls,
	InspectorControls,
	useBlockProps,
} from '@wordpress/block-editor';
import { ToolbarButton, ToolbarGroup } from '@wordpress/components';
import { speak } from '@wordpress/a11y';
import { useEffect, useRef, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import ServerSideRender from '@wordpress/server-side-render';
import { request } from '../api';
import { useSwapFocus } from '../focus';
import { useEditorData } from '../hooks';
import { episodeSnapshot, showSnapshot } from '../snapshot';
import ElementPreview from './element-preview';
import EpisodePicker, { LATEST } from './episode-picker';
import HeadingLevelDropdown from './heading-level';
import ShowPlaceholder, { Artwork } from './show-placeholder';
import { LoadingState, StateMessage, StateStrip } from './state-message';
import { formatDate } from '../format';

/** States that keep a preview, with a strip above it. */
const STRIP_STATES = [ 'scheduled', 'error', 'rate_limited' ];

/**
 * A scheduled episode cannot load in the element yet (the public API answers 404), so the
 * editor shows its title and date, dimmed (6k).
 *
 * @param {Object} props
 * @param {Object} props.episode Episode from the keyed API.
 */
function ScheduledPreview( { episode } ) {
	return (
		<div className="showfm-scheduled" aria-hidden="true">
			<Artwork src={ episode.artwork } size={ 64 } />
			<span className="showfm-scheduled__text">
				<strong>{ episode.title }</strong>
				<span className="showfm-muted">
					{ [ episode.podcast?.title, formatDate( episode.date ) ]
						.filter( Boolean )
						.join( ' · ' ) }
				</span>
			</span>
		</div>
	);
}

/**
 * @param {Object}                       props
 * @param {string}                       props.type            Element type.
 * @param {string}                       props.name            Block name.
 * @param {string}                       props.label           Block title.
 * @param {Object}                       props.icon            Block icon.
 * @param {string}                       props.instructions    Placeholder text before a show is chosen.
 * @param {boolean}                      props.needsEpisode    Whether an episode (or Latest) is chosen.
 * @param {boolean}                      props.allowLatest     Whether "Latest episode" is offered.
 * @param {boolean}                      props.headingControl  Whether the toolbar has a heading level.
 * @param {(context: Object) => Object}  props.renderInspector Inspector panels, given the loaded data.
 * @param {boolean}                      props.keepInspector   Whether the panels are there whatever the block
 *                                                             shows, for a block whose panels need no loaded data.
 * @param {Object}                       props.attributes      Block attributes.
 * @param {(attributes: Object) => void} props.setAttributes   Block setter.
 * @param {Object}                       props.editState       Shared picker state from the block.
 * @param {Array}                        props.swapFocus       The block's own `useSwapFocus()`, when it has one.
 * @param {Object}                       props.instead         What the block shows in place of this flow, when it has
 *                                                             something of its own to show. The block's wrapper and its
 *                                                             inspector stay the same elements either way, so a control
 *                                                             in the sidebar keeps focus when a change of its value
 *                                                             takes the block from one to the other.
 */
export default function ShowfmBlockEdit( {
	type,
	name,
	label,
	icon,
	instructions,
	needsEpisode,
	allowLatest = true,
	headingControl = false,
	renderInspector,
	keepInspector = false,
	attributes,
	setAttributes,
	editState,
	swapFocus,
	instead,
} ) {
	// A press that swaps the block's controls takes its own button away, so focus goes to
	// what the block shows next.
	const ownSwapFocus = useSwapFocus();
	const [ block, swapped ] = swapFocus || ownSwapFocus;
	const blockProps = useBlockProps( { ref: block } );
	const [ ownPicking, setOwnPicking ] = useState( false );
	const [ picking, setPicking ] = editState || [ ownPicking, setOwnPicking ];
	const [ changingShow, setChangingShow ] = useState( false );
	// While the block shows something of its own, this flow keeps nothing of the visit: an
	// episode list or a list of shows left open belongs to what the block showed before.
	// The flow starts again from the block's attributes.
	const hidden = !! instead;
	useEffect( () => {
		if ( hidden ) {
			setPicking( false );
			setChangingShow( false );
		}
	}, [ hidden, setPicking ] );
	const { episode, podcast, snapshot = {} } = attributes;
	// What show.fm says about a chosen episode is written only into a block that has that
	// episode. The block may have moved on by the time the answer comes: the choice was
	// undone, or another episode, another show or a player was chosen. The answer is then
	// kept, and written if the block comes back to that episode, as it does by an undo.
	const own = hidden ? undefined : episode;
	const current = useRef();
	current.current = own;
	const answers = useRef( new Map() );
	useEffect( () => {
		const kept = answers.current.get( own );
		if ( kept ) {
			answers.current.delete( own );
			setAttributes( { snapshot: kept } );
		}
	}, [ own, setAttributes ] );
	const configured =
		!! episode || ( !! podcast && ( ! needsEpisode || !! snapshot.title ) );

	const target = episode
		? [ 'episode', { id: episode, podcast } ]
		: [ 'show', { ref: podcast } ];
	const answer = useEditorData(
		target[ 0 ],
		target[ 1 ],
		configured && ! changingShow && ! instead
	);
	const data = answer.data || {};
	const showRef = podcast || data.episode?.podcast?.id;
	const showAnswer = useEditorData(
		'show',
		{ ref: showRef },
		!! showRef && ( picking || ! configured ) && ! instead
	);

	// The pressed button goes away with its controls: say once what the press did.
	const said = ( sentence, title ) =>
		speak( sprintf( sentence, title || '' ), 'polite' );

	const chooseShow = ( show ) => {
		swapped();
		setChangingShow( false );
		const next = { podcast: show.id };
		if ( needsEpisode ) {
			next.episode = undefined;
			next.snapshot = {};
			setPicking( true );
			said(
				/* translators: %s: the title of a show. */
				__( 'Show set to %s. Choose an episode next.', 'showfm' ),
				show.title
			);
		} else {
			next.snapshot = showSnapshot( show );
			said(
				/* translators: %s: the title of a show. */
				__( 'Show set to %s.', 'showfm' ),
				show.title
			);
		}
		setAttributes( next );
	};

	const chooseEpisode = ( choice, show ) => {
		swapped();
		setPicking( false );
		if ( choice === LATEST ) {
			said(
				/* translators: %s: the title of a show. */
				__( 'Set to the latest episode of %s.', 'showfm' ),
				show.title
			);
			setAttributes( {
				episode: undefined,
				podcast: show.id,
				snapshot: showSnapshot( show ),
			} );
			return;
		}
		said(
			/* translators: %s: the title of an episode. */
			__( 'Episode set to %s.', 'showfm' ),
			choice.title
		);
		// show.fm is asked again about this episode: an earlier answer is not needed.
		answers.current.delete( choice.id );
		setAttributes( {
			episode: choice.id,
			podcast: show.id,
			snapshot: episodeSnapshot( choice ),
		} );
		// The picker has no links; the episode route has the public listen and audio URLs.
		request( 'episode', { id: choice.id, podcast: show.id } ).then(
			( detail ) => {
				if ( detail.state !== 'ok' || ! detail.episode ) {
					return;
				}
				const full = episodeSnapshot( detail.episode );
				if ( current.current === choice.id ) {
					setAttributes( { snapshot: full } );
				} else {
					answers.current.set( choice.id, full );
				}
			}
		);
	};

	const changeShow = () => {
		swapped();
		setPicking( false );
		setChangingShow( true );
	};

	const startPicking = () => {
		swapped();
		setPicking( true );
	};

	const cancelPicking = () => {
		swapped();
		if ( configured ) {
			setPicking( false );
		} else {
			setAttributes( { podcast: undefined } );
		}
	};

	const pickerShow = showAnswer.data?.show;
	let body;
	const needsShow =
		changingShow ||
		( ! configured && ! podcast ) ||
		( picking && ! showRef && ! answer.loading );
	if ( needsShow ) {
		body = (
			<ShowPlaceholder
				icon={ icon }
				label={ label }
				instructions={ instructions }
				onSelect={ chooseShow }
				onSwap={ swapped }
			/>
		);
	} else if ( needsEpisode && ( picking || ! configured ) ) {
		if ( showAnswer.loading || ( ! pickerShow && ! showAnswer.data ) ) {
			body = (
				<LoadingState
					icon={ icon }
					label={ label }
					message={ __( 'Loading show…', 'showfm' ) }
				/>
			);
		} else if ( ! pickerShow ) {
			body = (
				<StateMessage
					icon={ icon }
					label={ label }
					state={ showAnswer.data?.state || 'not_found' }
					data={ showAnswer.data }
					onChangeShow={ changeShow }
				/>
			);
		} else {
			body = (
				<EpisodePicker
					icon={ icon }
					label={ label }
					show={ pickerShow }
					allowLatest={ allowLatest }
					selected={ episode || ( snapshot.title ? LATEST : '' ) }
					onChoose={ ( choice ) =>
						chooseEpisode( choice, pickerShow )
					}
					onCancel={ cancelPicking }
					onChangeShow={ changeShow }
				/>
			);
		}
	} else if ( answer.loading ) {
		body = (
			<LoadingState
				icon={ icon }
				label={ label }
				message={
					episode
						? __( 'Loading episode…', 'showfm' )
						: __( 'Loading show…', 'showfm' )
				}
			/>
		);
	} else if (
		type === 'transcript' &&
		data.state === 'ok' &&
		data.episode?.transcript === false
	) {
		body = (
			<StateMessage
				icon={ icon }
				label={ label }
				state="no_transcript"
				onChooseEpisode={ startPicking }
			/>
		);
	} else if ( data.state === 'ok' ) {
		body = <ElementPreview type={ type } attributes={ attributes } />;
	} else if ( STRIP_STATES.includes( data.state ) ) {
		body = (
			<>
				<StateStrip
					state={ data.state }
					data={ data }
					onRetry={ answer.retry }
				/>
				<div className="showfm-strip__preview">
					{ data.state === 'scheduled' ? (
						<ScheduledPreview episode={ data.episode || {} } />
					) : (
						<ServerSideRender
							block={ name }
							attributes={ attributes }
						/>
					) }
				</div>
			</>
		);
	} else {
		body = (
			<StateMessage
				icon={ icon }
				label={ label }
				state={ data.state || 'error' }
				data={ data }
				onChooseEpisode={ needsEpisode ? startPicking : undefined }
				onChangeShow={ changeShow }
			/>
		);
	}

	const ready = ! instead && configured && ! changingShow && ! picking;
	return (
		<div { ...blockProps }>
			{ ready && (
				<BlockControls group="block">
					{ headingControl && attributes[ 'heading-level' ] && (
						<HeadingLevelDropdown
							value={ attributes[ 'heading-level' ] }
							onChange={ ( level ) =>
								setAttributes( { 'heading-level': level } )
							}
						/>
					) }
				</BlockControls>
			) }
			{ ready && (
				<BlockControls group="other">
					<ToolbarGroup>
						<ToolbarButton
							onClick={ needsEpisode ? startPicking : changeShow }
						>
							{ needsEpisode
								? __( 'Change episode', 'showfm' )
								: __( 'Change show', 'showfm' ) }
						</ToolbarButton>
					</ToolbarGroup>
				</BlockControls>
			) }
			{ ( ready || !! instead || keepInspector ) && renderInspector && (
				<InspectorControls>
					{ renderInspector( {
						data,
						startPicking,
						changeShow,
					} ) }
				</InspectorControls>
			) }
			{ instead || body }
		</div>
	);
}
