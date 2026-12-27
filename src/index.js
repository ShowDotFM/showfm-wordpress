/**
 * Editor script for the six show.fm blocks and the "show.fm" post panel.
 */
import { registerBlockType } from '@wordpress/blocks';
import bookingReceiptMetadata from '../blocks/booking-receipt/block.json';
import bookingMetadata from '../blocks/booking/block.json';
import episodesMetadata from '../blocks/episodes/block.json';
import playMetadata from '../blocks/play/block.json';
import playerMetadata from '../blocks/player/block.json';
import transcriptMetadata from '../blocks/transcript/block.json';
import BookingEdit from './blocks/booking';
import BookingReceiptEdit from './blocks/booking-receipt';
import EpisodesEdit from './blocks/episodes';
import PlayEdit from './blocks/play';
import PlayerEdit from './blocks/player';
import TranscriptEdit from './blocks/transcript';
import {
	bookingIcon,
	listIcon,
	playIcon,
	playerIcon,
	thanksIcon,
	transcriptIcon,
} from './icons';
import './sidebar';
import './editor.scss';

const blocks = [
	[ playerMetadata, PlayerEdit, playerIcon ],
	[ episodesMetadata, EpisodesEdit, listIcon ],
	[ playMetadata, PlayEdit, playIcon ],
	[ transcriptMetadata, TranscriptEdit, transcriptIcon ],
	[ bookingMetadata, BookingEdit, bookingIcon ],
	[ bookingReceiptMetadata, BookingReceiptEdit, thanksIcon ],
];

for ( const [ metadata, edit, icon ] of blocks ) {
	registerBlockType( metadata.name, {
		...metadata,
		icon,
		edit,
		// Dynamic blocks: the server renders them (the booking blocks from their own
		// attributes alone, the others from the cache).
		save: () => null,
	} );
}
