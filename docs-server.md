# Server blocks (WP-2a)

Run `npm ci`, `npm run build` and `composer install` before starting WordPress.
`npm run zip` builds the editor entry point and copies every file from the exact
`@showfm/embed@1.11.0` CDN distribution. `npm run test:assets` compares file lists
and SHA-256 hashes, including locales and future chunks. The package's MIT
licence is in `assets/showfm-embed-license.txt`. The package builds hls.js into
`chunks/hls-*.js`; the licences and notices of the third-party code in the bundle are in
`assets/showfm-embed/THIRD-PARTY-NOTICES.txt`, which the package ships and the same script
holds byte for byte with the other files (see docs-release.md). WordPress supplies the editor's React
and block libraries through the generated dependency file.

The four dynamic player blocks are `showfm/player`, `showfm/episodes`, `showfm/play` and
`showfm/transcript`. The two booking blocks, `showfm/booking` and `showfm/booking-receipt`,
are dynamic too and are described under [Booking blocks](#booking-blocks): nothing in the
rest of this section (snapshots, the cache, JSON-LD) applies to them. Element attributes use their literal names, including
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
[showfm type="booking" link="https://book.show.fm/my-show/guest-interview"]
[showfm type="booking-receipt"]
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

## Booking blocks

`Embed::render()` sends both types to `Embed::booking()`, which reads its own attributes, the
environment's booking host and the "Load players only after a visitor clicks" setting, and
nothing else: no cache, no connection, no site key, and nothing from the visitor's request
(`$_GET`, `$_POST`, cookies, headers). It sends no request. On one site with one set of
settings, the same attributes always give the same HTML.

The plugin's own code sends nothing from the server for either type. WordPress itself checks
the links in a post each time the post (not a page) is published or saved, and the plugin
keeps a block's saved address out of those checks: see
[What WordPress asks when a post is published](#what-wordpress-asks-when-a-post-is-published).

| Type              | Attributes (`Attributes::names()`) | Output                                                                                   |
| ----------------- | ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `booking`         | `link`, `theme`, `accent`, `lang`  | `<showfm-booking link="…">` around a link to the booking page ("Book a time on show.fm") |
| `booking-receipt` | `theme`, `accent`, `lang`          | `<showfm-booking-receipt>` around `<p>Thanks. Your request has been sent.</p>`           |

- `Attributes::booking_link()` keeps a link only when it is a booking link's address on the
  environment's booking host: https, that host exactly, no port, no sign-in part (nor a
  colon or an at sign with nothing beside it), and a path of the show and the link (`[a-z0-9-]`, 1 to 100 characters each). A trailing slash, a
  query and a fragment are dropped, and `show/link` alone is accepted. The element gets the
  address written out in full. A form without such a link prints nothing.
- `theme` is `light` or `dark`, `accent` a hex colour, `lang` letters, digits, hyphens and
  underscores. No other attribute reaches either element: not `host`, `api`, `load`, `id`,
  `credit` or `platform`, and nothing a post author adds.
- The thank-you element is empty on the server. The package's element reads the reference a
  booking link adds to the page's address (`?showfm_receipt=…`), takes it out of the address
  and asks the booking host in the visitor's browser. The plugin never reads that parameter,
  so the page is the same for every visitor and a page cache holds nothing about a guest.
  `tests/phpunit/test-booking.php` renders every attribute set with and without request
  values and compares the bytes.
- `Environment::booking()` is the booking host: `https://book.show.fm` in production. An
  environment given through `showfm_environment` may add `'booking' => 'https://…'` (an https
  origin). Without one, or with null, `''` or false for it, it has no booking host: both
  types print nothing, and production's host is never used in its place. An environment
  that is not production and names production's booking host gets none either. Any other
  value that is not an https origin makes the whole environment invalid, as a bad `api`
  does, but for a booking value with an at sign, or with a colon and no port, in its host
  part (two bullets down). Outside production the elements also get `host="…"`.
- "Production" there means `Environment::PRODUCTION` exactly: the same API, app and listen
  domain, and the same media and embed hosts in the same order. A value that differs in any
  of them, even by the order of two hosts, is another environment, and has a booking host
  only if it names one of its own.
- `Environment::origin()` reads `api`, `app` and the `SHOWFM_API_URL` constant as it always
  has: `https://host:`, a colon with no port, is read as `https://host`. The booking origin
  is read more narrowly: with a colon and no port, or with an at sign, in its host part the
  environment has no booking host, and its other parts stand.
- With "Load players only after a visitor clicks" on, both elements get `load="click"` and the
  page loads `click-loader-local.js` as for every other block. The package draws no button
  for them: they show their fallback and ask the booking host nothing until the site's
  consent tool runs `showfm.load()`. The plugin adds no button of its own.
- `Theme::global_css()` names both tags, so the theme's accent and font reach them, and the
  blocks' colour, typography and spacing supports map as for the other blocks.

### The thank-you page and its routes

`Booking` keeps two options: `showfm_thank_you_page` (the id of the page the plugin made) and
`showfm_report_thank_you_page` (false until an administrator turns it on). `Booking_Endpoint`
adds three routes for the settings screen's Booking tab, all with the `wp_rest` nonce:

| Route                                         | Needs                                | Does                                                                                                       |
| --------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `GET showfm/v1/admin/booking`                 | `manage_options`                     | The tab's data. Reading changes nothing.                                                                   |
| `POST showfm/v1/admin/booking/thank-you-page` | `manage_options` and `publish_pages` | Makes the page (201), or answers with the one already made (200). Takes no arguments.                      |
| `POST showfm/v1/admin/booking/report`         | `manage_options`                     | Saves `report` (a boolean, required; anything else is a 400). `true` only while connected (409 otherwise). |

- The page is published, titled "Thank you", holds `<!-- wp:showfm/booking-receipt /-->`
  alone, and is always a new post: WordPress gives it a free slug, and no existing page is
  read or changed. Nothing in the request is used for it.
- A second press answers with the same page while it exists, is a page and is not in the
  bin, whatever its owner has since done to it. A page that is gone is replaced by a new
  one. An options lease (`showfm_thank_you_page_lock`) keeps two presses at once from making
  two pages: the second gets a 409 and can press again.
- Where the environment has no booking host the route answers 409 and makes nothing.
- `Health::payload()` adds `thank_you_url` only when the choice is on, the page is published
  and `Sync::validate_post_url( get_permalink( $page ) )` passes: https, on the host of
  `home_url()` (the address the plugin registers with show.fm), under its path for a site in
  a subdirectory, with no port, sign-in part or fragment. Otherwise the field is left out of
  the body altogether. The uninstaller removes both options and keeps the page.
- The choice belongs to the connection it was made on. Disconnecting removes it
  (`Connect::teardown()`), and so does saving credentials for another site over the current
  ones, so a later connection reports nothing until an administrator turns it on again. A
  key refresh for the same site keeps it. Deactivating keeps it, as it keeps the connection.
  `Connection::save()` keeps it only when the stored credentials can be read and are for the
  same site: over credentials that cannot be read (changed salts, a copied database, a
  damaged value) and on a first connection it is removed. The report route refuses to turn
  it on while the site is not connected (409, `showfm_not_connected`), and always accepts
  turning it off.
- So that show.fm does not wait a day, `Health::schedule_soon()` queues one single event,
  `showfm_health_soon`, 60 seconds out. It runs `Health::run()`, the daily report's own
  function: the body is read when it runs, and a refusal is handled as the daily report's
  is (after a 429 the client sends nothing until Retry-After has passed; nothing retries).
  At most one such event waits at a time. Nothing is queued when the site is not connected,
  or when the daily report is itself due within five minutes. The daily event is never
  moved. The event is in `Plugin::CRON_HOOKS`, so disconnecting, deactivation and uninstall
  clear it.
- What queues it: `Booking::set_reporting()` when the choice changes, either way; and,
  while the choice is on, the page being made, published, unpublished or binned
  (`transition_post_status`), deleted (`deleted_post`), the page or a page above it getting
  a new slug, parent or post type (`post_updated`), the permalink structure changing
  (`permalink_structure_changed`), and the front page setting changing
  (`update_option_show_on_front`, `update_option_page_on_front`). A change to the site's
  own address is left to the daily report.

## What WordPress asks when a post is published

The plugin's render path sends no request. WordPress itself checks the links it finds in a
post. Each time a post is published, or saved while published, WordPress queues its own
checks of the post's links (`_publish_post_hook()` on `publish_post`) and its next cron run
makes them. A page queues none.

WordPress's link finder (`wp_extract_urls()`) reads the whole content, block comments
included, so it reads the addresses a block saves as well:

| The post holds                                                                                            | What WordPress's link finder reads from it                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A Booking form, as a block or a shortcode                                                                 | The booking link's address.                                                                                                                                                       |
| A Player, Play button or Transcript set to an episode                                                     | One address made of two: the snapshot's listen address with its audio address still attached (`https://<show>.show.fm/e/<episode>","audioUrl":"https://<media host>/<file>.mp3`). |
| The same, for an episode whose snapshot has no audio address                                              | The listen address.                                                                                                                                                               |
| The same, for an episode whose page is not on a show.fm address: its snapshot has the audio address alone | The audio file's address, one whole address.                                                                                                                                      |
| An Episode list, or a Player set to the latest episode                                                    | The show's address. WordPress's checks skip an address with no path and no query (`https://<show>.show.fm`), and ask one with a path (`https://show.fm/<show>`).                  |
| A Booking thank-you, and every other `[showfm]` shortcode                                                 | Nothing: they hold no address.                                                                                                                                                    |

Up to 1.1.0 WordPress then checked those addresses as it checks a link an author wrote. It
asked the show's host for the address made of two and, because that address ends like an
audio file, stored it on the post as an `enclosure` of type `audio/mpeg`, whatever the host
answered. The site's feed printed that entry with the quotes taken out:
`<enclosure url="https://<show>.show.fm/e/<episode>,audioUrl:https://<media host>/<file>.mp3" length="0" type="audio/mpeg" />`.
For a snapshot with the audio address alone it asked the media host, and stored the audio
file's address as an enclosure like any other.

`Link_Checks` (`includes/class-link-checks.php`) keeps the plugin's addresses out of the
checks, and removes what was stored:

- **Which addresses are the plugin's own.** `Link_Checks::own()` runs WordPress's link
  finder on the post's content twice: as it is, and with the comments of the plugin's blocks
  (`<!-- wp:showfm/… -->`) and its `[showfm …]` shortcode tags taken away. What the first
  reading has and the second has not is the plugin's own. An address that is also written
  elsewhere in the post (in a paragraph, in another block, as plain text) is in both
  readings, so it is not the plugin's own, and WordPress checks it as before. A shortcode
  written between doubled brackets for a reader, and the text between a shortcode's opening
  and closing tags, are the author's. Saved content is never changed.
- **Where a block's comment ends.** A comment is taken with its attributes, from the first
  brace to the last one before the comment's end, and a comment ends at its first `-->`.
  The editor never saves `-->` inside a block's attributes: it writes two hyphens as
  `\u002d\u002d`. A comment changed by hand, whose attributes are not closed where it ends or
  hold `-->`, is not taken for one of the plugin's. WordPress checks what it reads there, as
  it did up to 1.1.0, and nothing that follows such a comment is taken along with it.
- **Where they are taken out.** On `pre_ping` (the pingback check) and `enclosure_links`
  (the enclosure check): the two places where WordPress uses what its link finder read.
  Both hooks name the post, and the plugin reads that post's stored content. Every other
  link in the list, and what another plugin adds on those hooks, is passed on as given.
- **What is left alone.** Trackbacks go to the addresses an author gave in the post's "Send
  trackbacks to" field, not to links found in the content. The update services request is
  about the site. WordPress sets and clears its own marks (`_pingme`, `_encloseme`) as
  before. Every way of saving goes through the same two hooks: the editor's REST requests,
  XML-RPC, a scheduled post when its time comes. WordPress never checks a revision.
- **What was stored before.** `Link_Checks::clean()` removes an `enclosure` entry only when
  two things both hold. The entry's address, its first line, has a double quote in it: no
  single address has one. And that address is, character for character, one that `own()`
  gives for the post's content as it is now, in the form WordPress stored it: without its
  fragment, and without the backslashes a block comment writes in an address (`\/` for a
  slash, `\u0026` for an ampersand, `\u002d\u002d` for two hyphens), which WordPress read as
  part of the address and dropped when it stored the entry. Anything else is left: an
  enclosure from another plugin or the author, an entry whose block has since been taken
  out of the post, and an entry for the audio file alone. That last one is one whole
  address, which a podcasting plugin or the author could have stored for the same file, so
  it stays, and the feed prints it, for as long as the block is in the post. (WordPress
  itself removes an entry whose link is no longer in the post, at its own check after the
  post is next saved while published.) It runs for a post each time the post is saved
  (`wp_after_insert_post`), and removes an entry by its row id.
- **Existing posts.** Once per site, `Link_Checks::schedule()` (on `init`) looks, with one
  query, for an `enclosure` row that has a double quote in it. A site with none is marked
  done in the option `showfm_enclosure_cleanup`, and nothing is scheduled for it. Otherwise
  the WP-Cron event `showfm_enclosure_cleanup` looks at up to 200 such rows a run, in the
  order of their row ids, removes the ones the rule above names, notes the last row id in
  the option and asks for the next run a minute later, until a run finds fewer than 200.
  The minute is not always kept: WP-Cron takes an event off its list before it runs it, and
  a request that reaches `init` in that moment queues the next run for at once. A run is
  200 rows at most either way. A site whose only quoted rows are another plugin's gets the
  runs too, and they remove nothing. A row is removed by its id, so a second run, or two
  runs at once, remove nothing more. On a
  network each site has its own option and its own event, started by that site's own
  requests. Deactivating clears the event, and uninstalling removes the option.

The checks, as WordPress 7.2 makes them for a link an author wrote:

| Check                                                     | Request                                                                                                                                                                                                                                         | When                                                                                                                                                                                                                                         |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Enclosure (`do_enclose()`)                                | One `HEAD` per address.                                                                                                                                                                                                                         | Always.                                                                                                                                                                                                                                      |
| Pingback (`pingback()`, `discover_pingback_server_uri()`) | A `HEAD`, then a `GET` of the same address when the answer is a web page whose headers name no pingback address. When the answer names one, a `POST` to that address (`pingback.ping`) that holds the post's own address and the address found. | With "Attempt to notify any blogs linked to from the post" on (Settings > Discussion, on by default), and only where the environment type is `production`: WordPress 7.1 and later send no pingbacks on `local`, `development` or `staging`. |
| Update services (`generic_ping()`)                        | A `POST` to each address under "Update Services" (`https://rpc.pingomatic.com/` by default), and a second when the first is not accepted. It is about the site and holds no link from the post.                                                 | Only where the environment type is `production`.                                                                                                                                                                                             |

The enclosure request and the pingback `HEAD` and `GET` carry
`WordPress/<version>; <the site's address>` as their user agent, and nothing from the post
but the address. The pingback `POST` goes to the address the answer named, and holds the
post's own address beside the address found.

The browser tests hold the test site's server to this.
`tests/e2e/plugins/showfm-e2e-guard` is on in the wp-env tests site from the start
(`.wp-env.json`). It lets a request to the site itself through, leaves alone a request that
another test plugin answered, answers a show.fm API request that no fixture answered with
"not found", and refuses every other request. It keeps WordPress's link checks from starting,
and runs any that are queued all the same at the end of the request that queued them, so
that they meet the refusal while the post is still there. One test turns the checks on for
itself: `tests/e2e/link-checks.spec.js` publishes a post that holds every block beside one
link an author wrote, and only that link is asked. Each answered or refused request
goes on a list. The run's global setup (`tests/e2e/global-setup.js`) checks that the guard
refuses and empties the list, and the global teardown (`tests/e2e/global-teardown.js`)
writes the list to `artifacts/outgoing-requests.json` and fails the run if one request was
refused. WordPress's own calls to `api.wordpress.org`, `downloads.wordpress.org`,
`planet.wordpress.org` and `wordpress.org` are refused too, listed apart, and do not fail
the run.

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

The fallback of a Player (standard and compact) and of a Play button is the episode's link
and an `<audio controls preload="none">`. `Fallback` writes it as the package does, which
from 1.10.0 names the audio player after its episode: `aria-label` with the title, escaped,
after `src`, or no name when the title is empty or only spaces, tabs and line breaks. A page
with several then reads as several named players. Before the package did so, `Embed` added
the name itself.
In `assets/blocks.css` the audio player is never wider than its place. That also holds once
the element is defined and still shows the fallback: the Play button's own code is a
separate file (`chunks/play-*.js`), and until it has loaded, or when it can't be, the
fallback stays.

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

The pinned 1.11.0 package registers all six elements (`showfm-player`, `showfm-episodes`,
`showfm-play`, `showfm-transcript`, `showfm-booking` and `showfm-booking-receipt`), loading the
list, play button, transcript, video and booking code, and hls.js, from `chunks/` next to
`v1.js`. A page with no booking element never loads the booking chunk. With "Load players only after a visitor clicks" on, the front end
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
checks every player block: a facade, no request before the click, and an upgrade after it.
`tests/e2e/booking.spec.js` checks the booking blocks in that mode: the fallback, the click
loader and not `v1.js`, and no request to the booking host. It also
rewrites the page as an optimiser might: `data-src` stripped, the global dropped, both, and the
loader run as a module without `currentScript`. Every player element also carries `platform="wordpress"`
(`Attributes::clean()` on the server, `elementAttributes()` in the editor). The two booking
elements carry no `platform` and no `credit`: they have no credit to show. From 1.6.0 the
package hides "Powered by show.fm" for `credit="off"` only when the show's plan allows it,
unless `platform="wordpress"` is set, so the plugin's default (`credit="off"`) hides it for
every show and the Display tab's opt-in shows it. `tests/e2e/credit.spec.js` checks both on
a free show. The parity fixtures cover the three functions the PHP port has
(`renderEpisodeHTML`, `renderEpisodeListHTML`, `episodeJsonLd`); `renderTranscriptHTML` is
not ported, because the plugin never fetches a transcript in PHP. Public podcast UUID lookup and list filters depend on APP-4
reaching the selected API environment. No production deployment is part of this
change.
