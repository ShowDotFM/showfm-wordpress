# Embed migration engine

I added the migration service and WP-CLI command for WP-5a, and the Migrate tab under
Settings > show.fm for WP-5b. Both drive the same engine and report store. For issue #16 I
extended both to custom post types, added the plugin's own Undo, and put the block for a
metadata-only player where the old plugin showed its player.

## Usage

Connect the site first, then run as a site administrator who can edit the affected posts.
On multisite, add `--url=<site>` to each command. Each site's credentials, cursor and report
are separate.

```sh
wp showfm migrate-embeds --dry-run --user=admin
wp showfm migrate-embeds --dry-run --post=42 --format=json --user=admin
wp showfm migrate-embeds --dry-run --batches=1 --user=admin
wp showfm migrate-embeds --dry-run --resume --user=admin
wp showfm migrate-embeds --reset --user=admin
wp showfm migrate-embeds --dry-run --reset --user=admin
wp showfm migrate-embeds --yes --resume --user=admin
wp showfm migrate-embeds --yes --resume --choose=42:1:11111111-2222-4333-8444-555555555555 --user=admin
wp showfm migrate-embeds --undo=42 --user=admin
wp showfm migrate-embeds --undo=42,43 --user=admin
```

`--dry-run` always prevents swaps, including when combined with `--yes`. Without either
mode the command refuses. `--yes`, with or without `--resume`, requires a completed dry
run and applies only that saved report. It never fetches a new catalogue or scans afresh.
`--choose` accepts comma-separated triples, with one-based embed numbers from the report.
Every choice must name a candidate of that exact ambiguous embed in a safely scanned post.
Unmatched items and posts with overlapping or shared-wrapper ranges cannot be chosen.
If a batch limit interrupts scanning, no swaps run until the scan is complete.
`--post=<id>` accepts a published post of any post type the scan covers (see Post types).

`--undo=<ids>` changes swapped posts back to the copy saved before their swap (see Undo). It
is used on its own, needs an administrator who can edit each post, and needs no connection.
Each post is reported on its own line; a post that can't be changed back is a warning with
the reason, and the command then ends with an error.

Catalogue pages and both API cursors survive request failures. Resume with `--dry-run
--resume` after the stored `retry_at` time; 429 honours `Retry-After`, other failures wait
at least five seconds. Successful pages are not fetched again. The active report remains
available until its replacement catalogue is complete. Pending acquisition is bound to
the connection and post restriction. After a reconnect with a different key, the next
scan automatically discards the obsolete pending run and its pages before fetching anew.
`--reset` discards pending acquisition without HTTP, even when disconnected, while keeping
the active report, posts and revisions. It requires `manage_options`. Combine it with
`--dry-run` to discard pending pages and start a fresh scan; it cannot be combined with
`--yes`, `--resume` or `--choose`. Resetting does not bypass the API's site-wide rate limit.
A successful new run removes earlier report rows and catalogue pages in batches of 50;
a failed new catalogue leaves the active report intact.

The table lists each embed's source, status, matching method, candidates and undo revision.
JSON emits one document with `run`, `complete` and `reports`, streaming post records rather
than building an array of every post. The stored report contains the same evidence and
revision URL. The URL is empty where WordPress has no revision screen for the post (see
Undo). A successful new catalogue replaces the previous report and removes old run options,
but leaves the saved copies and their undo records intact, so Undo still works afterwards. Posts without embeds create no report rows; scan
errors remain visible. Reports and catalogue pages are local options with autoload disabled;
uninstall removes them with the plugin's existing namespace cleanup.

## Engine boundaries

- `Migrator::start()`, `batch()` and `swap()` require a connection and `manage_options`.
  Each post also needs `edit_post`. `Migrator::undo()` needs `manage_options` and
  `edit_post`, but no connection. CLI without `--user` has no implicit permission.
- `Migration_Scanner` selects published IDs of the run's post types (see Post types) in
  ascending batches of 50, with a starting upper ID bound and a cursor saved after each
  post. Deleting an earlier post does not shift subsequent results. The type list reaches
  the query through `$wpdb->prepare()` placeholders.
- `Migration_Detectors` returns host, source, one-based embed number, byte offset and
  length, plus available audio URL, provider episode/show IDs and title/date/GUID hints.
  It never executes shortcode, script or oEmbed content. Literal examples, ordinary
  links and block metadata comments are ignored. Single-episode embeds can use the post's
  title/date; multiple external players cannot borrow one title for all their episodes.
  Local SSP references use the referenced published post's metadata and are rechecked at swap.
