# Releasing to WordPress.org

My notes for submitting show.fm to the WordPress.org plugin directory, starting with 1.0.2,
and for each release after it. I submitted 1.0.2 on 9 October 2026, and 1.0.4 replaces it in
review (see "Review history" below).

## Before I submit

- **Account.** I submit under my own WordPress.org account, `danmaby`. The readme's
  `Contributors: danmaby` line must name a real WordPress.org user, and the submitter
  becomes the plugin's first committer. After approval I add the others (see "Committers"
  below).
- **Two-factor authentication.** WordPress.org has required 2FA for plugin authors since
  1 October 2024. I turn it on in the account's security settings before I submit.
- **SVN password.** Committing to the plugin's SVN needs the SVN password from the same
  security page, not my account password. I generate it once the plugin is approved.

## Build and check the zip

```sh
npm ci
composer install
npm run env:start
npm run release            # dist/showfm-1.0.4.zip, checked against bin/release-files.txt
```

`npm run release` stops if the plugin header, `SHOWFM_VERSION` and the readme's Stable tag
disagree, if the zip holds anything other than the files in `bin/release-files.txt`, if any
file isn't one of the file types a plugin normally holds (php, js, css, txt, json, pot), if any
shipped file names a show.fm development host, or if any shipped file contains the name of a
placeholder image service, such as `placeholder.com` (see "Review history"). The plugin's built-in hosts are
production only. A development environment is selected by a must-use plugin through the
`showfm_environment` filter, kept outside this repository. CI
runs the same build, the allow-list check and Plugin Check (Plugin Repo category) on every
pull request. I only submit a zip from a green `main`, ideally the `showfm-zip` artifact of
that CI run.

On 8 October 2026 the 1.0.0 zip passed Plugin Check with no errors and no warnings in every
category, including the runtime and experimental checks, and so has each release since.

## Publish the GitHub release

The plugin's public download, until WordPress.org approves it, is a GitHub release. Once the
release PR is merged and `main` is green:

1. Download the `showfm-zip` artifact from the CI run on `main`, or build it with
   `npm run release` from a clean checkout of that commit.
2. Tag the merge commit with the version, such as `v1.0.4`, and push the tag.
3. Create the GitHub release from that tag, with the version's changelog from `readme.txt`
   as its notes, and attach the zip, such as `showfm-1.0.4.zip`.
4. Check the attached zip installs on a fresh site before I share the link.

## Submit

1. Sign in and open <https://wordpress.org/plugins/developers/add/>.
2. Upload `showfm-1.0.4.zip`.
3. **Check the slug.** WordPress.org builds the slug from the Plugin Name, so the form shows
   `show-fm-podcast-player` (`sanitize_title( 'show.fm Podcast Player' )`). I want `showfm`,
   the plugin's text domain, which translate.wordpress.org needs to match the slug. I ask
   for `showfm` in the reviewer notes, and again in a reply to the confirmation email
   straight away. The team can change a slug only before approval.
4. Paste the reviewer notes below.

### Reviewer notes

> show.fm is a podcast hosting service run by show.fm Ltd., which I represent. This plugin
> is our official WordPress plugin, and we own the show.fm name.
>
> Slug: please use `showfm` rather than the generated `show-fm-podcast-player`. `showfm`
> is the plugin's text domain, which translate.wordpress.org needs to match the slug, and it
> also matches our GitHub repository (ShowDotFM/showfm-wordpress) and our npm package
> (@showfm/embed).
>
> What it does: player blocks, a shortcode and oEmbed for public show.fm podcasts, with no
> account needed, and two booking blocks for a show's booking links. Connecting a show.fm
> account adds posting new episodes as WordPress posts, and a tool that swaps embeds from
> other podcast hosts for show.fm blocks.
>
> External services: the readme's External services section lists every request, what it
> sends, and when. The plugin sends nothing until you add a show or a booking form to a page
> or connect the site. There is no telemetry.
>
> Bundled code: `assets/showfm-embed/` is an unmodified copy of our MIT-licensed
> `@showfm/embed` package (source: github.com/ShowDotFM/showfm-embed). A test checks it
> byte for byte against the npm release. One of its files, `chunks/hls-*.js`, is the
> package's build of hls.js (Apache License 2.0, source: github.com/video-dev/hls.js), which
> plays an episode's video. The licences and notices of all the third-party code in
> those files are in `assets/showfm-embed-third-party-notices.txt`. `build/` is compiled from `src/` in
> github.com/ShowDotFM/showfm-wordpress with `@wordpress/scripts`. No script loads from a
> CDN.
>
> Credit: "Powered by show.fm" is off unless the site owner turns it on in
> `Settings > show.fm > Display`.
>
> Testing: the player blocks work with any public show.fm show. Type a show's address, such as
> <https://the.show.fm/>, into a Player block.

