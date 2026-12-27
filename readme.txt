=== show.fm Podcast Player ===
Contributors: danmaby
Tags: podcast, podcasting, audio, player, episodes
Requires at least: 6.6
Tested up to: 7.2
Requires PHP: 7.4
Stable tag: 1.1.0
License: GPLv2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

Podcast player, episode lists and auto-posting for show.fm shows.

== Description ==

show.fm hosts podcasts. This plugin brings a show.fm show into WordPress.

**Blocks for any public show, with no account**

* **Player:** one episode, or always the latest, in standard or compact size, with a waveform, an optional transcript, and an optional mini-player that keeps it playing at the bottom of the page when the visitor scrolls away. When an episode has a video, the standard size plays the video in the same space.
* **Episode list:** a show's episodes as cards or a minimal list, filtered by season, with or without trailers and bonus episodes. The playing episode has a Transcript button when its transcript is on show.fm.
* **Play button:** a button or a link in a sentence that plays an episode in a mini-player along the bottom of the page.
* **Transcript:** a follow-along transcript that highlights the words as they are spoken.

Each player block previews the real player in the editor. Type the show's address, then pick an episode or "Latest episode". The same elements are available as the `[showfm]` shortcode, and a pasted show.fm link becomes a player.

**Booking blocks, for your show's booking links**

* **Booking form:** one of your show's booking links on your own page, where a guest picks a time and sends the request.
* **Booking thank-you:** thanks the guest on the page your booking link sends them to.

Both preview in the editor. The Booking form takes the address of a booking link, which you make in your show.fm account. The site does not need to be connected.

**Publish to WordPress, for show.fm accounts**

Connect the site to show.fm in Settings > show.fm and each new episode becomes a post: scheduled episodes are scheduled, unpublished ones go back to draft and deleted ones go to the bin. You choose the post type, category, author and template, and whether to add the transcript and use the episode artwork as the featured image. Posts you edit in WordPress keep your edits.

**Move from another podcast host**

The Migrate tab finds players from Buzzsprout, Libsyn, Captivate, Transistor, Spotify, Podbean, PowerPress and Seriously Simple Podcasting in your published posts, pages and custom post types, such as the episodes of a podcast plugin. It shows a dry run first, and swaps them for show.fm blocks only when you confirm. The plugin saves a copy of every post before it changes it, and the results have an Undo for each one.

**Built for WordPress**

* Players render on the server from a local cache, so pages never wait for show.fm.
* The player scripts ship with the plugin, the video code among them. No script loads from a CDN.
* The "Powered by show.fm" credit is off for every show unless you turn it on.
* WP-CLI: `wp showfm connect`, `status`, `disconnect`, `sync`, `cache flush` and `migrate-embeds`.
* Multisite: each site connects separately.

== External services ==

This plugin connects to show.fm, a podcast hosting service run by show.fm Ltd. It sends nothing until you add a show, an episode or a booking form to a page, paste a show.fm link, or connect the site to show.fm. It collects no analytics or telemetry. show.fm's [Terms of Service](https://show.fm/terms) and [Privacy Policy](https://show.fm/privacy) apply to every show.fm service below.

A site's own code can point the plugin at a different show.fm environment for testing, with the `showfm_environment` filter. The plugin then uses that environment's hosts instead of the ones below, and sends the site key only to that environment's API.

= show.fm public API (api.show.fm) =

Gives the titles, descriptions, artwork, audio links and transcript links of public shows and episodes.

* When: WP-Cron refreshes a show or episode you added to a page when its cached copy is missing or more than 15 minutes old. Pages read only the cache and never wait for a request. While the site is connected, the sync also fetches each newly published episode's public details (/v1/episodes/{id}) in the background, so the post's first view already has them. With featured images on, that same answer gives the artwork. In the block editor, the site looks up a show when someone who can edit posts enters its address or opens a show.fm player block. WordPress asks /v1/oembed about a pasted show.fm link once, and keeps the answer in post meta.
* On a connected site, opening Settings > show.fm may schedule a WP-Cron refresh of each connected show's public details (/v1/podcasts/{id}), for the artwork shown there. The screen itself makes no request.
* In visitors' browsers: a show.fm player block asks api.show.fm for the episode's or the show's details as soon as it appears, or after the visitor's press when "Load players only after a visitor clicks" is on. See "What do visitors' browsers request?" in the FAQ.
* What is sent: the show or episode identifier, and your site's address in the User-Agent header. show.fm sees your server's IP address. From a browser, show.fm sees the visitor's IP address and browser details, as with any web request. No visitor data is sent from your server.

= show.fm API for connected sites (api.show.fm) =

Used only after an administrator connects the site to a show.fm account.