- Provider episode IDs remain opaque. They are neither show.fm UUIDs nor RSS GUIDs.
  Show/playlist embeds, SSP collections and unsupported PowerPress custom channels remain
  unmatched. There is no fuzzy title matching or HTTP probing of source hosts.
- Matching uses the SHA-256 fingerprint of the normalised source enclosure, then source
  GUID fingerprint or public `rss_guid`, then title with a publication timestamp within
  24 hours in either direction. Stronger ambiguity never falls through to weaker evidence.
  Title/date alone is always ambiguous and requires an explicit choice, even if the embed
  provides a provider show ID. The API has no verified mapping to connected show identities;
  there is no unused auto-approval path.
- Enclosure normalisation follows app provenance contract version 1: retain the scheme,
  path case, dot segments and Unicode; remove credentials, query and fragment; normalise
  authority and percent escape case; strip only the listed tracking prefixes. Query removal
  can merge different sources, so duplicate fingerprints remain ambiguous. GUIDs only lose
  surrounding ECMAScript whitespace. IDN authority matching requires PHP's `intl` extension;
  without it IDNs fail closed rather than produce a different fingerprint.
- One in-memory catalogue index is shared across embeds and batches in a run. Only the
  keyed podcast and episode list endpoints are requested, with at most 50 rows per page.
  No per-episode detail requests or remote enclosure probes are needed.
- Detection uses a bounded token walk, with a 2 MiB post, 16 KiB tag/comment/shortcode and
  10,000-token limit. The scanner counts visited candidate `<` and `[` starts, including
  text comparisons and unmatched brackets. Exceeding the cap reports the 10,000-token limit
  explicitly and accepts no embeds from that post; shorten or split it before rescanning.
  Ordinary text such as `Price is < 5` does not require a closing tag. Malformed markup and
  PCRE failures produce scan errors, never clean reports. Two players inside one core wrapper make the post ambiguous and cannot be swapped.
- Swaps splice only detected byte ranges and use WordPress's block-comment serialiser
  for `showfm/player` UUIDs and snapshots. A complete core HTML/shortcode/oEmbed wrapper
  around a sole player is replaced as one unit. Captioned wrappers retain the original
  figure, figcaption, inline markup and whitespace around the new block byte for byte,
  outside the removed core wrapper. Other content is never reserialised.
- Metadata-only players have zero-length locations at the start or the end of the post,
  wherever the old plugin is set to show its player (see Placement), and the block is added
  there. Enclosure/audio metadata stays intact for feeds. Migration markers in the block
  snapshot suppress the corresponding automatic PowerPress/SSP content player only while all
  of that post's current legacy metadata URLs have replacement blocks. Removing the block,
  or undoing the swap, restores the original plugin's normal behaviour. Both work the same
  on a custom post type: the filters look at the post, not its type.
- Each existing show.fm block is reported as `already_showfm`. Mixed posts and partial
  migrations still expose every remaining legacy player on the next scan.
- Swaps re-read the row and metadata directly from the database, compare the complete
  evidence (including fields removed from referenced SSP episodes), and atomically update
  only when the original content and relevant post fields still match. An edit made during
  revision creation or at the actual write is refused. Reapplying a successful report is
  idempotent. The engine creates an exact pre-edit revision, even with revision retention
  set to one, by protecting that revision from pruning throughout save notifications.
  The undo row is checked before its link is returned. A post type without revisions, or
  a site with revisions switched off, is swapped all the same: the copy is still written
  and the plugin's own Undo restores it (see Undo). Where WordPress does keep revisions,
  later retention and its own restore follow core rules; a multisite site administrator's
  restore through WordPress's revision screen sanitises legacy scripts, while the plugin's
  Undo puts back the exact bytes.
- Public migration snapshots store only the source fingerprint, never a legacy audio URL
  or its query tokens. Compatibility filters accept unexpected third-party arguments and
  share one parsed marker cache per post/content version, capped at 50 posts per request.
- State changes are serialised by a per-site database session lock. Unsupported lock
  backends refuse migration rather than run concurrently. CLI apply is bound to the run it
  reviewed, so a concurrent new scan cannot silently replace its report.
- No migration job is registered on activation, cron or frontend rendering. The Migrate
  tab's REST routes run one bounded step per request, only when an administrator asks.
  The legacy compatibility filters only inspect local content and metadata.

## Post types

