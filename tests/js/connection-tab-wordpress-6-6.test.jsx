/**
 * The Connection tab's tests once more, with the Button of WordPress 6.6: what the tab does
 * with a button while a request runs has to hold there too.
 */
import { vi } from 'vitest';

import './connection-tab.test.jsx';

vi.mock( '@wordpress/components', async ( original ) =>
	( await import( './wordpress-6-6' ) ).components( await original() )
);
