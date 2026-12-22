/**
 * What the Migrate tab says for each step. Pure functions of the data from
 * `GET /showfm/v1/admin/migrate` and its rows, so every state can be tested without rendering.
 */
import { __, _n, _x, sprintf } from '@wordpress/i18n';

import { listNames } from './connection-view';

/** The tab's view and the base of its step routes. Admin preloads the same path. */
export const MIGRATE_PATH = '/showfm/v1/admin/migrate';

/** Report groups, in the order the report shows them. */
export const GROUPS = [ 'ready', 'choose', 'unmatched', 'already', 'review' ];

/**
 * Rows shown before "Show more", by group. Every embed that needs a choice shows at once,
 * since each one needs an answer.
 */
export const FIRST_ROWS = {
	ready: 5,
	choose: 25,
	unmatched: 5,
	already: 5,
	review: 25,
	changed: 5,
	failed: 25,
};

/** Rows each "Show more" adds. */
export const MORE_ROWS = 50;

/** Post types named in full before the rest are counted: "… and 3 other post types". */
export const NAMED_TYPES = 3;

/** Above this many posts, the intro stops promising a scan of under a minute. */
export const QUICK_SCAN = 5000;

/**
 * A count with the site's digit grouping: 1,280.
 *
 * @param {number} count Count.
 * @return {string} Formatted count.
 */
export function formatCount( count ) {
	return Number( count ?? 0 ).toLocaleString();
}

/**
 * Whole per cent done, from 0 to 100.
 *
 * @param {number} done  Done.
 * @param {number} total Total.
 * @return {number} Per cent.
 */
export function percent( done, total ) {
	if ( ! total ) {
		return 0;
	}
	return Math.min( 100, Math.floor( ( done * 100 ) / total ) );
}

/**
 * The title and help above a report group.
 *
 * @param {string} group Group.
 * @return {{title: string, help: string}} Heading.
 */
export function groupHeading( group ) {
	switch ( group ) {
		case 'ready':
			return {
				title: __( 'Ready to swap', 'showfm' ),
				help: __( 'One clear match each.', 'showfm' ),
			};
		case 'choose':
			return {
				title: __( 'Needs your choice', 'showfm' ),
				help: __(
					'More than one episode could match. Pick one, or leave it and it’s skipped.',
					'showfm'
				),
			};
		case 'unmatched':
			return {
				title: __( 'No match', 'showfm' ),
				help: __(
					'We couldn’t find these episodes on your connected shows. They stay as they are.',
					'showfm'
				),
			};
		case 'already':
			return {
				title: __( 'Already show.fm', 'showfm' ),
				help: __( 'These already use a show.fm block.', 'showfm' ),
			};
		default:
			return {
				title: __( 'Check by hand', 'showfm' ),
				help: __(
					'We couldn’t check these safely, so they stay as they are.',
					'showfm'
				),
			};
	}
}

/**
 * The four counts above the report.
 *
 * @param {Object} report The view's report.
 * @return {{key: string, count: number, label: string}[]} Tiles.
 */
export function summaryTiles( report ) {
	const { counts } = report;
	return [
		{
			key: 'ready',
			count: counts.ready,
			label: __( 'Ready to swap', 'showfm' ),
		},
		{
			key: 'choose',
			count: counts.choose,
			label: __( 'Need your choice', 'showfm' ),
		},
		{
			key: 'unmatched',
			count: counts.unmatched,
			label: __( 'No match', 'showfm' ),
		},
		{
			key: 'already',
			count: counts.already,
			label: __( 'Already show.fm', 'showfm' ),
		},
	];
}

/**
 * A row's status: its words and its tone (success, warning or muted).
 *
 * @param {string} status Row status.
 * @return {{label: string, tone: string}} Status.
 */
export function rowStatus( status ) {
	switch ( status ) {
		case 'ready':
		case 'chosen':
			return { label: __( 'Ready', 'showfm' ), tone: 'success' };
		case 'choose':
			return { label: __( 'Choose one', 'showfm' ), tone: 'warning' };
		case 'swapped':
			return { label: __( 'Swapped', 'showfm' ), tone: 'success' };
		case 'undone':
			return { label: __( 'Changed back', 'showfm' ), tone: 'muted' };
		case 'already':
			return { label: __( 'Nothing to do', 'showfm' ), tone: 'done' };
		case 'review':
			return { label: __( 'Check by hand', 'showfm' ), tone: 'warning' };
		default:
			return { label: __( 'Left as is', 'showfm' ), tone: 'muted' };
	}
}

/**
 * The report's heading: "Dry run · 43 embeds in 39 posts".
 *
 * @param {Object} report The view's report.
 * @return {string} Heading.
 */