`Migration_Post_Types::covered()` is the one answer to "which post types does Migrate
cover": every registered type that is public, viewable (`is_post_type_viewable()`) and
supports the editor, except `attachment`. On a default site that is `post` and `page`;
with Seriously Simple Podcasting it includes `podcast`. The intro's count, the scan, the
resume, the swap, `--post=<id>` and the tab's wording all use it.

The `showfm_migrate_post_types` filter changes the list, and is the way to leave a type out
or to add one the rule skips:

```php
add_filter(
	'showfm_migrate_post_types',
	static function ( array $types ): array {
		return array_values( array_diff( $types, array( 'product' ) ) );
	}
);
```

Names that aren't registered post types are dropped from the filter's answer. An empty list
means the scan checks nothing and says so.

The list is fixed when a scan starts. It is stored with the pending catalogue and then with
the run (`post_types`), and the count, the scan, a resume and the swap read the stored list,
never the live one. So a plugin activated or deactivated part way through changes nothing
about the run in hand:

- A type registered after the scan started is not scanned, not counted, and the swap
  refuses its posts even if a report for one existed.
- A type that stops being registered is still counted. Its posts are listed under "Check by
  hand" with the reason, and the swap refuses them, because their capabilities and save
  hooks went with the plugin that added them.
- A run stored before the list existed means `post` and `page`.

A post that Publish to WordPress created in a custom post type still reports its block as
`already_showfm`, like any other existing show.fm block.

Large sites: a shop's products are a public type with the editor, so they are counted and
scanned. The intro names the post types and gives the count, and above 5,000 posts it says
the scan can take several minutes in place of "under a minute". Each step still reads 50
posts, and Stop and Resume work as before.

## Undo

Before a swap changes a post, it writes an exact copy of the post as a WordPress revision
row with `_wp_put_post_revision()`, and adds one private post meta row,
`_showfm_migrate_undo`, holding the copy's revision ID and SHA-256 hashes of the content
before and after the swap. Neither holds the key or a legacy audio URL beyond what the post
itself held.

`Migrator::undo()` restores that copy, byte for byte, with the same compare-and-swap write
as the swap. It restores only while the post still holds exactly what the swap wrote. If
the post was edited since, including an edit that lands at the moment of the write, Undo
refuses and says "This post was edited after the swap, so undoing would overwrite that
edit. It wasn’t changed." Taking the edit out again makes Undo work. The record belongs to
the post, not to a scan, so Undo still works after a new scan has replaced the report.

Several swaps of one post undo one at a time, latest first, back to the post as it was
before the first of them. Each swap keeps the earlier records that lead back from the
content the post holds now: one wrote what the post holds, another wrote what that one
replaced, and so on. A record that is not on that chain can never be undone, because the
post was edited in between, so a later swap removes it. If the post was put back to exactly
what an earlier swap wrote, by some means other than Undo, that swap's record is still on
the chain: it is kept, and Undo still reaches the original.

Undo refuses a post in the Trash, as WordPress refuses to edit one: "This post is in the
Trash, so it wasn’t changed. Restore it, then undo." Nothing is written and no save
notification fires. The record and the copy stay, so Undo works once the post is restored.
A post that is a draft, pending or private can be undone.

Undo is offered for every post type, in three places:

- The Migrate tab's results list has an Undo button on each changed post. Where WordPress
  keeps revisions for the post, the "Compare revisions" link stays beside it.
- `POST showfm/v1/admin/migrate/undo` (see REST routes).
- `wp showfm migrate-embeds --undo=<ids>`.

After Undo the report row reads "Changed back". The old plugin's automatic player returns,
because the block that replaced it has gone. Undo fires the usual save notifications
(`post_updated`, `save_post_{type}`, `save_post`, `wp_insert_post`), so page caches clear
as they do after the swap. A post that was changed back is not swapped again from the same
report, in the tab or with `--yes --resume`; a new scan reviews it afresh.

### A swap that is cut short

The post is written before WordPress's save notifications run, and the report is stored
after them. Another plugin's save callback can fail in between, or the request can run out
of time. The post is then changed and has its undo record, but its report still says
`scanned`.

The record carries the scan's hash of the post and the embeds the swap replaced. When the
swap is carried on (Resume in the tab), `Migration_Swap::apply()` recognises a post that
holds exactly what this report's swap wrote, and stores the report as `swapped` without
writing to the post or running the save notifications a second time. The post is listed
under "What changed" with its Undo and the note "This post was changed, but the request
stopped before other plugins had finished saving it. Check the post." It counts as changed,
not as failed.

