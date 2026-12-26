/**
 * Settings > show.fm > Booking.
 */
import apiFetch from '@wordpress/api-fetch';
import {
	Button,
	Card,
	CardBody,
	CardFooter,
	CardHeader,
	ExternalLink,
	Notice,
	Spinner,
	ToggleControl,
} from '@wordpress/components';
import {
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from '@wordpress/element';
import { __ } from '@wordpress/i18n';

/** The tab's data. */
export const BOOKING_PATH = '/showfm/v1/admin/booking';

/**
 * Why the address can't be reported yet, or null when it can.
 *
 * @param {Object} view The tab's data.
 * @return {string|null} A sentence, or null.
 */
export function reportBlocker( view ) {
	if ( ! view.page ) {
		return __( 'Create the thank-you page first.', 'showfm' );
	}
	if ( ! view.connected ) {
		return __(
			'Connect this site to show.fm on the Connection tab first.',
			'showfm'
		);
	}
	if ( ! view.page.published ) {
		return __(
			'The page isn’t published, so its address isn’t sent.',
			'showfm'
		);
	}
	if ( ! view.reportable ) {
		return __(
			'The page’s address isn’t an https address on this site, so it isn’t sent.',
			'showfm'
		);
	}
	return null;
}

/**
 * What the tab says once the choice is saved: when show.fm hears of it. A site that isn't
 * connected sends show.fm nothing, so it is told only that the setting is saved.
 *
 * @param {Object} view The tab's data after the save.
 * @return {string} A sentence or two.
 */
export function savedNotice( view ) {
	if ( ! view.connected ) {
		return __( 'Settings saved.', 'showfm' );
	}
	return view.report
		? __(
				'Saved. show.fm is told the page’s address within a few minutes on most sites, and at the latest with this site’s daily report.',
				'showfm'
			)
		: __(
				'Saved. show.fm is told that the address is no longer shared within a few minutes on most sites, and at the latest with this site’s daily report.',
				'showfm'
			);
}

/**
 * The Booking tab: make the thank-you page, and choose whether show.fm is told its address.
 */
export default function BookingTab() {
	const [ view, setView ] = useState( null );
	const [ busy, setBusy ] = useState( false );
	const [ message, setMessage ] = useState( null );
	// "Create a thank-you page" is replaced by "Edit the page", so focus goes there. When
	// the page couldn't be made, focus goes back to the button, which was off meanwhile.
	const createButton = useRef();
	const editLink = useRef();
	const [ pressed, setPressed ] = useState( 0 );
	// Focus is given only from the page itself, where a browser leaves it when the button
	// goes off or away, or from the button. Focus that has moved on to another control
	// while the request ran stays where the user put it.
	useEffect( () => {
		const next = editLink.current || createButton.current;
		if ( ! pressed || ! next ) {
			return;
		}
		const { activeElement, body } = next.ownerDocument;
		if (
			! activeElement ||
			activeElement === body ||
			activeElement === createButton.current
		) {
			next.focus();
		}
	}, [ pressed ] );

	// The report switch is off while a request runs, and while something stands in the way
	// of turning it on. It is never taken out of the keyboard's reach: focus stays on it
	// through its request, and Tab still finds it, with its reason as its description. While
	// it is off it says so to assistive technology, WordPress draws it as it draws a toggle
	// that is off, and a press does nothing. Both are set on the control's own elements,
	// which every WordPress version this plugin supports hands over.
	const reportSwitch = useRef();
	const blocker = view?.available ? reportBlocker( view ) : null;
	const reportOff = busy || ( !! blocker && ! view.report );
	useLayoutEffect( () => {
		const input = reportSwitch.current;
		if ( ! input ) {
			return;
		}
		if ( reportOff ) {
			input.setAttribute( 'aria-disabled', 'true' );
		} else {
			input.removeAttribute( 'aria-disabled' );
		}
		input.parentElement?.classList.toggle( 'is-disabled', reportOff );
	} );

	useEffect( () => {
		apiFetch( { path: BOOKING_PATH } )
			.then( setView )
			.catch( () =>
				setMessage( {
					status: 'error',
					text: __(
						'The booking settings couldn’t be loaded. Reload the page to try again.',
						'showfm'
					),
				} )
			);
	}, [] );

	const send = async ( path, data, done, failed ) => {
		setBusy( true );
		setMessage( null );
		try {
			const next = await apiFetch( {
				path: `${ BOOKING_PATH }/${ path }`,
				method: 'POST',
				data,
			} );
			setView( next );
			setMessage( { status: 'success', text: done( next ) } );
		} catch ( error ) {
			setMessage( {
				status: 'error',
				text:
					typeof error?.message === 'string' &&
					error.code?.startsWith( 'showfm_' )
						? error.message
						: failed,
			} );
		}
		setBusy( false );
	};

	const createPage = () =>
		send(
			'thank-you-page',
			undefined,
			( next ) =>
				next.created
					? __( 'The thank-you page is published.', 'showfm' )
					: __(
							'This site already has its thank-you page.',
							'showfm'
						),
			__( 'The thank-you page couldn’t be created. Try again.', 'showfm' )
		).then( () => setPressed( ( count ) => count + 1 ) );

	const setReport = ( report ) =>
		send(
			'report',
			{ report },
			( next ) => savedNotice( next ),
			__( 'The settings couldn’t be saved. Try again.', 'showfm' )
		);

	let body = <Spinner />;
	if ( view && ! view.available ) {
		body = (
			<p>
				{ __(
					'Booking forms aren’t available in the show.fm environment this site uses.',
					'showfm'
				) }
			</p>
		);
	} else if ( view ) {
		body = (
			<>
				{ view.page ? (
					<div className="showfm-booking-page">
						<p>
							<strong>{ view.page.title }</strong>
							{ ! view.page.published &&
								` (${ __( 'not published', 'showfm' ) })` }
						</p>
						<p>
							<ExternalLink href={ view.page.url }>
								{ view.page.url }
							</ExternalLink>
						</p>
						<p className="showfm-help">
							{ __(
								'This page is yours, like any page on your site. It stays if you remove the plugin: put it in the bin if you no longer want it.',
								'showfm'
							) }
						</p>
						{ ! view.page.hasBlock && (
							<Notice status="warning" isDismissible={ false }>
								{ __(
									'This page no longer has the show.fm Booking thank-you block. Add it back, or guests won’t be thanked there.',
									'showfm'
								) }
							</Notice>
						) }
					</div>
				) : (
					<p>
						{ __(
							'A published page titled “Thank you” that holds the show.fm Booking thank-you block. No page you already have is changed.',
							'showfm'
						) }
					</p>
				) }
				<ToggleControl
					__nextHasNoMarginBottom
					label={ __(
						'Tell show.fm the address of this page',
						'showfm'
					) }
					help={
						blocker ||
						__(
							'While this is on, this site tells show.fm the page’s address, and tells it again when the address changes. Someone who manages your booking links can then choose it as the page guests go to after a request. Nothing about a guest is sent.',
							'showfm'
						)
					}
					ref={ reportSwitch }
					className={
						reportOff ? 'showfm-report is-off' : 'showfm-report'
					}
					checked={ !! view.report }
					onChange={ ( report ) => {
						if ( ! reportOff ) {
							setReport( report );
						}
					} }
				/>
			</>
		);
	}

	return (
		<div className="showfm-tab">
			{ message && (
				<Notice
					className="showfm-notice"
					status={ message.status }
					onRemove={ () => setMessage( null ) }
				>
					<p>{ message.text }</p>
				</Notice>
			) }
			<Card className="showfm-card">
				<CardHeader className="showfm-card__header is-stacked">
					<h2>{ __( 'Thank-you page', 'showfm' ) }</h2>
					<p className="showfm-help">
						{ __(
							'The page a booking link can send guests to after they ask for a time. The guest’s first name and the time are shown in their own browser. Nothing about a guest is saved on this site.',
							'showfm'
						) }
					</p>
				</CardHeader>
				<CardBody className="showfm-toggles">{ body }</CardBody>
				{ view?.available && (
					<CardFooter
						justify="flex-start"
						className="showfm-card__footer"
					>
						{ view.page ? (
							<Button
								ref={ editLink }
								variant="secondary"
								href={ view.page.editUrl }
								__next40pxDefaultSize
							>
								{ __( 'Edit the page', 'showfm' ) }
							</Button>
						) : (
							<Button
								ref={ createButton }
								variant="primary"
								onClick={ createPage }
								isBusy={ busy }
								disabled={ busy || ! view.canCreate }
								__next40pxDefaultSize
							>
								{ __( 'Create a thank-you page', 'showfm' ) }
							</Button>
						) }
						{ ! view.page && ! view.canCreate && (
							<span className="showfm-help">
								{ __(
									'Your account can’t publish pages on this site.',
									'showfm'
								) }
							</span>
						) }
					</CardFooter>
				) }
			</Card>
		</div>
	);
}