export function reportTitle( report ) {
	return sprintf(
		/* translators: 1: number of embeds, for example "43 embeds", 2: number of posts, for example "39 posts". */
		__( 'Dry run · %1$s in %2$s', 'showfm' ),
		sprintf(
			/* translators: %s: number of embeds. */
			_n( '%s embed', '%s embeds', report.embeds, 'showfm' ),
			formatCount( report.embeds )
		),
		sprintf(
			/* translators: %s: number of posts. */
			_n( '%s post', '%s posts', report.posts, 'showfm' ),
			formatCount( report.posts )
		)
	);
}

/**
 * The swap button and the dialog title: "Swap 32 embeds".
 *
 * @param {number} count Embeds to swap.
 * @return {string} Label.
 */
export function swapLabel( count ) {
	return sprintf(
		/* translators: %s: number of embeds. */
		_n( 'Swap %s embed', 'Swap %s embeds', count, 'showfm' ),
		formatCount( count )
	);
}

/**
 * The note beside the swap button: what the swap leaves alone.
 *
 * @param {Object} report The view's report.
 * @return {string} Note.
 */
export function skipNote( report ) {
	const waiting = report.counts.choose - report.chosen;
	const rest = __(
		'Embeds with no match, and ones already on show.fm, stay as they are.',
		'showfm'
	);
	if ( waiting < 1 ) {
		return rest;
	}
	return sprintf(
		/* translators: 1: sentence about embeds that still need a choice, 2: "Embeds with no match… stay as they are." */
		_x( '%1$s %2$s', 'migrate: skipped embeds, then what stays', 'showfm' ),
		sprintf(
			/* translators: %s: number of embeds. */
			_n(
				'%s embed still needs a choice and will be skipped.',
				'%s embeds still need a choice and will be skipped.',
				waiting,
				'showfm'
			),
			formatCount( waiting )
		),
		rest
	);
}

/**
 * The dialog's first line: how many posts change.
 *
 * @param {number} posts Posts the swap changes.
 * @return {string} Text.
 */
export function confirmText( posts ) {
	return sprintf(
		/* translators: %s: number of posts. */
		_n(
			'We’ll replace them with show.fm Player blocks in %s post. Nothing else in it changes, and it stays published.',
			'We’ll replace them with show.fm Player blocks in %s posts. Nothing else in those posts changes, and they stay published.',
			posts,
			'showfm'
		),
		formatCount( posts )
	);
}

/**
 * The results banner: "Swapped 32 embeds in 29 posts."
 *
 * @param {Object} swap The view's swap.
 * @return {string} Text.
 */
export function swappedText( swap ) {
	return sprintf(
		/* translators: 1: number of embeds, for example "32 embeds", 2: number of posts, for example "29 posts". */
		__( 'Swapped %1$s in %2$s.', 'showfm' ),
		sprintf(
			/* translators: %s: number of embeds. */
			_n( '%s embed', '%s embeds', swap.embeds, 'showfm' ),
			formatCount( swap.embeds )
		),
		sprintf(
			/* translators: %s: number of posts. */
			_n( '%s post', '%s posts', swap.posts, 'showfm' ),
			formatCount( swap.posts )
		)
	);
}

/**
 * What the swap left alone, under the results: "Not changed: 3 embeds that needed a choice,
 * 2 with no match and 6 already on show.fm." Empty when nothing was left.
 *
 * @param {Object} report The view's report.
 * @return {string} Text.
 */
export function notChangedText( report ) {
	const waiting = report.counts.choose - report.chosen;
	const parts = [];
	if ( waiting > 0 ) {
		parts.push(
			sprintf(
				/* translators: %s: number of embeds. */
				_n(
					'%s embed that needed a choice',
					'%s embeds that needed a choice',
					waiting,
					'showfm'
				),
				formatCount( waiting )
			)
		);
	}
	if ( report.counts.unmatched > 0 ) {
		parts.push(
			sprintf(
				/* translators: %s: number of embeds. */
				__( '%s with no match', 'showfm' ),
				formatCount( report.counts.unmatched )
			)
		);
	}
	if ( report.counts.already > 0 ) {
		parts.push(
			sprintf(
				/* translators: %s: number of embeds. */
				__( '%s already on show.fm', 'showfm' ),
				formatCount( report.counts.already )
			)
		);
	}
	if ( report.counts.review > 0 ) {
		parts.push(
			sprintf(
				/* translators: %s: number of embeds or posts. */
				__( '%s to check by hand', 'showfm' ),
				formatCount( report.counts.review )
			)
		);
	}
	if ( ! parts.length ) {
		return '';
	}
	return sprintf(
		/* translators: %s: list, for example "3 embeds that needed a choice, 2 with no match and 6 already on show.fm". */
		__( 'Not changed: %s.', 'showfm' ),
		listNames( parts )
	);
}

