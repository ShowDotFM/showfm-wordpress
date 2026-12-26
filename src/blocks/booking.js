/**
 * show.fm Booking form: a booking link's form, from its pasted address.
 */
import {
	BlockControls,
	InspectorControls,
	useBlockProps,
} from '@wordpress/block-editor';
import {
	Button,
	Disabled,
	Notice,
	PanelBody,
	Placeholder,
	TextControl,
	ToolbarButton,
	ToolbarGroup,
} from '@wordpress/components';
import { speak } from '@wordpress/a11y';
import { useId, useRef, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { bookingLinkAddress } from '../booking-link';
import { AccentControl, Segmented } from '../components/controls';
import ElementPreview from '../components/element-preview';
import { useSwapFocus } from '../focus';
import { bookingIcon } from '../icons';
import { getSettings } from '../settings';

/**
 * What an address looks like on the booking host, for the field's hint and its error.
 *
 * @param {string} host The booking host's origin.
 * @return {string} An example address.
 */
export function exampleAddress( host ) {
	return `${ host }/your-show/your-link`;
}

/**
 * The theme and accent controls, shared with the thank-you block.
 *
 * @param {Object}                       props
 * @param {Object}                       props.attributes    Block attributes.
 * @param {(attributes: Object) => void} props.setAttributes Block setter.
 */
export function BookingAppearance( { attributes, setAttributes } ) {
	return (
		<PanelBody title={ __( 'Appearance', 'showfm' ) }>
			<Segmented
				label={ __( 'Theme', 'showfm' ) }
				value={
					[ 'light', 'dark' ].includes( attributes.theme )
						? attributes.theme
						: 'auto'
				}
				onChange={ ( theme ) =>
					setAttributes( {
						theme: theme === 'auto' ? undefined : theme,
					} )
				}
				help={ __(
					'Follow visitor uses each visitor’s light or dark setting.',
					'showfm'
				) }
				options={ [
					{ value: 'auto', label: __( 'Follow visitor', 'showfm' ) },
					{ value: 'light', label: __( 'Light', 'showfm' ) },
					{ value: 'dark', label: __( 'Dark', 'showfm' ) },
				] }
			/>
			<AccentControl
				value={ attributes.accent }
				onChange={ ( accent ) => setAttributes( { accent } ) }
			/>
		</PanelBody>
	);
}

/**
 * Says what a visitor sees while the site loads show.fm content only after a click.
 *
 * @param {Object} props
 * @param {string} props.children The sentence.
 */
export function LoadOnClickNotice( { children } ) {
	return (
		<Notice
			className="showfm-booking-notice"
			status="info"
			isDismissible={ false }
		>
			{ children }
		</Notice>
	);
}

export default function BookingEdit( { attributes, setAttributes } ) {
	// A press that swaps the field and the preview takes its own button away, so focus
	// goes to what takes its place: the field, or the block when it shows its preview. A new
	// block's field is left alone.
	const [ block, swapped ] = useSwapFocus();
	const blockProps = useBlockProps( { ref: block } );
	const { bookingHost, loadOnClick } = getSettings();
	const saved = bookingLinkAddress( attributes.link, bookingHost );
	const [ editing, setEditing ] = useState( false );
	const [ draft, setDraft ] = useState( attributes.link || '' );
	// A stored address that is not one (typed into the code editor, or saved for another
	// show.fm environment) is shown as wrong from the start.
	const [ refused, setRefused ] = useState( !! attributes.link && ! saved );
	// A refused address: the field is marked as wrong and tied to the sentence that says
	// why, and takes focus, until the address is typed again.
	const field = useRef();
	const refusalId = useId();

	if ( ! bookingHost ) {
		return (
			<div { ...blockProps }>
				<Placeholder
					icon={ bookingIcon }
					label={ __( 'show.fm Booking form', 'showfm' ) }
					instructions={ __(
						'Booking forms aren’t available in the show.fm environment this site uses.',
						'showfm'
					) }
					className="showfm-setup"
				/>
			</div>
		);
	}

	const change = () => {
		swapped();
		setDraft( saved );
		setEditing( true );
	};
	const apply = () => {
		const address = bookingLinkAddress( draft, bookingHost );
		if ( ! address ) {
			setRefused( true );
			field.current?.focus();
			return;
		}
		swapped();
		speak( __( 'Booking link saved.', 'showfm' ), 'polite' );
		setRefused( false );
		setEditing( false );
		setDraft( address );
		setAttributes( { link: address } );
	};

	if ( ! saved || editing ) {
		return (
			<div { ...blockProps }>
				<Placeholder
					icon={ bookingIcon }
					label={ __( 'show.fm Booking form', 'showfm' ) }
					instructions={ __(
						'Paste the address of a booking link from show.fm. Guests pick a time and send their request on this page.',
						'showfm'
					) }
					className="showfm-setup showfm-booking-setup"
				>
					{ /* The block says what is wrong with an address itself, in the site's language. */ }
					<form
						className="showfm-booking-form"
						noValidate
						onSubmit={ ( event ) => {
							event.preventDefault();
							apply();
						} }
					>
						<TextControl
							ref={ field }
							aria-invalid={ refused ? true : undefined }
							aria-describedby={ refused ? refusalId : undefined }
							__nextHasNoMarginBottom
							__next40pxDefaultSize
							type="url"
							label={ __( 'Booking link address', 'showfm' ) }
							placeholder={ exampleAddress( bookingHost ) }
							value={ draft }
							onChange={ ( value ) => {
								setDraft( value );
								setRefused( false );
							} }
						/>
						{ refused && (
							<Notice status="error" isDismissible={ false }>
								<span id={ refusalId }>
									{ sprintf(
										/* translators: %s: an example booking link address, such as https://book.show.fm/your-show/your-link. */
										__(
											'That isn’t a booking link’s address. It looks like %s.',
											'showfm'
										),
										exampleAddress( bookingHost )
									) }
								</span>
							</Notice>
						) }
						<div className="showfm-booking-form__actions">
							<Button
								variant="primary"
								type="submit"
								__next40pxDefaultSize
							>
								{ __( 'Add booking form', 'showfm' ) }
							</Button>
							{ saved && (
								<Button
									variant="tertiary"
									__next40pxDefaultSize
									onClick={ () => {
										swapped();
										setDraft( saved );
										setRefused( false );
										setEditing( false );
									} }
								>
									{ __( 'Cancel', 'showfm' ) }
								</Button>
							) }
						</div>
					</form>
				</Placeholder>
			</div>
		);
	}

	return (
		<div { ...blockProps }>
			<BlockControls group="other">
				<ToolbarGroup>
					<ToolbarButton onClick={ change }>
						{ __( 'Change booking link', 'showfm' ) }
					</ToolbarButton>
				</ToolbarGroup>
			</BlockControls>
			<InspectorControls>
				<PanelBody title={ __( 'Booking link', 'showfm' ) }>
					<p className="showfm-booking-address">{ saved }</p>
					<Button
						variant="secondary"
						__next40pxDefaultSize
						onClick={ change }
					>
						{ __( 'Change booking link', 'showfm' ) }
					</Button>
				</PanelBody>
				<BookingAppearance
					attributes={ attributes }
					setAttributes={ setAttributes }
				/>
			</InspectorControls>
			{ loadOnClick && (
				<LoadOnClickNotice>
					{ __(
						'“Load players only after a visitor clicks” is on for this site. Visitors see a link to the booking page until your consent tool loads show.fm content.',
						'showfm'
					) }
				</LoadOnClickNotice>
			) }
			{ /* A preview: nobody books from the editor. */ }
			<Disabled>
				<ElementPreview
					type="booking"
					attributes={ { ...attributes, link: saved } }
				/>
			</Disabled>
		</div>
	);
}