## Review history

- **9 October 2026, automated pre-review of 1.0.2.** It confirmed the slug `showfm` and
  listed "Calling files remotely" in `build/index.css` and `build/index-rtl.css`. The editor
  selector `.showfm-placeholder.components-placeholder` contains the text `placeholder.com`,
  a placeholder image service, so the scanner read it as a remote file. I replied without a
  new zip, and the reviewer wrote back on 11 October that no change had been made.
- **1.0.3** renames the class to `showfm-setup`, and `npm run release` now fails if any
  shipped file contains `placeholder.com`. When a scanner flags text, I change the text and
  upload a new zip rather than only explaining it.
- **14 October 2026, manual review of 1.0.3.** It listed "Not permitted files", with
  `assets/showfm-embed-LICENSE` as the example: a file with no extension isn't a type a
  plugin normally holds. The plugin's own `LICENSE` had the same problem, unlisted. The
  review says it may not list every case, so I fix the whole class of problem, not only the
  example.
- **1.0.4** renames the files to `license.txt` and `assets/showfm-embed-license.txt`, and
  `npm run release` now fails on any file type outside php, js, css, txt, json and pot. I
  upload it on the "Add your plugin" page and reply to the review email.

## After approval

The approval email gives the SVN address, `https://plugins.svn.wordpress.org/showfm/`.

```sh
svn checkout https://plugins.svn.wordpress.org/showfm/ showfm-svn
cd showfm-svn

# The plugin: trunk and the 1.0.4 tag hold the zip's contents.
rsync -a --delete ../showfm-wordpress/dist/showfm/ trunk/
svn add --force trunk
svn cp trunk tags/1.0.4

# The listing assets: banners, icons and screenshots go in the top-level assets folder.
cp ../showfm-wordpress/.wordpress-org/* assets/
svn add --force assets
svn propset svn:mime-type image/png assets/*.png
svn propset svn:mime-type image/svg+xml assets/icon.svg

svn commit -m "Release 1.0.4" --username danmaby
```

`svn commit` asks for the SVN password. The assets never go in `trunk` or a tag. The
directory can take a few hours to show new images.

### Committers

Once the plugin is live, on its page, Advanced view, "Committers": I add the show.fm
company account (registered with a show.fm email address, with 2FA on) and Nathan's account
by their WordPress.org usernames. Each needs 2FA and their own SVN password. In the next
release I add both usernames to the readme's `Contributors:` line, after mine.

## Each later release

1. Bump the version in `showfm.php` (header and `SHOWFM_VERSION`), `package.json`, the
   blocks' `block.json` files, `tests/phpstan-bootstrap.php` and the readme's Stable tag,
   and add a changelog entry.
2. Run `npm run i18n:pot` and commit the `.pot`.
3. Build with `npm run release`, then bring `trunk/` in line with the new zip and tag it:

    ```sh
    cd showfm-svn
    svn update
    rsync -a --delete ../showfm-wordpress/dist/showfm/ trunk/
    # Files the release removed: rsync deleted them, and svn must delete them too.
    svn status trunk | awk '/^!/ { print $2 }' | xargs -r svn rm
    # Files the release added.
    svn add --force trunk
    svn status trunk            # check: only M, A and D lines
    svn cp trunk tags/1.0.5     # the new version
    svn commit -m "Release 1.0.5" --username danmaby
    ```

    The package's hashed chunk names change with each @showfm/embed release, so most
    releases delete and add files under `trunk/assets/showfm-embed/chunks/`.

4. If the screens changed, run `npm run wporg:screenshots` (wp-env must be running) and
   `npm run wporg:assets`, check the images by eye, and copy them into `assets/`.

## Support