/**
 * The line above the scan's progress bar.
 *
 * @param {Object} scan The view's scan.
 * @return {string} Text.
 */
export function scanLine( scan ) {
	if ( scan.catalogue ) {
		return __( 'Getting your episodes from show.fm', 'showfm' );
	}
	return sprintf(
		/* translators: 1: posts checked, 2: posts to check. */
		__( 'Checked %1$s of %2$s', 'showfm' ),
		formatCount( scan.checked ),
		formatCount( scan.total )
	);
}

/**
 * The line under the scan's progress bar.
 *
 * @param {Object} scan The view's scan.
 * @return {string} Text.
 */
export function foundText( scan ) {
	const found = sprintf(
		/* translators: %s: number of embeds. */
		_n(
			'Found %s embed so far.',
			'Found %s embeds so far.',
			scan.found,
			'showfm'
		),
		formatCount( scan.found )
	);
	return sprintf(
		/* translators: 1: "Found 17 embeds so far.", 2: what happens if the admin leaves. */
		_x(
			'%1$s %2$s',
			'migrate: embeds found, then what happens on leaving',
			'showfm'
		),
		found,
		__(
			'If you leave this page, the scan carries on from here when you come back.',
			'showfm'
		)
	);
}

/**
 * The line under the swap's progress bar.
 *
 * @param {Object} swap The view's swap.
 * @return {string} Text.
 */
export function swapLine( swap ) {
	return sprintf(
		/* translators: 1: posts done, 2: posts to change. */
		__( 'Changed %1$s of %2$s posts', 'showfm' ),
		formatCount( swap.checked ),
		formatCount( swap.total )
	);
}

/**
 * The post types a scan covers, in a sentence: "Posts and Pages", or past four of them,
 * "Posts, Pages, Episodes and 2 other post types". Empty when no type is covered.
 *
 * @param {string[]} types Post type names, as the site labels them.
 * @return {string} The list.
 */
export function typeList( types ) {
	const names = ( types ?? [] ).filter( Boolean );
	if ( names.length <= NAMED_TYPES + 1 ) {
		return listNames( names );
	}
	const others = names.length - NAMED_TYPES;
	return listNames( [
		...names.slice( 0, NAMED_TYPES ),
		sprintf(
			/* translators: %s: number of post types, two or more. */
			_n( '%s other post type', '%s other post types', others, 'showfm' ),
			formatCount( others )
		),
	] );
}

/**
 * The intro's note beside Scan posts: how much the scan checks, in which post types, and
 * roughly how long that takes.
 *
 * @param {number}   posts Published posts of the types the scan covers.
 * @param {string[]} types Those post types' names.
 * @return {string} Note.
 */
export function scanNote( posts, types ) {
	const list = typeList( types );
	if ( ! list ) {
		return __(
			'No post types are included in the scan, so there is nothing to check.',
			'showfm'
		);
	}
	return sprintf(
		/* translators: 1: what the scan checks, for example "Checks 1,280 published items in Posts, Pages and Episodes.", 2: how long that takes. */
		_x( '%1$s %2$s', 'migrate: what is scanned, then how long', 'showfm' ),
		sprintf(
			/* translators: 1: number of published posts of every covered type, 2: the post types, for example "Posts, Pages and Episodes". */
			_n(
				'Checks %1$s published item in %2$s.',
				'Checks %1$s published items in %2$s.',
				posts,
				'showfm'
			),
			formatCount( posts ),
			list
		),
		posts > QUICK_SCAN
			? __(
					'That can take several minutes. You can stop and carry on later.',
					'showfm'
				)
			: __( 'Usually takes under a minute.', 'showfm' )
	);
}

/**
 * The nothing-to-migrate text: what was checked, and that nothing was found.
 *
 * @param {number}   posts Published posts of the types the scan covered.
 * @param {string[]} types Those post types' names.
 * @return {string} Text.
 */
export function emptyText( posts, types ) {
	const list = typeList( types );
	if ( ! list ) {
		return __(
			'No post types are included in the scan, so there was nothing to check.',
			'showfm'
		);
	}
	return sprintf(
		/* translators: 1: number of published posts of every covered type, 2: the post types, for example "Posts, Pages and Episodes". */
		_n(
			'We checked %1$s published item in %2$s and didn’t find embeds from other podcast hosts.',
			'We checked %1$s published items in %2$s and didn’t find embeds from other podcast hosts.',
			posts,
			'showfm'
		),
		formatCount( posts ),
		list
	);
}

/**
 * The results banner's second sentence: that every change can be undone, and how many
 * have been.
 *
 * @param {Object} swap The view's swap.
 * @return {string} Text.
 */