If a save callback removes or alters the saved copy during the swap, the post is still
reported as `swapped`, because it was changed, with the note "This post was changed, but
another plugin removed or altered the copy saved before the swap, so it can’t be changed
back from here. Review the post." Its undo record is removed, so no Undo is offered for it.

In both cases `wp showfm migrate-embeds` prints the note as a warning and exits non-zero.
In the tab, Undo is offered wherever the post has an undo record, whatever the swap's
outcome was.

### WordPress behaviour this relies on

I checked these in WordPress 7.2 (`wp-includes/revision.php`, `wp-admin/revision.php`),
and the tests in `tests/phpunit/test-migration-post-types.php` prove them on a type
registered as Seriously Simple Podcasting registers `podcast`:

- `_wp_put_post_revision()` has no post type support check, so the copy is written for a
  type without `revisions`.
- `wp_save_post_revision()` returns before saving or pruning when the type lacks
  `revisions` or `wp_revisions_enabled()` is false, so later saves of such a post neither
  add revisions nor remove the copy.
- `wp_get_post_revisions()` returns nothing for such a post, and `wp-admin/revision.php`
  redirects away from it. WordPress therefore offers no way to see or restore the copy
  there, which is why the plugin has its own Undo and gives no revision link.

### Revisions switched off

A site can switch revisions off for every type (`WP_POST_REVISIONS` set to `false`, or a
`wp_revisions_to_keep` filter returning 0). The swap used to refuse such a site. It now
goes ahead: the copy is written the same way, the result has no revision link, and the
plugin's Undo restores it. Refusing was only ever needed because WordPress's revision
screen was the undo.

### What happens to the saved copies

- **Where WordPress keeps revisions for the post**, the copy is ordinary history. It shows
  on the revision screen and stays after an Undo. On a site with a revision limit, the
  plugin keeps a copy that an undo record names out of WordPress's pruning
  (`Migration_Undo::keep()`, on `wp_save_post_revision_revisions_before_deletion`), so a
  later save can't remove it while Undo could still use it. The limit applies to the
  post's other revisions as usual, and to the copy too once it has been restored or its
  record has gone. WordPress applies that filter only on a site with a revision limit,
  after it has saved a new revision, and by then it has loaded the post's metadata itself.
  The records are read from that cache, so a post without one costs no query: a test
  counts the queries of a real save with the filter on and off.
  If something else deletes the copy, Undo says it no longer exists and changes nothing.
- **Where it doesn't** (a type without `revisions`, or revisions switched off), WordPress
  never lists or prunes the copy. The plugin deletes it once it can't be used any more:
  after an Undo, or when a later swap of the same post finds the earlier one can no longer
  be undone. Otherwise it stays, one row per swapped post.
- **Deleting the post** deletes its copies, as WordPress does for any post's revisions.
- **Uninstall** removes the `_showfm_migrate_undo` records with the plugin's other
  `_showfm_*` post meta. It never deletes posts, and it leaves the copies in place: where
  revisions are kept they are still the post's history, and elsewhere they are unseen rows
  that go when their post is deleted. After an uninstall the plugin's Undo is no longer
  available, so undo first if that is what you want.

## Metadata-only players

A metadata-only player has no markup in the post: the old plugin adds it to the content by
itself, from a post meta field (`audio_file` for Seriously Simple Podcasting, `enclosure`
for PowerPress). Before Migrate offers to swap one, it reads that plugin's own settings from
the local options table, with no request, to see whether the plugin shows a player in the
content at all, to whom, and where. Neither plugin needs to be active.

### Whether the old plugin shows a player

`Migration_Legacy::audience()` answers `all`, `members` or `none`:

- **`none`: no player is reported or placed.** Migrate never adds a player where the old
  plugin showed none.
- **`members`: listed under "Check by hand", never swapped.** The old plugin shows the
  player to signed-in members only, and a show.fm Player block would show to everyone. The
  row says so: "Seriously Simple Podcasting shows this player to signed-in members only. A
  show.fm Player would show to everyone, so this post was left as it is. Add a player by
  hand if you want one." The old player keeps showing as before.
- **`all`: offered for a swap.**

The answer is part of the report's evidence, so a setting changed between the scan and the
swap makes the report stale.

