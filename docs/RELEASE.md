# Releases

How a new version of poe2filters.com and the desktop app goes out.
Work happens on `dev`. **Only the owner (or Claude with his go-ahead) merges `dev` into `main`; a merge into
`main` deploys the website and, when the app's build changed, releases the app** ([CI.md](CI.md)).

## Where things stand

- The website has been open to everyone since December 8, 2026. Releases up to now were named **Beta V1** to **Beta V17**.
- The next release is **Version 1.0** (app build `1.0.0`): the first full official version, and the end of the beta.
- Path of Exile sign-in and account sync stay off (`FEATURE_POE_SYNC`) until Grinding Gear Games approves
  the application ([FUTURE-GGG.md](FUTURE-GGG.md)).

## Names and numbers

- Players see a **release name** ("Version 1.0"), never a build number (`1.0.0`).
- After 1.0: a release with new features is "Version 1.1" (build `1.1.0`), and a fix on its own takes the next
  name too, because a name is used once. Build numbers only go up; installed apps compare them.
- A website-only release takes a name but no build (`--site-only`).
- Old names stay as they are in the changelog, the GitHub releases and the license notes ("up to Beta V5" is a
  legal boundary, see [LICENSING.md](../LICENSING.md)).
- **Path of Exile 2 has its own 1.0** (December 11, 2026). Always write the game's out in full, "Path of Exile 2
  1.0" or "PoE2 1.0", and ours as "Version 1.0", so nobody mixes them up.

## Version 1.0: ending the beta

Already done on `dev`:

- The Beta label is off Adaptive Filtering on the site (six languages), in the app and in the filter files it writes.
- README, wiki, docs, privacy policy and the GitHub templates describe the product as it is, without "beta".
- The release notes are in [CHANGELOG.md](CHANGELOG.md) under Unreleased.

To release it, once the owner says go:

1. Branch `feature/release-version-1-0` from `dev` and run `node scripts/release.mjs "Version 1.0" 1.0.0`. This
   changes the name everywhere players see it: the app, the site's footer, /about, the editor and /changelog.
2. Retake the pictures, which show the release name: `node design/app-screenshots.cjs` for the app, and
   `docs/img/readme/site-home.webp` from a local copy of the site (1440 x 900).