* Connecting: once, when the administrator returns from my.show.fm. Sent: a one-time code and the verifier this site created. show.fm answers with a site key and ping secret, which the plugin stores encrypted. With `wp showfm connect`, the plugin sends the site key you give it, the site's address and REST API address, and a one-time state and challenge.
* Reporting in: right after connecting, and again before the next sync if that fails. Sent: the site key, the plugin, WordPress and PHP versions, and the site's name.
* Health report: once a day while connected. Sent: the site key, the plugin, WordPress and PHP versions, the time of the last sync and the number of sync errors. With "Tell show.fm the address of this page" on (Settings > show.fm > Booking, off until an administrator turns it on), the report also carries the address of the booking thank-you page while that page is published and on this site, and is sent once more about a minute after that setting or the page changes. After connecting and after each report, the plugin reads the account holder's name and the shows the key can read, to show on the settings screen. For a connection made before 1.0.1, the plugin also reads them once in the background, at most hourly, when an administrator opens the Publishing tab, to learn whether transcripts were approved.
* Sync: every 15 minutes, when show.fm sends a wake-up ping, and when someone runs `wp showfm sync`. Sent: the site key and the last change the site applied. After each post is created, published or moved to the bin, the plugin reports the episode ID, post ID, post address, post status and the content hash show.fm sent for that post, so show.fm knows which version the post holds. No post text and no visitor data are sent.
* Block editor: while connected, when someone who can publish posts adds a show.fm player block, the site lists the account's shows and episodes, including scheduled ones. Sent: the site key, and show and episode IDs. The key never reaches the browser.
* Migrate: when an administrator runs a scan, the plugin lists the account's shows and published episodes, with fingerprints of their audio files, to match old players. Post content and old player addresses stay on your site.
* Disconnecting: one request asks show.fm to revoke the site key. The plugin removes the key from the site whatever the answer.

= Requests from show.fm to your site =

* While an administrator connects, show.fm requests `/wp-json/showfm/v1/challenge` once to confirm the site asked to connect. The site answers with the one-time challenge only.
* While connected, show.fm sends signed, empty requests to `/wp-json/showfm/v1/ping` when an episode changes. The plugin checks the signature, then syncs in the background.

= show.fm media (m.cdn.media and media.podcasterplus.com) =

Serves the artwork, audio and transcript files of show.fm shows and episodes. media.podcasterplus.com is show.fm's older media host, which some older episodes still use.

* When, in visitors' browsers: see "What do visitors' browsers request?" in the FAQ. A page with a Player or an Episode list contacts the media host on every view, for the artwork. A page with a Booking form loads the show's cover on every view, from the address show.fm gives for it, which is usually this host. The audio is requested when the visitor plays an episode, and a transcript file when a transcript is shown. The settings screen also shows each connected show's artwork in the administrator's browser.
* When, from your server: with "Use the episode artwork as the featured image" on (Settings > show.fm > Publishing), the sync downloads each episode's artwork once into the media library.
* What is sent: the file's address. show.fm sees the visitor's IP address and browser details, or your server's IP address for artwork downloads. No site key is sent.

= show.fm video (v.cdn.media) =

Serves the video of an episode that has one: its poster image, its playlist, its video segments and its caption files.

* When, in visitors' browsers: see "What do visitors' browsers request?" in the FAQ. A page with a standard-size Player for an episode with a video contacts the video host on every view, for the poster. The playlist and segments load only when the visitor plays the video, and the caption files only while captions are on. Your server never contacts the video host.
* What is sent: the file's address. show.fm sees the visitor's IP address and browser details. No site key is sent.

= Speakers' photos (the address in the episode's credits) =

Used only by a Player set to `transcript="reader"`, which has no control in the editor. The reader shows a photo of each credited speaker, loaded from the address in the episode's credits. That is usually show.fm's media host, but it can be another host. show.fm's terms and privacy policy do not cover a photo kept on another host: that host's own apply.

* When, in visitors' browsers: when the visitor opens the full-screen reader, and not before. With `speaker-photos="off"` no photo is loaded. Your server never loads the photos.
* What is sent: the photo's address. The host it is on sees the visitor's IP address and browser details. No site key is sent.