- `wp showfm cache flush` clears the plugin's cache of show.fm data on one site, and
  `wp showfm cache flush --network` on every site of a network. It's the first thing to try
  when a player block shows old episode details. Pages fall back to each player block's saved
  copy until the background refresh catches up.

## The bundled package and WordPress.org

- The plugin bundles @showfm/embed 1.9.1 and checks every file against the npm release.
- From 1.8.0 the package builds in hls.js (Apache License 2.0) as `chunks/hls-*.js`, for
  video. hls.js's own build holds six more packages (eventemitter3, url-toolkit and four
  `@svta/cml-*`) and three source files with notices of their own, and `v1.js` holds
  Svelte's runtime and esm-env. The package's `LICENSE` is its MIT text only, so the plugin
  ships the licences and notices of all of that as
  `assets/showfm-embed-third-party-notices.txt`, and the readme names it.
- I do not write that file by hand. The package's build writes it from the installed
  packages. 1.9.1, like 1.8.0, was released before that, so the file here is what the
  package's generator wrote from the `v1.9.1` tag, whose build equals the npm release file
  for file.
  It is kept byte for byte, with no heading of the plugin's own, so it names the files as
  the package lays them out (`dist/cdn/...`, `dist/index.js`). The plugin carries
  `dist/cdn` as `assets/showfm-embed/`, and nothing of `dist/index.js`.
- `scripts/embed-assets.mjs` holds three things about it, and no more:
    - The SHA-256 of the notices text is recorded for each package version, and the file
      must be the text recorded for the pinned version. With no entry for that version the
      script stops, so a bump stops until someone records the notices for the new version.
      The script cannot tell whether the text recorded is right for the bundle.
    - The hls.js version the notices name (1.7.4) is the version string in the hls chunk.
    - Under `dependencies` in its `package.json` the package declares hls.js and nothing
      else. A release that declares another package there stops the script until someone
      has checked that the notices name it. The script does not read the peer dependencies
      (the package declares one, svelte).
- None of those reads the bundled code. Whether the notices text is right for a bundle
  rests on the package's generator, which reads the installed packages: code compiled
  into a dependency, and the packages the build compiles in, such as Svelte, are in no
  list the plugin can check.
- When the package ships its own notices file in `dist/cdn`, the plugin copies that file
  from there with the rest, the asset check holds it byte for byte like every other file,
  and `assets/showfm-embed-third-party-notices.txt` and its hash go. It then needs a line
  in `bin/release-files.txt`, and the readme names the new path.
- Every player element carries `platform="wordpress"`, so with `credit="off"` (the default)
  no show displays "Powered by show.fm" (guideline 10). The two booking elements carry
  neither attribute and show no credit: the bundled booking code has none to show.
- Load on click uses the package's self-hosting `click-loader-local.js`. It names no host,
  and the CDN loader is not in the zip. `npm run release` fails if any shipped script names
  embed.cdn.media (guideline 8).
- When I bump the package, I keep both rules: the exact version, verified against npm, and
  no CDN URL in any shipped script.
- A bump can change what a Player already on a site shows, loads or stores, with no change
  to the post: 1.8.0 added video and "Report this episode" that way. 1.9.0 added the booking
  elements, which a page gets only from a booking block or shortcode, and 1.9.1 made
  `showfm.load()` load them. So with each bump I
  read the package's changelog and README for both, and bring the readme's "What do
  visitors' browsers request?" (in its FAQ) and the suggested privacy text (`Privacy::text()`, the same words) in
  line. `tests/phpunit/test-privacy.php` fails if a bundled script uses the browser's
  storage anywhere the text doesn't say. The booking blocks have a paragraph of their own
  (`Privacy::booking()`), which `tests/phpunit/test-booking.php` holds to the readme word for
  word, with the links to Cloudflare's terms and privacy policy for the bot check.
- New chunk names go in `bin/release-files.txt`, one line each.
- Until the package ships its own notices file, a bump also takes the notices text for
  the new release from the package's generator, and its SHA-256 goes in
  `scripts/embed-assets.mjs` under the new version. The script stops until it is there.
  The text can differ between releases even when hls.js does not change: a new chunk that
  holds Svelte's runtime changes one line. The npm lockfile here may resolve a newer
  hls.js than the chunk was built from: the notices and the readme name the version in
  the chunk.
