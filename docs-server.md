# Server blocks (WP-2a)

Run `npm ci`, `npm run build` and `composer install` before starting WordPress.
`npm run zip` builds the editor entry point and copies every file from the exact
`@showfm/embed@1.8.0` CDN distribution. `npm run test:assets` compares file lists
and SHA-256 hashes, including locales and future chunks. The package's MIT
licence is in `assets/showfm-embed-license.txt`. The package builds hls.js into
`chunks/hls-*.js`; the licences and notices of the third-party code in the bundle are in
`assets/showfm-embed-third-party-notices.txt`, which the same script holds by its SHA-256
(see docs-release.md). WordPress supplies the editor's React
and block libraries through the generated dependency file.

The four dynamic blocks are `showfm/player`, `showfm/episodes`, `showfm/play` and
`showfm/transcript`. Element attributes use their literal names, including
`heading-level`, `mini-player` and the list's `variant` (never `style`). `episode`
and `podcast` are UUIDs in blocks. The shortcode also accepts a podcast slug.
The editor controls are deliberately deferred to WP-2b; existing attributes can
be previewed through ServerSideRender.

The insertion snapshot is an object with `title`, `listenUrl` and `audioUrl`.
Both snapshot URLs must use HTTPS. Save sanitisation removes other schemes,
and rendering applies the same rule to existing content.
The inserting editor must only populate audio for an already public episode and
must never put scheduled/private titles or URLs into a public snapshot. There
is no snapshot JSON-LD: schema data comes only from the public API cache.
The render callback never fetches. Missing/stale entries schedule WP-1's single
cron event with jitter; a cached 403/404 suppresses the entire element and its
snapshot. A per-episode marker also suppresses that episode in cached lists and
latest-player output.

Examples:

```text
[showfm episode="11111111-2222-4333-8444-555555555555" size="compact"]
[showfm type="episodes" podcast="my-show" variant="minimal" count="5"]
[showfm type="play" episode="11111111-2222-4333-8444-555555555555" variant="label"]
[showfm type="transcript" episode="11111111-2222-4333-8444-555555555555" for="player-one"]
```

`showfm/episode` binds `args.key` values `title`, `description`, `published_date`
and `season_episode`. It resolves `showfm/episode` context first, otherwise
`postId` and `_showfm_episode_id`. Meta writes require the ability to edit the
post and are sanitised to UUIDs. The custom binding source reads only public
cached fields, not the protected meta through core's post-meta binding source.
For heading and paragraph content, the source escapes plain text once. Core
sanitises the result with `wp_kses_post()` and preserves those escaped entities.

The site options are `showfm_show_credit` (boolean, false) and `showfm_json_ld`
(boolean, true). Both are registered with sanitisation but have no admin screen.
A post author cannot enable credit without the site option. The environment (see
`Environment` and the `showfm_environment` filter) selects the API for both PHP and
browser requests; per-post origins cannot send visitors to a different API. Theme primary colour and body font map to
`--showfm-accent` and `--showfm-font`; block overrides are inline on the element.
Colour, typography and spacing supports also map to the corresponding
`--showfm-*` variables, with normal WordPress wrapper styles retained.

WordPress core owns oEmbed fetching/caching; this is distinct from cache-only
block/shortcode rendering. Both subdomain and legacy path listen URLs register
against the site's configured API endpoint. The provider validates the paths. Recognised episode/latest iframe responses are
converted to local players when output, so credit preferences, cached fallbacks
and the bundled-script policy apply to oEmbed as well.

## Cache changes and page caches

`Cache::refresh()` and `Cache::store()` call `Cache::purge_posts()` when an entry's data or
state changes, including the first fill. It runs `clean_post_cache()` for published,
scheduled and private posts that name the episode or show in a show.fm block or shortcode,
for posts that show such a synced pattern, and for synced posts by `_showfm_episode_id`, at
most 200 of each. SQL only prefilters. WordPress's block parser and shortcode regex confirm
each candidate, read in pages in ID order, and at most 2,000 candidates are read for one
change. Page-cache plugins that hook `clean_post_cache` then purge the old render.

In click mode a Transcript block renders nothing when the cached public episode has no
transcript. A Transcript block with its own height sets `--showfm-height` to the height plus
57px (the search row and border), which the package's facade and fallback reserve.

## What the Player reads in the browser