3. Pull request into `dev`, then `dev` into `main`, as in [the short path](#app-releases-the-short-path) below.
4. Check that the GitHub release is named "PoE2 Filters Version 1.0", that /desktop offers it, and that an
   installed Beta V17 finds it with "Check for updates".

One thing players may notice: Adaptive Filtering's file changes once (a comment line in it no longer says Beta),
so players who use it can get one Reload Alert after updating.

Not finished, and not blocking: the Windows installer is not code signed and the Mac app is not notarized, so both
systems warn on the first install ([CODE_SIGNING.md](CODE_SIGNING.md)).

## Closing the site in an emergency

The gate from the private beta still exists and is off. Setting `"BETA_GATE": "on"` in `cloud/wrangler.jsonc` and
deploying closes the site and the API to everyone without a tester code ([SECRETS.md](SECRETS.md)), and
`robots.txt` then tells search engines to stay out. To undo a bad deploy, `npx wrangler rollback` in `cloud/` is
quicker and closes nothing.

## App releases: the short path

An app release is one merge into `main`. No PC, no tag to push: the **Release on main** workflow
(`.github/workflows/release-on-main.yml`) does the rest.

1. On a `feature/release-<name>` branch from `dev`, run
   `node scripts/release.mjs "Version 1.1" 1.1.0`. It turns the changelog's Unreleased section into the
   release and sets the name and build everywhere (`src-tauri/tauri.conf.json`, `Cargo.toml`,
   `Cargo.lock`, `main.rs`, the website's version, the files made from the changelog).
   A release with no app change uses `--site-only`: the build stays, so no app release happens.
   Pull request into `dev`, merge when green.
2. Pull request from `dev` into `main`, merge it with a **merge commit** when **App tests** and
   **Cloud tests** pass.
3. That merge starts, by itself:
   - the **CI** workflow, which deploys the website;
   - **Release on main**: *New app version?* sees that no tag `v1.1.0` exists, checks the release
     name matches everywhere and that the build is newer than every earlier tag, and tags the
     commit. Then the **Updater self-test** (about 12 minutes), then **Release** (tests, Windows,
     macOS universal and Linux builds, update signatures, the GitHub release named
     "PoE2 Filters Version 1.1" with `latest.json`). About 35 minutes in all. The release stays a
     **draft** until the last job has attached the Windows files and checked that `latest.json`
     lists Windows, macOS and Linux; only then is it published as the latest release. Before that,
     players' apps and the site keep seeing the previous release;
   - *Show the new app on the website*, which runs the newest website deploy again: the site
     went live before the app was published, and its download buttons are filled in when it's built;
   - finally *Merge main back into dev*, which moves `dev` up to `main` (or merges `main` into it when `dev` has newer work) and rebuilds the files made
     from the changelog, so the next release starts clean. This runs after every merge into
     `main`, app release or not.
4. Check: `https://github.com/mohamedmoheyeldin/poe2filters.com/releases/latest/download/latest.json`
   shows the new version and has `windows-x86_64`, `darwin-aarch64`, `darwin-x86_64` and
   `linux-x86_64` entries.

If something fails: open **Release on main** on the Actions tab and press **Re-run failed jobs**
(the tag stays, the failed builds run again, and the draft is published at the end). A fresh run of the whole workflow would see the tag
and skip the release. If a release must start over completely, delete the GitHub release and the
tag, then run **Release on main** by hand ("Run workflow" on `main`). If *Merge main back into dev*
reports a clash, merge `main` into a branch off `dev` and open a pull request.

Why a workflow calls **Release** instead of the tag starting it: a tag pushed with the workflow's
own token never starts another workflow. A tag pushed by hand still starts **Release** by itself.

What a release attaches: `-setup.exe` (Windows), `.dmg` (macOS), `.AppImage` and `.deb` (Linux) to
download, plus the updater's own files (`latest.json`, the `.sig` files, `.app.tar.gz`, and the
`.msi`, which exists only so apps installed from an older `.msi` keep updating).

### Hotfix on a patch day (about 30 minutes, most of it waiting for builds)

1. Branch `hotfix/<what>` from `main`, fix, and cut the patch build with
   `node scripts/release.mjs "<next name>" 1.1.1`. Pull request into `main`;
   **App tests** and **Cloud tests** must pass.
2. Merge. **Release on main** tags `v1.1.1`, runs the updater self-test and publishes the
   release (about 35 minutes), then merges `main` back into `dev` by itself.

### What never needs an app release

The app only carries code. Everything players see change from day to day comes from the website:

- filters, looks, item tiers, strictness rules and sounds: built by the site (a deploy of
  `main`, or the site's own 30-minute job) and downloaded by the app on its schedule;
- the lists the app shows (looks, classes, release notes): read from poe2filters.com.

So a new league's items, a tier change or a new look ships with a website deploy alone. A changed
log line in the game is the exception when the reading code itself must change: see
`src-tauri/tests/fixtures/client-logs/README.md`.

## Testing the updater before a release

Never publish a public release to test the updater.

**Automatic (Linux, every time):** the *Updater self-test* workflow, or `bash scripts/updater-selftest.sh`
on a Linux machine. It builds an old and a new version with throwaway keys and a feed on
127.0.0.1, then checks that the update installs, that settings and files are kept, and that an
update signed with another key, changed after signing, or not signed at all is refused.

**By hand (Windows and macOS, before a release that changes the updater, Tauri, or signing):**

1. On a test PC, install the previous public version from the Releases page. Change a setting
   and install a filter.
2. Actions > Release > "Run workflow" on the release branch. This builds everything with the real
   signing key and keeps the installers as workflow artifacts. It publishes nothing.
3. Download the new installer from that run and install it over the old version. The app must
   start, and still show the changed setting and the installed filter. This is the same installer
   the updater would run, so it proves the install and the kept data on that system.
4. Merge the release into `main` (it tags and publishes by itself). Then, on a second PC (or after putting the previous version back), open the
   app and press "Check for updates": it must find the new version, install it and restart.
5. If step 4 fails: delete the release. Players on the old version are untouched, because their
   app only moves forward on a valid, signed `latest.json`. Fix, and tag the next patch version.

What the hand check can't show is the refusal of a bad update; the automatic test covers that
with the same updater code on Linux.

The signature check itself can't be switched off from outside: the public key is compiled into
the app (`src-tauri/tauri.conf.json`), and the update files are signed in the Release workflow with
the `TAURI_SIGNING_PRIVATE_KEY` secret. **Never change that key pair**: installed apps would
refuse every later update. If the private key is ever lost or leaked, see `SECRETS.md`.

## Release log

- **2026-12-10, Beta V6 (app build 0.8.0), Adaptive Filtering.** The owner authorized this merge to
  `main` for this one task in his spec of 2026-12-10 05:41 UTC (Phase 7). Cut with
  `node scripts/release.mjs "Beta V6" 0.8.0` on `release/adaptive-filtering` (from `dev`), merged
  into `main` when every check passed, then synced back into `dev`. The app tag `v0.8.0` is pushed
  from the owner's PC after his OK. The rule for everything else stays: nothing goes to `main` without
  the owner's go-ahead.
- **2026-12-11, Beta V10 (app build 0.12.0), the quality fixes.** The first release cut without a
  PC: merged into `main` and tagged, built and published by **Release on main**. The owner gave full
  control to merge and release on 2026-12-11.
- **2026-12-30, Beta V17 (app build 0.17.0).** The last Beta release. Every release, with what changed, is in
  [CHANGELOG.md](CHANGELOG.md).
