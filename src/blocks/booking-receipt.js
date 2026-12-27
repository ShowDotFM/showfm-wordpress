/**
 * show.fm Booking thank-you: the message a guest sees on the page a booking link sends
 * them to. It is drawn in the guest's browser; nothing about a guest is saved in the post.
 */
import { InspectorControls, useBlockProps } from '@wordpress/block-editor';
import { Disabled, PanelBody, Placeholder } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import ElementPreview from '../components/element-preview';
import { thanksIcon } from '../icons';
import { getSettings } from '../settings';
import { BookingAppearance, LoadOnClickNotice } from './booking';

export default function BookingReceiptEdit( { attributes, setAttributes } ) {
	const blockProps = useBlockProps();
	const { bookingHost, loadOnClick } = getSettings();

	if ( ! bookingHost ) {
		return (
			<div { ...blockProps }>
				<Placeholder
					icon={ thanksIcon }
					label={ __( 'show.fm Booking thank-you', 'showfm' ) }
					instructions={ __(
						'Booking forms aren’t available in the show.fm environment this site uses.',
						'showfm'
					) }
					className="showfm-setup"
				/>
			</div>
		);
	}

	return (
		<div { ...blockProps }>
			<InspectorControls>
				<PanelBody title={ __( 'Thank-you message', 'showfm' ) }>
					<p>
						{ __(
							'A guest who arrives from a booking link that sends them to this page is thanked by first name, with the time they asked for. Anyone else sees “Thanks. Your request has been sent.”',
							'showfm'
						) }
					</p>
				</PanelBody>
				<BookingAppearance
					attributes={ attributes }
					setAttributes={ setAttributes }
				/>
			</InspectorControls>
			{ loadOnClick && (
				<LoadOnClickNotice>
					{ __(
						'“Load players only after a visitor clicks” is on for this site. Visitors see “Thanks. Your request has been sent.” until your consent tool loads show.fm content.',
						'showfm'
					) }
				</LoadOnClickNotice>
			) }
			<Disabled>
				<ElementPreview
					type="booking-receipt"
					attributes={ attributes }
				/>
			</Disabled>
		</div>
	);
}