Three optional parts of an episode's details change the Player in the browser only. The
server render is the same with or without them: the fallback link, the `<audio>` and the
JSON-LD describe the audio episode, and `tests/phpunit/test-embeds.php` holds that.

- `links.report` (1.8.0): the Player, standard and compact, gets a "More options" button
  with "Report this episode", a link to show.fm's report form that opens in a new tab.
  Without the link there is no button. The package has no attribute to turn it off.
- `video` (1.8.0): the standard Player plays the video in the same reserved height. The
  poster loads with the Player; the playlist and segments load at the first press of Play,
  and so does `chunks/hls-*.js`, except in Safari and in every browser on iPhone and iPad,
  which play the video themselves. The compact Player plays the audio. With a video, the
  Transcript button is not offered under the player, so `transcript="on"` and `"open"`
  offer no button; `"reader"` keeps its button on the picture, and a Transcript block
  still shows the transcript. The video's captions take the button's place only when
  `video.captions` is true: a video without captions gets no Captions button and nothing
  else in its place. Caption files load from the video's host while captions are on. The
  Captions button keeps the viewer's choice in `localStorage` as `showfm.captions`. If the
  video can't play, the Player plays the audio and says so, and the Transcript button
  comes back. The package has no attribute to turn video off.
- `people[].photo_url` (1.7.0): only the transcript reader shows the photos. The package
  loads each from the address given, whatever its host, so the readme and the privacy text
  do not call them show.fm's files.

`transcript="reader"` and `speaker-photos` (`on` or `off`) are Player attributes from
1.7.0. `Attributes::clean()` accepts them on the Player only, for the shortcode and for a
block's attributes, as it does `transcript="open"`. The editor has no control for either.
`reader` makes the Transcript button open a full-screen modal reader, which loads the
speakers' photos when it opens; `speaker-photos="off"` shows initials and loads none.

`tests/e2e/video-and-report.spec.js` checks all of this against fixture answers.

## Verification and current package limitations

`npm run fixtures` calls the pinned server renderers on all shared package
fixtures plus hostile inputs in `tests/fixtures/parity-inputs.json`. Commit the
result; CI regenerates and rejects a diff. PHPUnit compares every output byte,
including serialised JSON-LD. Run single-site and multisite PHPUnit plus the
Playwright no-JavaScript fallback test.

The pinned 1.8.0 package registers all four elements (`showfm-player`, `showfm-episodes`,
`showfm-play` and `showfm-transcript`), loading the list, play button, transcript and video
code, and hls.js, from `chunks/` next to `v1.js`. With "Load players only after a visitor clicks" on, the front end
enqueues the package's self-hosting `click-loader-local.js` instead of `v1.js`. It names no
host. It takes `v1.js` from `window.showfmEmbedSrc`, which an inline script set by
`Assets::register()` sets before it, then from `data-src`, which `Assets::loader_tag()` adds
to the loader's own tag only. With neither it does nothing and the fallback stays. Script
optimisers can drop `data-src` or run the loader without `document.currentScript`, but they
keep inline scripts, so the global still works. The package's CDN `click-loader.js` is
left out of the zip (`.distignore`), and `scripts/check-zip.mjs` fails if any shipped script
names embed.cdn.media. Its
facades ("Play podcast episode", "Load episodes", "Load transcript") add the local `v1.js`
on the first press. The editor always enqueues `v1.js`. `tests/e2e/click-to-load.spec.js`
checks every block: a facade, no request before the click, and an upgrade after it. It also
rewrites the page as an optimiser might: `data-src` stripped, the global dropped, both, and the
loader run as a module without `currentScript`. Every element also carries `platform="wordpress"`
(`Attributes::clean()` on the server, `elementAttributes()` in the editor). From 1.6.0 the
package hides "Powered by show.fm" for `credit="off"` only when the show's plan allows it,
unless `platform="wordpress"` is set, so the plugin's default (`credit="off"`) hides it for
every show and the Display tab's opt-in shows it. `tests/e2e/credit.spec.js` checks both on
a free show. The parity fixtures cover the three functions the PHP port has
(`renderEpisodeHTML`, `renderEpisodeListHTML`, `episodeJsonLd`); `renderTranscriptHTML` is
not ported, because the plugin never fetches a transcript in PHP. Public podcast UUID lookup and list filters depend on APP-4
reaching the selected API environment. No production deployment is part of this
change.