| Plugin                      | Shows no player in the content when                                                                                                                                                                                                                                                                                                                      | Members only when                                                                                                                                                                                        |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seriously Simple Podcasting | the post's type is not one of its episode types (`podcast`, plus the types in `ss_podcasting_use_post_types` and any its `ssp_podcast_post_types` filter adds), or `ss_podcasting_player_locations` is stored without `content`                                                                                                                          | `ss_podcasting_player_content_visibility` is `membersonly`                                                                                                                                               |
| PowerPress                  | in `powerpress_general`: `disable_appearance` is set, `display_player` is neither 1 nor 2, `player_function` is 0 or 3 (links only), or the `podcast` feed is in `disable_player`; the episode's own enclosure is saved with `no_player`; or, with `posttype_podcasting`, a custom post type's `powerpress_posttype_{type}` settings leave out `podcast` | with `posttype_podcasting` and `premium_caps`, the `podcast` feed in the `powerpress_posttype_{type}` settings of the post's type has a `premium` capability, for every type but `post` (pages included) |

A player inside the content (a shortcode or a block) is not affected by these settings: it
is in the post, so it is found and swapped as before.

Seriously Simple Podcasting saves each episode's audio file twice: in `audio_file`, and as
an `enclosure` in WordPress's "address, size, type" form. On a post of one of its episode
types, an `enclosure` whose address is also in `audio_file` is therefore that plugin's own
copy, and is never credited to PowerPress. One block stands for the file, and it silences
both plugins' automatic players for it, in case both are active.

One case is left alone: with both plugins active and Seriously Simple Podcasting's content
location off, PowerPress still shows a player from that plugin's `enclosure` copy on an
episode. Migrate reports no player there and changes nothing, so that player stays as it is.

`wp showfm migrate-embeds` lists a members-only player as "Check by hand" and prints the
same reason as a warning.

PowerPress runs on its defaults until its settings are first saved, and WordPress then has
no stored `powerpress_general` option to filter. The plugin also answers
`default_option_powerpress_general` while PowerPress filters the content, so PowerPress's
player is off for a migrated post on such a site too.

### Placement

The block goes where the old plugin showed its player:

| Plugin                      | Setting                                                   | Start of the post     | End of the post           |
| --------------------------- | --------------------------------------------------------- | --------------------- | ------------------------- |
| Seriously Simple Podcasting | option `ss_podcasting_player_content_location`            | `above` (its default) | `below`                   |
| PowerPress                  | `display_player` in the `powerpress_general` option array | `2`                   | `1` (its default) and `0` |

Seriously Simple Podcasting shows its player above the content unless the option is
`below`, so anything else means the start. PowerPress shows it below unless the value is 2;
0 means it adds no player to the page, so there is none to swap (see above).

The placement (`above` or `below`) is part of the report's evidence and each item carries it,
so the dry run shows where the block will go and a setting changed between the scan and the
swap makes the report stale. A report saved by an earlier version of the plugin has no
placement for such a player, so the swap refuses it and changes nothing: "This report was
saved by an earlier version of the plugin, so it can’t be used for this post. Start a new
scan." A block placed at the start is followed by a blank line; one
placed at the end is preceded by one. Two metadata-only players on the same side keep their
order, and a block placed at the start goes before a player that begins the content.

I checked the option names and values against the plugins' published releases, and ran the
whole flow once against both plugins installed on a local site (each setting above, with
the front end checked before the swap, after it and after Undo):

- Seriously Simple Podcasting 3.18.1:
  `php/classes/controllers/class-frontend-controller.php:406-415` reads
  `ss_podcasting_player_content_location` with the default `above` and puts the player
  before or after the content; `php/config/settings/player.php:30-39` defines the setting
  with the values `above` and `below`; line 383 of the controller applies
  `ssp_show_media_player_in_content`; and
  `php/classes/handlers/class-cpt-podcast-handler.php:101-111` registers `podcast` with
  the editor and without revisions. Lines 97-99 add the content filter only when
  `ss_podcasting_player_locations` includes `content` (the settings screen stores an empty
  string when nothing is ticked); lines 389-400 show the player to signed-in users only
  when `ss_podcasting_player_content_visibility` is `membersonly`; line 400 limits it to
  `ssp_post_types()`, which `php/includes/ssp-functions.php:554-585` builds from
  `ss_podcasting_use_post_types`, `podcast` and the `ssp_podcast_post_types` filter; and
  `php/classes/controllers/class-podcast-post-types-controller.php:577-649` writes the
  `enclosure` copy of the audio file.