= show.fm show pages (your show's address on show.fm) =

The plugin never requests them: it only links to them. WordPress checks the links in a post each time the post is published or saved, and the plugin keeps the addresses its blocks and shortcodes save out of those checks, so a block does not make your server ask that host. A link to a show page that you write in a post yourself is checked by WordPress, as any link in a post is.

= show.fm booking (book.show.fm) =

Shows a booking link and takes a guest's request for a time. Used only on a page with a Booking form or Booking thank-you block or shortcode.

* When, in visitors' browsers: a Booking form contacts the booking host on every view. A Booking thank-you block contacts it only when the page's address carries a reference from a booking link. See "What do visitors' browsers request?" in the FAQ.
* What is sent: the booking link's address, the month or day being looked at and the visitor's time zone. With a request: what the visitor typed, the time they chose and your site's address. The thank-you block sends the reference. show.fm sees the visitor's IP address and browser details. No cookies and no site key.
* From your server: nothing from the plugin, and nothing about a guest is saved on your site. WordPress checks the links in a post each time the post is published or saved, and the plugin keeps a Booking form's link out of those checks.

= Cloudflare Turnstile (challenges.cloudflare.com) =

A check by Cloudflare, Inc. that a visitor is not a bot. The plugin's scripts never load it: when a booking link asks for the check, the form opens show.fm's check page in a frame, and that page loads Turnstile.

* When, in visitors' browsers: when a visitor presses the booking form's send button, for a booking link that asks for the check. Never before.
* What is sent: Cloudflare sees the visitor's IP address and browser details and what Turnstile collects in the frame. Nothing the visitor typed is sent to Cloudflare, and your server never contacts it.
* Cloudflare's [Terms of Use](https://www.cloudflare.com/website-terms/), [Privacy Policy](https://www.cloudflare.com/privacypolicy/) and [Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/) apply.

= show.fm embed CDN (embed.cdn.media) =

Not used. The plugin's own code never loads a script from a CDN: the player scripts ship inside the plugin, the video code and hls.js among them, and the click loader loads only the bundled copy. show.fm embeds in pasted links are always replaced with the plugin's local player, or with a plain link to the show.fm page when the plugin can't play them locally.

= show.fm account (my.show.fm) =

* When: an administrator clicks Connect to show.fm. my.show.fm opens in their browser, where they sign in and approve the connection.
* What is sent, in the address the browser opens: your site's address, its REST API address, the settings page to return to, a one-time state and challenge, and a partner code if your host set one. The address never holds a key.

== Installation ==

1. Install and activate the plugin from Plugins > Add New.
2. Add a show.fm Player, Episode list, Play button or Transcript block to a post or page, and type your show's address.
3. To take booking requests on your site, add a show.fm Booking form block and paste your booking link's address.
4. To post new episodes automatically, go to Settings > show.fm and choose Connect to show.fm.

== Frequently Asked Questions ==

= Do I need a show.fm account? =

Not for the player blocks. They work for any public show.fm show. A Booking form shows a booking link, which is made in a show.fm account, though the site does not need to be connected. Publish to WordPress and the Migrate tab need a show.fm account and a connected site.

= How do I add an episode to a post? =

Add a show.fm Player, Episode list, Play button or Transcript block. Type the show's address (such as the-long-table.show.fm) or its slug, then choose an episode or "Latest episode". On a connected site you pick from your own shows instead, including scheduled episodes, which the editor marks with the date they go live. Visitors see nothing for an episode until it is public.

= Who can see scheduled episodes in the editor? =

On a connected site, only people who can publish posts (Authors, Editors and Administrators) see the account's shows and scheduled episodes. Contributors can add public shows and episodes by address. A scheduled episode's title is never saved in the post.

= Can I use a shortcode? =

Yes. `[showfm type="player" episode="<episode ID>"]` adds a player. `type` can be `player`, `episodes`, `play`, `transcript`, `booking` or `booking-receipt`, and the other attributes match the blocks' settings.

`[showfm type="booking" link="https://book.show.fm/your-show/your-link"]` adds a booking form, and `[showfm type="booking-receipt"]` adds the thank-you message. Both take `theme` (`light` or `dark`), `accent` and `lang`, and nothing else.

Two player settings have no control in the editor yet. `transcript="reader"` makes the Transcript button open the transcript as a full-screen reader, with the player at the top and each speaker's photo beside their lines. The photos load when a visitor opens the reader, from the address in the episode's credits: usually show.fm's media host, but it can be another host, which then sees the visitor's IP address. `speaker-photos="off"` shows the speakers' initials instead, and loads no photos.

= What happens when an episode has a video? =

The standard-size Player plays the video in the same space and at the same height: the picture above the controls, with captions when the video has them, a choice of quality, picture in picture and full screen. Nothing plays by itself. A compact Player, and every episode without a video, plays the audio as before. If the video can't play, the Player plays the episode's audio from the same point and says so.

On an episode with a video, the Transcript button is not offered under the player. The video's captions take its place when the video has them. A video without captions gets nothing in its place. A Transcript block, or `transcript="reader"`, still shows the transcript: with `transcript="reader"` the button stays, on the picture.

= How do I take booking requests on my site? =

Add a show.fm Booking form block and paste the address of one of your booking links from show.fm, such as `https://book.show.fm/your-show/your-link`. Guests pick a day and a time, answer your questions and send the request on your page. An address that isn't a booking link's is refused in the editor, and a block without a good address shows nothing to visitors. The site does not need to be connected to show.fm.

To thank guests on your own site, go to Settings > show.fm > Booking and choose "Create a thank-you page". It publishes one new page, titled "Thank you", that holds the show.fm Booking thank-you block. It never changes a page you already have, and pressing it again gives you the same page. Then set that page as where your booking link sends guests, in show.fm. With "Tell show.fm the address of this page" on, a connected site sends show.fm the page's address so it can be chosen there.

= Does the booking form store anything about my guests on my site? =

No. What a guest types goes from their browser straight to show.fm. It never reaches your server, and nothing about a guest is saved in your WordPress database, in a post or in a page cache. The thank-you page your server sends is the same for everyone: the guest's first name and the time they asked for are filled in by their own browser, from show.fm, and only for 10 minutes after the request.

= What does "Load players only after a visitor clicks" do to the booking blocks? =

It applies to them too. While it is on, a Booking form shows a link to the booking page and a Booking thank-you block shows "Thanks. Your request has been sent.", and neither requests anything until your consent tool loads show.fm content by running `showfm.load()`. They have no button of their own to press.

= What do visitors' browsers request? =

The Player loads the episode's details from api.show.fm and its artwork as soon as it appears, the audio when the visitor plays it, and the transcript file when the visitor opens the transcript (or as soon as it appears, if the transcript is set to open). With the transcript set to open as a full-screen reader, opening it also loads a photo of each of the episode's credited speakers, unless speakers' photos are turned off. When an episode has a video, the standard-size Player plays the video: it loads the video's poster image as soon as it appears, the video's playlist and segments when the visitor plays it, and its caption files while captions are on. A compact Player plays the audio. The Player has a "More options" button with a "Report this episode" link. It loads nothing until the visitor chooses it, and then opens show.fm's report form for that episode in a new tab. The Episode list loads the show's episode details from api.show.fm and each episode's artwork as soon as it appears, the audio when the visitor plays an episode, and that episode's transcript file when the visitor opens its transcript. The Play button loads the episode's details from api.show.fm as soon as it appears, and the audio and artwork when the visitor plays it. The Transcript loads the episode's details from api.show.fm and the transcript file as soon as it appears. Artwork, audio and transcript files come from m.cdn.media, or media.podcasterplus.com for some older episodes. A speaker's photo is loaded from the address in the episode's credits. That is usually show.fm's media host, but it can be another host, and that host then sees the visitor's IP address and browser details. With speakers' photos turned off, none is loaded. A video's poster, playlist, segments and captions come from v.cdn.media. The blocks set no cookies. The player blocks keep one thing in the visitor's browser, and only when the visitor presses it: a video's Captions button remembers whether captions are on, in the browser's local storage for this site, under the name showfm.captions. With "Load players only after a visitor clicks" turned on, each player block first shows a button ("Play podcast episode", "Load episodes" or "Load transcript"), and nothing is requested from show.fm until the visitor presses it. The block then makes the requests above. Each request shows the host it goes to the visitor's IP address and browser details, as with any web request.

The Booking form block shows one of a show's booking links, so a guest can ask for a time without leaving this site. As soon as it appears, it loads the link's details and its free days and times from book.show.fm, and the show's cover from the address show.fm gives for it. What the visitor types, such as their name, email address and answers to the link's questions, stays in the page until they send the request. It then goes from the visitor's browser straight to book.show.fm, along with this site's address. It is not sent to this site's server, and this site stores nothing about a guest. When a booking link asks for a check that the visitor is not a bot, pressing the send button loads show.fm's check page from book.show.fm in a frame, and that page loads Cloudflare Turnstile. Cloudflare then sees the visitor's IP address and browser details. The Booking thank-you block is for the page a booking link sends a guest to afterwards. That page's address arrives with a reference. The block takes the reference out of the address and sends it to book.show.fm, then thanks the guest by first name and shows the time they asked for, in their browser only. A reference works for 10 minutes. Neither booking block sets a cookie. The form keeps one thing in the visitor's browser, and only when the visitor presses it: its 12 or 24 hour switch remembers the choice, in the browser's local storage for this site, under the name showfm:booking-time-format. With "Load players only after a visitor clicks" turned on, the form shows a link to the booking page and the thank-you block shows "Thanks. Your request has been sent.", and neither requests anything until the site's consent tool loads show.fm content.

= Does the plugin store anything in a visitor's browser? =

No cookies, and two settings. When a visitor presses a video's Captions button, the Player remembers whether captions are on for the next video on your site, in the browser's local storage under the name `showfm.captions`. Nothing is stored before that press, and nothing is stored for audio. When a visitor presses the booking form's 12 or 24 hour switch, the form remembers the choice under the name `showfm:booking-time-format`. Nothing a guest types is stored.

= What is "Report this episode"? =

The Player's "More options" button holds a link to show.fm's report form for the episode, where anyone can report the episode to show.fm. It opens in a new tab when the visitor chooses it. Nothing is loaded or sent before that.

= Where are the settings? =

Settings > show.fm. The Connection tab connects the site and shows the account, the connected shows and when the key expires. The Booking tab creates the page that thanks guests after a booking request. The Display tab has four site-wide switches: the "Powered by show.fm" credit (off), loading players only after a visitor clicks (off), episode structured data for search engines (on) and using your theme's colours and fonts (on). Publishing and Migrate appear once the site is connected.

= How do I choose how episodes are posted? =

Settings > show.fm > Publishing. Choose whether new episodes are posted automatically, the post type, category, author and template, and whether to include the transcript and use the episode artwork as the featured image. These settings shape new posts only. The tab also lists the last 20 things the sync did, with a link to each post.

= What if I edit a post that show.fm created? =

Your edits stay. Once a post is edited in WordPress, show.fm only updates its date and status. The "show.fm" panel in the post sidebar says so.

= Can I move my old podcast players to show.fm? =

Yes, on a connected site. In Settings > show.fm > Migrate, choose Scan posts. You then see a dry run: players ready to swap and how each was matched, players where you pick the episode, players with no match, and posts that already use show.fm. Nothing changes until you confirm. From the command line, run `wp showfm migrate-embeds --dry-run --user=<administrator>`, then `wp showfm migrate-embeds --resume --yes --user=<administrator>`.

= Which posts does the migration check? =

Every published post of a post type that is public, can be viewed on the site and uses the editor: posts, pages and custom post types such as the episodes of Seriously Simple Podcasting. Media attachments are never checked. The Migrate tab names the post types before you scan. To leave a post type out, or to add one, a developer can use the `showfm_migrate_post_types` filter.

Where an old podcast plugin showed its player automatically, with no player in the post itself, the swap adds the show.fm Player block above or below the content, wherever that plugin was set to show its player, and the old automatic player stops showing on that post.

The migration follows that plugin's own settings. Where it was set to show no player in the content, no player is added. Where its player was for signed-in members only, the post is listed under "Check by hand" and left as it is, because a show.fm Player would show to everyone.

= Can I undo a swap? =

Yes. The plugin saves an exact copy of each post before it changes it. The results in Settings > show.fm > Migrate have an Undo button for every changed post, on every post type, including ones where WordPress keeps no revisions. Undo puts the post back exactly as it was, and an old plugin's automatic player comes back with it. If the post was edited after the swap, Undo leaves it alone and says so, so that edit is never overwritten. A post in the Trash has to be restored before it can be undone. From the command line, run `wp showfm migrate-embeds --undo=<post ID> --user=<administrator>`. Where WordPress keeps revisions for the post, the results also link to its revision screen.

= What do the admin notices mean? =

The plugin shows at most one notice, on the Dashboard, Plugins and show.fm screens only, and only to administrators. It warns 30 and 7 days before the site key expires, when show.fm stops accepting the key, when the shows' plan pauses auto-posting, and when a publishing setting stops new episodes being posted. Each notice has one button that fixes the problem, and you can dismiss it.

= Can I connect from the command line? =

Yes. Create a site key in show.fm under Connected sites, then run `wp showfm connect`. It asks for the key with the input hidden, or reads it from the `SHOWFM_KEY` environment variable or standard input (`--key=-`). On a multisite network, add `--url=` to pick the site.

= How do I clear the plugin's cache? =

Run `wp showfm cache flush`. It clears the show and episode details the player blocks render from and the block editor's lookups, and says how many stored entries it removed. Pages show each player block's saved copy until the background refresh fetches the data again. On a multisite network, `wp showfm cache flush --network` does it for every site. Nothing else in your site's cache is touched.

= How is the connection stored? =

The site key and ping secret are encrypted with a key derived from your WordPress salts, and are never shown in full, logged or sent to the browser. Set the salts in `wp-config.php`. If they change, connect again.

= Does disconnecting cancel the site key? =

Yes, when show.fm can be reached. Disconnect asks show.fm to revoke the key, then removes it from the site whatever the answer. If show.fm didn't confirm, the message links to Connected sites in show.fm, where you can revoke it by hand. Posts already created stay.

= What does uninstalling remove? =

The plugin's settings, cache, scheduled events and its own post meta. Your posts and media stay. The "Thank you" page made on the Booking tab stays too, as your posts do: put it in the bin if you no longer want it. So do the copies of posts the migration saved before a swap. The migration's Undo goes with the plugin, so undo any swap you want to reverse before you uninstall.

= Where is the plugin's source code? =

The plugin's source and build instructions are on GitHub at [ShowDotFM/showfm-wordpress](https://github.com/ShowDotFM/showfm-wordpress). The block editor scripts in `build/` are compiled from `src/` there with @wordpress/scripts. The player scripts in `assets/showfm-embed/` are copied unchanged from the MIT-licensed [@showfm/embed 1.11.0](https://github.com/ShowDotFM/showfm-embed/tree/v1.11.0) package, and a test checks every file byte for byte. The package's MIT licence is in `assets/showfm-embed-license.txt`. One of those files, `chunks/hls-*.js`, is the package's build of [hls.js](https://github.com/video-dev/hls.js) 1.7.4, which plays the video in every browser except Safari, and every browser on iPhone and iPad, where the browser plays it itself. hls.js is licensed under the Apache License 2.0. The Player loads it from the plugin's own folder the first time a visitor plays a video, and never for audio. The package's source, with the exact hls.js version it builds in, is at the link above. `assets/showfm-embed/THIRD-PARTY-NOTICES.txt` holds the licences and notices of all the third-party code in the player scripts: hls.js, the six packages compiled into it (eventemitter3, url-toolkit and four @svta/cml packages), Svelte and esm-env, each with its version and source, and the notices that stand in hls.js's own code. The package's build wrote that file, so it names the files as the package lays them out (`dist/cdn/...`), and the plugin carries that folder as `assets/showfm-embed/`. With "Load players only after a visitor clicks" on, the plugin loads the package's self-hosting click loader (`click-loader-local.js`) instead of the player script. It names no host: it loads only the bundled `v1.js` the plugin gives it, after a visitor presses a block or once the site's consent tool loads show.fm content, and without that it does nothing. The package's CDN click loader is not in the plugin, and a release check fails if any script in the plugin names embed.cdn.media.

== Screenshots ==

1. The Player block in the editor, with its theme, accent colour, waveform, transcript and mini-player settings.
2. The Episode list block in Card style, with season, trailer and bonus episode filters.
3. Connect your site to show.fm to post new episodes automatically.
4. Choose how new episodes are posted, and see what was synced recently.
5. Swap embeds from other podcast hosts for show.fm blocks. Nothing changes until you confirm.

== Changelog ==

= Unreleased =
* Bundles @showfm/embed 1.11.0.
* New block: show.fm Booking form. Paste the address of a booking link from show.fm and guests pick a time and send their request on your own page. Also as `[showfm type="booking" link="..."]`.
* New block: show.fm Booking thank-you, for the page a booking link sends guests to after a request. It thanks the guest by first name in their own browser. Nothing about a guest is in the page your server sends, or saved on your site. Also as `[showfm type="booking-receipt"]`.
* Settings > show.fm has a Booking tab. "Create a thank-you page" publishes one new page that holds the thank-you block, and never changes a page you already have. "Tell show.fm the address of this page" is off until you turn it on. While it is on, a connected site sends the page's address in its health report: once a day, and about a minute after the setting or the page changes.
* With "Load players only after a visitor clicks" on, the booking blocks show a link to the booking page, or a plain thank-you sentence, and request nothing until your consent tool loads show.fm content.
* What a guest types goes from their browser to book.show.fm. When a booking link asks for a bot check, pressing send loads show.fm's check page in a frame, which loads Cloudflare Turnstile. The form remembers the visitor's choice of the 12 or 24 hour clock in the browser's local storage (`showfm:booking-time-format`).
* An episode with a video now plays its video in the standard-size Player, in the same space and at the same height, with captions when the video has them, a choice of quality, picture in picture and full screen. A compact Player, and every episode without a video, plays the audio as before. Players already on your site pick this up with no change to the post: Player blocks, the `[showfm]` shortcode and pasted show.fm links. The video's poster loads with the Player, and the video itself only when a visitor plays it, from v.cdn.media.
* On an episode with a video, a Player with the Transcript setting on shows no Transcript button. The video's captions take its place when the video has them, and a video without captions gets nothing in its place. A Transcript block, or `transcript="reader"`, still shows the transcript.
* When a visitor presses a video's Captions button, the Player remembers the choice in the browser's local storage (`showfm.captions`). The blocks set no cookies.
* Every Player has a "More options" button with "Report this episode", a link that opens show.fm's report form for the episode in a new tab.
* The Player accepts `transcript="reader"`, which opens the transcript as a full-screen reader with the speakers' photos, and `speaker-photos="off"`, which loads none, in the shortcode and in the block's attributes. Neither has a control in the editor yet. A speaker's photo is loaded from the address in the episode's credits, which is usually show.fm's media host but can be another host.
* The plugin now includes hls.js (Apache License 2.0) as part of the bundled player, loaded from the plugin's own folder the first time a visitor plays a video. The licences and notices of all the third-party code in the bundled player, hls.js among them, are in `assets/showfm-embed/THIRD-PARTY-NOTICES.txt`.
* "External services" and the suggested privacy policy text say what the Player now requests and stores.
* Fixed: WordPress checks the links in a post when the post is published or saved, and it read the addresses a show.fm block saves as links. For a Player, Play button or Transcript block set to an episode it read two addresses as one, asked the show's address for it, and stored it on the post as an enclosure, which the site's feed then printed. The plugin now keeps the addresses its blocks and shortcodes save out of those checks. Links you write in a post yourself are checked as before.
* The enclosure that WordPress made of a block's two addresses is removed: from a post when it is next saved, and from existing posts in the background after the update. An enclosure that is one whole address is left, also when it is the audio file of a block's episode. Enclosures added by a podcasting plugin or by you are not touched.
* Fixed: in the editor, a button that swaps a show.fm block's controls, such as "Change episode" or "Change show", now moves keyboard focus to the control that takes its place. Before, focus was lost. The same for "Create a thank-you page" on the Booking tab.
* Fixed: in a Transcript block's settings, the "Player" list keeps keyboard focus when its value changes. Before, a change to or from "This episode only" took focus out of the sidebar. The block's settings are now also there while it asks which player to follow.
* "Change player" on a Transcript block that follows a Player set to one episode now brings the list of players back. Before, the block kept that episode and no list came.
* Fixed: in the editor, after you chose an episode for a Player or Transcript block, the block asks show.fm for the episode's addresses. When you undid the choice or chose another show before show.fm had answered, the block could be saved with that episode's title and addresses and no episode, or under the other show. The block now saves the answer only while it has that episode.
* Fixed: on the settings screen, "Save changes" on the Display tab, "Disconnect" in its dialog and the switch on the Booking tab keep keyboard focus while their request runs. Before, focus was lost. The Booking tab's switch can now be reached with the Tab key while it is switched off, and its help text says why.
* Fixed: on WordPress 6.6, "Save changes" on the Publishing tab and the buttons on the Migrate tab that are switched off while they work ("Scan posts", "Stop scanning", the buttons that show more posts, the swap button and "Undo") lost keyboard focus while their request ran. They now keep it, as they already did on WordPress 6.7 and later.
* In the editor, a show address or booking link that is refused now marks its field as wrong, ties the reason to the field and puts focus in it. After you choose a show or an episode, or save a booking link, the block says once what was set.
* The link and audio player that show before a Player or Play button has loaded, or when it can't: each audio player is now named after its episode, and in a narrow window it is no longer wider than the page.
* Accessibility changes to the blocks on your pages, from the bundled player's new version. Blocks already on your site pick these up with no change to the post.
* Player: in a window as narrow as 320 pixels a Player keeps all its controls inside its card, also with a Transcript button. When an episode's audio fails after Play is pressed, the Player says so and moves focus to "Try again". The scrubber has a track line that can be seen before anything has played.
* Mini-player: it keeps room for itself at the end of the page, and when the keyboard brings focus to a link, button or other control under its bar, the page scrolls it clear of the bar where it fits above the bar.
* Transcript: in a narrow space the search field has a row to itself, and the count of a search and its buttons go under it.
* Booking form: a screen reader hears the date when a day is chosen. A time zone button is named by the zone it shows. The edge of each field is easier to see. The form shows the show's initial when its cover image does not load. Pressing the chosen day a second time keeps its times.
* With "Load players only after a visitor clicks" on, the button a visitor presses has a focus ring of its own on any theme, and its words wrap in a narrow column. A transcript loaded by a press says "Transcript loaded" and takes focus. The plugin loads its own copy of the click loader, so you have nothing to paste or change.
* The Player, Episode list, Play button, Transcript and booking blocks are now styled on a site whose Content Security Policy allows no inline styles, in a browser with constructed style sheets: by compatibility data Chrome, Edge, Firefox from 101 and Safari from 16.4. Before, they were drawn without their styles there. Such a policy still refuses the style attribute and the style element in which the plugin passes on your theme's font and accent colour and a block's own text and background colours, font and height.

= 1.1.0 =
* Embed migration covers custom post types as well as posts and pages: every published post of a type that is public, can be viewed and uses the editor, such as the episodes of Seriously Simple Podcasting. The Migrate tab names the post types it checks, and the `showfm_migrate_post_types` filter adds or leaves out a type.
* The migration has its own Undo, in the results list, in WP-CLI (`wp showfm migrate-embeds --undo=<post ID>`) and as a REST route. It works on every post type, including ones without revisions, restores the post exactly, and leaves a post alone if it was edited after the swap. A site with revisions switched off can now be migrated.
* Where PowerPress or Seriously Simple Podcasting showed its player automatically, the Player block now goes above or below the content, wherever that plugin was set to show its player. It used to go at the end.
* The migration follows more of those plugins' settings. Where the plugin was set to show no player in the content, none is added. Where its player was for signed-in members only, the post is listed under "Check by hand" and left as it is. For Seriously Simple Podcasting, its audio field counts only on a post type that plugin uses for episodes, and an episode is one player, credited to that plugin.
* PowerPress's automatic player now stops showing on a migrated post on sites where PowerPress's settings were never saved.
* A dry-run report saved by an earlier version can't be used to swap a player that an old plugin showed automatically. The swap says so and changes nothing: scan again.

= 1.0.4 =
* The plugin's licence and the bundled player's MIT licence are now `license.txt` and `assets/showfm-embed-license.txt`, so every file in the plugin has a standard file type. Nothing else changes.

= 1.0.3 =
* Renames a block editor CSS class whose selector text was read as a remote file host. The editor looks and works the same, and the plugin still loads no files from other sites.

= 1.0.2 =
* The plugin's built-in hosts are show.fm's production services only. A site's own code can select another show.fm environment for testing with the `showfm_environment` filter, which replaces the `SHOWFM_API_URL` and `SHOWFM_APP_URL` constants. The block editor gets the same hosts from the site.
* Bundles @showfm/embed 1.6.2, which names only production hosts.
* A connection is tied to the show.fm API that issued its key. If the site's environment changes, the plugin asks to reconnect and never sends the old key to the new one.

= 1.0.1 =
* Posts created by Publish to WordPress save the episode's title, listen page and audio in their blocks, as the editor does, so their first view has a readable fallback. The plugin also fills its cache for the episode during the sync and clears the post's cache whenever that changes, so page caches don't keep an empty first render.
* The Connection tab shows each show's address from show.fm.
* `wp showfm cache flush` reports the new cache version when the site uses a persistent object cache.
* With "Load players only after a visitor clicks" on, a Transcript block for an episode without a transcript shows nothing instead of a "Load transcript" box, and a Transcript block with its own height reserves that height before it loads.
* "Include the transcript" (Settings > show.fm > Publishing) starts the way the connection was approved: on with "Include transcripts in posts", off without it. For a connection made before 1.0.1 it starts on until show.fm tells the site, which the plugin asks soon after you open the Publishing tab.
* Disconnecting, or reconnecting to another site, clears the last sync time and the sync errors, so the new connection shows "never" until it first syncs. Reconnecting the same site keeps them.

= 1.0.0 =
* First public release.
* Player, Episode list, Play button and Transcript blocks, the `[showfm]` shortcode and show.fm oEmbed, rendered on the server from a local cache with no request on page view.
* Block editor pickers for shows and episodes, block settings, the heading level control and in-block messages for scheduled, unavailable, paused and unreachable episodes.
* Settings > show.fm with Connection, Publishing, Display and Migrate tabs, and admin notices for key expiry, a refused key, a plan pause and a publishing problem.
* Connect a site to show.fm in the browser or with WP-CLI. The site key is stored encrypted.
* Publish to WordPress: new episodes become posts that follow the episode when it is rescheduled, unpublished or deleted, and keep any edits made in WordPress.
* Embed migration from eight podcast hosts, with a dry run, episode picks and revisions to undo.
* `wp showfm cache flush` (with `--network` on multisite) clears the plugin's cache of show.fm data.
* show.fm embeds in pasted links are always replaced with the plugin's local player, or a plain link when it can't play them locally.
* The Player, Episode list and Play button can open a mini-player, with a choice of corner. The Player's is off by default and takes over when a visitor scrolls past it while it plays.
* Bundles @showfm/embed 1.6.1. Every element carries `platform="wordpress"`, so with the credit setting off, no show displays "Powered by show.fm".

== Upgrade Notice ==

= 1.1.0 =
Embed migration now covers custom post types and has its own Undo. If you saved a dry run with an earlier version, scan again before you swap.

= 1.0.4 =
Renames the two licence files. Nothing else changes.

= 1.0.3 =
Renames a block editor CSS class. Nothing else changes.

= 1.0.2 =
Production hosts only. Sites that set `SHOWFM_API_URL` or `SHOWFM_APP_URL` use the `showfm_environment` filter instead.

= 1.0.1 =
Fixes empty first renders of synced posts behind page caches, and smaller display and WP-CLI issues.

= 1.0.0 =
First public release.
