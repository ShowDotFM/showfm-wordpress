/**
 * Settings the plugin prints before the editor script (`Editor::enqueue`). Nothing secret.
 */
const DEFAULTS = {
	connected: false,
	privateData: false,
	reconnect: false,
	canConnect: false,
	connectUrl: '',
	appUrl: 'https://my.show.fm',
	api: 'https://api.show.fm',
	// The environment's listen domains and media hosts (`Environment` on the server).
	listenRoots: [ 'show.fm' ],
	mediaHosts: [ 'm.cdn.media', 'media.podcasterplus.com' ],
	// The environment's booking host, or null when it has none.
	bookingHost: 'https://book.show.fm',
	// The site's "Load players only after a visitor clicks" setting.
	loadOnClick: false,
};

/**
 * The editor settings, with safe defaults when the inline script is missing.
 *
 * @return {typeof DEFAULTS} Settings.
 */
export function getSettings() {
	const fromPage =
		typeof window !== 'undefined' && window.showfmEditor
			? window.showfmEditor
			: {};
	return { ...DEFAULTS, ...fromPage };
}