- PowerPress 11.19.0: `powerpress.php:227` reads `powerpress_general`, lines 342-343
  default `display_player` to 1, line 350 shows nothing for 0, and lines 443-450 put the
  player below for 1 and above for 2; `views/settings_tab_appearance.php:133-147` offers
  the values 1, 2 and 0. Line 230 returns early for `disable_appearance`; lines 307-327
  drop the `podcast` feed for a custom post type whose settings leave it out; lines 362
  and 405 take the `podcast` feed out when it is in `disable_player`; line 407 shows the
  premium message, not the player, when `premium_caps` is on and
  `powerpress_premium_content_authorized()` (lines 6262-6297) says no, which line 6278
  asks of every post type but `post`; line 410 adds no
  player for `player_function` 0 or 3; and line 413 honours the episode's `no_player`.

## Migrate tab

Settings > show.fm > Migrate is a React tab (`src/admin/migrate-tab.jsx`, its screens in
`migrate-screens.jsx` and its words in `migrate-view.js`). It appears only while a
connection is stored, like Publishing. When the key no longer works it shows the intro
with a Connect or Reconnect button that posts the connect form.

The tab follows the design's six screens (intro, scanning, dry-run report, confirm, results,
nothing to migrate) and adds the states the design leaves out (see Design gaps below). Each
new screen moves focus to its heading. A problem moves focus to its notice. "Show more"
moves focus to the first new row. A pick keeps focus on its select, and Cancel in the
confirm dialog returns focus to the Swap button. When Stop or Resume goes away, focus
returns to the heading. Progress is read out politely (`speak()`) each quarter of the way,
not on every step.

### REST routes

All routes are under `showfm/v1/admin/migrate` and need `manage_options`. In the browser
the cookie check needs the `wp_rest` nonce, which `@wordpress/api-fetch` sends. Input is
validated by the route schema: run and episode UUIDs, a known group, post IDs from 1,
offsets from 0 and limits from 1 to 100.