export function undoNote( swap ) {
	const saved = __(
		'We saved a copy of each post first, so you can undo any change below unless the post has been edited since.',
		'showfm'
	);
	if ( ! swap.undone ) {
		return saved;
	}
	return sprintf(
		/* translators: 1: "We saved a copy of each post first…", 2: how many posts were changed back. */
		_x(
			'%1$s %2$s',
			'migrate: undo is available, then how many undone',
			'showfm'
		),
		saved,
		sprintf(
			/* translators: %s: number of posts. */
			_n(
				'%s post has been changed back.',
				'%s posts have been changed back.',
				swap.undone,
				'showfm'
			),
			formatCount( swap.undone )
		)
	);
}

/**
 * The Undo button's full name, for a screen reader: which post it changes back.
 *
 * @param {string} title Post title.
 * @return {string} Label.
 */
export function undoLabel( title ) {
	return sprintf(
		/* translators: %s: post title. */
		__( 'Undo the change to “%s”', 'showfm' ),
		title
	);
}

/**
 * What is read out when a post has been changed back.
 *
 * @param {string} title Post title.
 * @return {string} Text.
 */
export function undoneText( title ) {
	return sprintf(
		/* translators: %s: post title. */
		__( '“%s” is back as it was before the swap.', 'showfm' ),
		title
	);
}

/**
 * The problem to show from a failed step: `{ reason, message, retryAt }`.
 *
 * @param {Object} error REST error.
 * @return {{reason: string, message: string, retryAt: number}} Problem.
 */
export function problemFrom( error ) {
	if ( error?.data?.reason && error?.message ) {
		return {
			reason: error.data.reason,
			message: error.message,
			retryAt: error.data.retryAt ?? 0,
		};
	}
	return {
		reason: 'failed',
		message: __(
			'Something went wrong. Your progress is saved. Try again.',
			'showfm'
		),
		retryAt: 0,
	};
}

/**
 * What the problem notice offers: `reconnect`, `retry`, `refresh`, `restart` or nothing.
 *
 * @param {string} reason Problem reason.
 * @return {string} Action.
 */
export function problemAction( reason ) {
	switch ( reason ) {
		case 'not_connected':
		case 'connection_lost':
			return 'reconnect';
		case 'busy':
			return 'refresh';
		case 'reconnected':
			return 'restart';
		case 'stale':
		case 'invalid_choice':
		case 'swapped':
		case 'confirm':
		case 'unreleased':
		case 'edited':
		case 'no_copy':
		case 'trashed':
			return '';
		default:
			return 'retry';
	}
}

/**
 * Whether the tab should carry on a scan or swap by itself: one is under way, this admin
 * may run it, the admin didn't pause it, nothing is wrong, and for a swap, this admin
 * confirmed it.
 *
 * @param {Object} view The view.
 * @return {string} `scan`, `swap`, or '' to wait.
 */
export function resumeStep( view ) {
	if ( ! view?.connected || view.problem ) {
		return '';
	}
	if ( view.lease && ! view.lease.mine ) {
		return '';
	}
	if ( view.phase === 'scanning' && ! view.scan?.stopped ) {
		return 'scan';
	}
	// Only the admin who confirmed a swap carries it on without confirming again.
	if ( view.phase === 'swapping' && view.swap?.mine ) {
		return 'swap';
	}
	return '';
}

/**
 * What is read out as a scan or swap goes: "Scan 50% done. Found 17 embeds so far."
 *
 * @param {Object} view The view.
 * @return {string} Text.
 */
export function progressText( view ) {
	if ( view.phase === 'swapping' ) {
		return sprintf(
			/* translators: 1: per cent done, 2: posts changed so far. */
			__( 'Swap %1$s%% done. %2$s posts changed so far.', 'showfm' ),
			percent( view.swap.checked, view.swap.total ),
			formatCount( view.swap.posts )
		);
	}
	return sprintf(
		/* translators: 1: per cent done, 2: embeds found so far. */
		__( 'Scan %1$s%% done. %2$s embeds found so far.', 'showfm' ),
		percent( view.scan.checked, view.scan.total ),
		formatCount( view.scan.found )
	);
}

/**
 * The confirm text for carrying on a swap another admin started.
 *
 * @param {Object} swap The view's swap.
 * @return {string} Text.
 */
export function resumeText( swap ) {
	return sprintf(
		/* translators: 1: the admin who started the swap, 2: posts left, 3: posts in the swap. */
		__(
			'%1$s started this swap. %2$s of %3$s posts are still to change.',
			'showfm'
		),
		swap.by,
		formatCount( swap.total - swap.checked ),
		formatCount( swap.total )
	);
}