| Route                        | What it does                                                                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /admin/migrate`         | The view: connected, hosts, the post count and the post types' names (`types`), the lease, the phase and its progress, the report summary, the swap summary (with `undone`, the posts changed back) and any saved problem. |
| `POST /admin/migrate/scan`   | One scan step: up to 10 catalogue requests (`Migrator::start()` with a limit), or one batch of 50 posts. `restart` starts afresh.                                                                                          |
| `POST /admin/migrate/stop`   | Pauses the scan and gives the run back, so a reload doesn't carry on by itself.                                                                                                                                            |
| `GET /admin/migrate/rows`    | A page of rows for one group (`ready`, `choose`, `unmatched`, `already`, `review`) or the results (`changed`, `failed`).                                                                                                   |
| `POST /admin/migrate/choice` | Stores or clears the pick for one ambiguous embed, and answers with the view and `choice`, the pick as stored.                                                                                                             |
| `POST /admin/migrate/swap`   | One swap step: up to five posts through `Migrator::swap()`. `confirm` is needed to start a swap or to carry on another admin's.                                                                                            |
| `POST /admin/migrate/undo`   | Changes one swapped post (`post`) back to the copy saved before its swap, through `Migrator::undo()`. Answers with the view and `undone`, the post ID. The admin also needs `edit_post` for it. No connection is needed.   |

A step answers with the view. A refused step is an error with `data.reason` and
`data.view`, the fresh view: `not_connected`, `connection_lost` (the key stopped working
during a scan or swap), `busy` (another admin's run, or another request on the site),
`stale` (the run changed in another tab), `rate_limited` and `unreachable` (with
`retryAt`), `reconnected` (the site reconnected with another key after the scan),
`invalid_choice`, `swapped` (choices are fixed once the swap starts), `confirm` (the swap
needs a confirm first), `unreleased` (the run finished but the lease couldn't be given
back), `edited` (Undo found the post edited since the swap), `no_copy` (Undo found no
saved copy to restore), `trashed` (Undo found the post in the Trash) and `forbidden`.

Undo runs under the same per-site lock as a scan or swap step. It is refused as `busy`
while another admin's scan or swap holds the lease, and as `stale` when the screen shows a
run that has since been replaced.

Rows carry the post's title, link and date, the host, a short reference, how it matched,
the status, and for a pick the candidates' IDs, titles and dates. A changed post's row also
says whether Undo is available (`canUndo`, true while the post has an undo record), whether
it was changed back (`undone`), its revision link where WordPress keeps revisions for it,
and a `note` when the swap was cut short or the saved copy was lost (see Undo). A "Check by
hand" row carries its `reason`. Rows never carry the key,
byte offsets, provenance fingerprints or legacy audio URLs: the reference is the player
address and episode ID, or the audio file's name, never a whole URL with its query.

### One admin at a time

Each step takes or renews a lease (`showfm_migrate_lease`, two minutes) for the admin who
runs it, under the engine's per-site lock. Each site has its own lease. While it is live,
another admin's steps are a 409 `busy` naming the admin, and their tab follows the progress
every five seconds. The lease is given back when the scan or swap finishes or the admin
stops it; a closed tab lets it lapse. Giving it back waits up to five seconds for the site
lock. If the lock stays busy, the step or Stop says so (`unreleased` or `busy`) rather than
failing quietly.

`wp showfm migrate-embeds` takes the same lease for its run, renews it before each batch
and each swapped post, and gives it back when it finishes or stops with an error. Every
path that changes anything, `--reset` and `--undo` included, refuses while another admin
holds it.

A watching tab carries on a scan whose lease lapsed. A swap carries on by itself only for
the admin who confirmed it. Anyone else sees Resume swapping, which asks them to confirm
first; the server also refuses a swap step without `confirm` from anyone but the admin
who confirmed it.

### Reconnecting during a swap

Every swap step checks, under the site lock, that the scan is still current and that the
stored key is still the one the scan used, reading the connection from the database rather
than the request's cache. Each post is checked again the same way just before it is
swapped. A reconnect to another account therefore stops the swap at the next post with
`reconnected` (WP-CLI reports that post and stops), and a new scan is needed.

One window is accepted: a reconnect that lands while a single post is being swapped. That
post is still swapped to the episode the scan matched under the previous connection. It is
one post at most, it has a saved copy (the undo, in the results), the block names a
real public episode, and the key never enters the post. Closing that window would mean
holding the connection lock across each post's save hooks, which risks breaking the save
or blocking the reconnect for longer than its three-second wait.

### Resume

The scan's cursor is the engine's (`Migration_Store::state()` and the pending catalogue).
The found count and the pause live in `showfm_migrate_progress`. Picks live in
`showfm_migration_{run}_choices` and the swap cursor in `showfm_migration_{run}_swap`, so
a new scan or a discarded run removes them with the reports. A reload reads the view and
carries on a scan the admin didn't pause, or a swap they confirmed. A catalogue failure is
saved with its reason, so the problem shows again after a reload until its retry time. A
rate-limit notice goes at its retry time and the scan carries on.

### Picks

A pick must name one of the stored candidates of that ambiguous embed, in a post whose
report is `scanned`. Anything else is a 400 `invalid_choice`. The check and the write run
under the same per-site lock as the swap's first step, which copies the picks into the swap
cursor. Picks are therefore fixed the moment the swap starts: a later pick is a 409
`swapped`, and the swap only ever uses the copy. The tab saves one pick at a time per row,
shows the pick the server stored, and holds Swap while a pick is saving. The swap passes
the picks to `Migrator::swap()`, which checks them again.

A post the admin can't edit is listed under "Not changed" with the reason, and the swap
goes on with the rest. Only a refusal for the whole run (no connection, no
`manage_options`, another request) stops it.

### WP-CLI table

The design has no frame for the WP-CLI table, so I aligned it with the tab: the HOST,
STATUS and METHOD columns use the report's words ("PowerPress", "Ready", "Choose one",
"Left as is", "Nothing to do", "Check by hand", "Swapped", "Changed back"; "Audio file",
"Episode ID", "Title and date", "None"), and an empty revision shows as `-`. The columns, the candidate
IDs for `--choose` and the JSON output are unchanged.

### Design gaps

The design (Claude Design project d624d975, area 4) covers the six screens at 1280px. I
built these from the same patterns and recorded them for the design pass:

- **390px.** There is no phone frame for Migrate. The tiles go two by two, each report row
  stacks its cells with the column name above the value, and buttons fill the width at
  44px, as in the other 390px frames.
- **Not connected.** The design shows Migrate only while connected. When the stored key no
  longer works, the intro shows a warning and a Connect or Reconnect button.
- **Scanning copy.** The design says "You can leave this page. The scan keeps going." The
  scan runs only while the page is open, one short request at a time, so the tab says it
  carries on from where it stopped when you come back. "Checks 1,280 posts, pages and
  drafts" became "Checks 1,280 published items in Posts, Pages and Episodes", which names
  the post types the scanner reads, as the site labels them. Past four types the rest are
  counted ("and 3 other post types").
- **Undo.** The design's results table has a Revision column with a link to WordPress's
  revision screen. It is now an Undo column: an Undo button for each post, the "Compare
  revisions" link beside it where WordPress keeps revisions, and "Changed back" once a post
  is undone. Undo has no confirm step, since it only ever restores the copy saved before
  the swap and refuses a post edited since. Focus moves to "Changed back", and the change is
  read out.
- **Paused and swapping.** Stop scanning shows "Scan paused" with Resume scanning. The swap
  shows its own progress card ("Swapping embeds").
- **Errors.** show.fm unreachable, rate limited, connection lost, another admin running,
  and a run that changed elsewhere show as notices above the screen, with the fix as the
  action.
- **Failures.** Posts the swap couldn't change are listed under "Not changed" with the
  reason, and the results notice counts them.
- **Check by hand.** Posts that couldn't be scanned safely, and players that share one
  block, form a fifth group, shown only when it has rows.
- **Already show.fm rows** say "Already a show.fm block" instead of the episode title,
  which the report doesn't hold.
- **Show more** adds up to 50 rows at a time ("Show 26 more"); the results say "Show all
  29 posts" when the rest fit in one page.

## Server contract and remaining gap

I read the keyed API and connected-site architecture on app `origin/main`, then checked
[app PR #747](https://github.com/ShowDotFM/podcaster-plus-app/pull/747) at
`08da1983625ae0683ed43ef0b58d7468daff2064`. Its keyed episode list and detail schemas expose
`source.enclosure_sha256`, `source.guid_sha256` and public-only `rss_guid`. Source values
are nullable lowercase SHA-256 hex strings; raw imported enclosure URLs and GUIDs are
not returned. The migrator consumes these fields directly from
`GET /v1/me/podcasts/{podcast_id}/episodes`; missing provenance fields fail catalogue
acquisition clearly while preserving progress and the previous report. PR #747 must be
deployed before real-account migration can use this contract.

The remaining server gap is independently verifiable **legacy provider show ID or source
feed identity associated with the connected podcast**, ideally on `GET /v1/me/podcasts`.
No such field currently exists. The adapter does not invent one; title/date candidates
require an explicit choice until a documented identity mapping is available.

The exact 64 app-side normalisation vectors are copied into
`tests/fixtures/provenance-vectors.json`, with source attribution in
`tests/fixtures/provenance-README.md`. The parity test checks both normalised values and
fingerprints for every enclosure and GUID vector. Matching fingerprints are not download
URLs, so migration snapshots use the list title and UUIDs without manufacturing media URLs.

## Fixture sources and verification

The fixtures are representative, with synthetic identifiers and example media URLs. They
cover legacy/current iframe URLs, Buzzsprout script/container markup, WordPress oEmbed
blocks and standalone URLs, host shortcodes, PowerPress enclosures and SSP metadata and
blocks. They are offline examples, not a claim of testing customers' live pages.

I checked the shapes against:

- [Buzzsprout embed help](https://www.buzzsprout.com/help/16-placing-embed-code)
  and [its older script player](https://www.buzzsprout.com/help/44-upgrade-to-the-new-large-player).
- [Libsyn's player documentation](https://help.libsynsupport.com/hc/en-us/articles/360040795712-Show-Media-Player).
- [Captivate's embed documentation](https://help.captivate.fm/en/article/manually-embedding-the-captivate-podcast-player-on-your-custom-website-m70pbx/).
- [Transistor's embed documentation](https://support.transistor.fm/en/article/how-do-i-embed-my-podcast-1dquric/).
- [Spotify's embed documentation](https://developer.spotify.com/documentation/embeds).
- [Podbean's player documentation](https://help.podbean.com/support/solutions/folders/25000027343).
- [PowerPress shortcode documentation](https://blubrry.com/support/powerpress-documentation/powerpress-settings/website/shortcode/)
  and [plugin source](https://plugins.svn.wordpress.org/powerpress/trunk/powerpress.php),
  and the 11.19.0 release for where it places its player (see Placement).
- [SSP shortcode documentation](https://support.castos.com/article/407-seriously-simple-podcasting-shortcodes),
  [block source](https://github.com/CastosHQ/Seriously-Simple-Podcasting/blob/master/src/index.js)
  and its PHP shortcode and frontend controllers, and the 3.18.1 release for its `podcast`
  post type and where it places its player (see Placement).
- [WordPress revision behaviour](https://developer.wordpress.org/reference/functions/wp_save_post_revision/)
  and [block comment serialisation](https://developer.wordpress.org/reference/functions/get_comment_delimited_block_content/).

Run `npm run test:php`, `npm run test:php:multisite`, `composer lint` and
`composer analyse`. The PHPUnit suite blocks outbound HTTP and injects documented API
responses; it does not prove live API deployment or real-account acceptance.
