# Automated releases

This document describes the trusted release process for `@gbrennon/good-news-everyone`.

## Required secrets

Configure these repository secrets before opening a release pull request:

- `NPM_TOKEN`: npm publication token for `@gbrennon/good-news-everyone`.
- `GH_RELEASE_TOKEN`: GitHub token that can create releases and upload assets.

Codeberg operations use the built-in Forgejo Actions token.

## Prepare a release

Create the release branch from a clean, up-to-date `main` branch:

```bash
git switch main
git pull --ff-only origin main
git switch -c release/v0.2.0
```

Then update the package version:

```bash
npm version 0.2.0 --no-git-tag-version
```

The repository helper can perform the branch creation, version bump, and commit:

```bash
scripts/bump_version.sh minor
scripts/bump_version.sh minor --rc
```

The helper requires a clean `main` worktree and does not push the branch. Push it
before opening the pull request:

```bash
git push -u origin release/v0.2.0
```

If the release branch/worktree already exists, run `npm version` there instead
of running the helper.

Use `--rc` to create or increment a release candidate. A `patch` bump from an RC promotes it to the
matching stable version.

## Validate the release pull request

The release pull request workflow validates the branch name and package version. It verifies the
npm, GitHub, and Codeberg credentials. It does not publish packages, create tags, or create
releases.

The workflow checks out the trusted default branch and reads `package.json` from the pull request
commit. It does not execute actions from the pull request while release secrets are available.

## Merge and publish

After the release pull request merges:

1. The tag workflow creates the matching `vX.Y.Z` tag.
2. Verify the tag points to the release merge commit.
3. A tag push normally triggers the npm, Codeberg, and GitHub workflows.
4. Confirm all three destination workflows reach terminal success.

If the tag exists but one or more destination workflows do not appear, use the
manual dispatch procedure in [Recovery](#recovery).

## Release artifacts

The package is published to npm as `@gbrennon/good-news-everyone@X.Y.Z`.

RC packages use the npm `next` dist-tag. Stable packages use the npm `latest` dist-tag.

The generated `gbrennon-good-news-everyone-X.Y.Z[-rc.N].tgz` file is attached to both Codeberg and
GitHub releases. RC releases are marked as prereleases on both forges.

## Release notes automation

Forge release workflows generate release notes with the pinned `git-cliff` version and
`scripts/release-notes.sh`. The npm workflow does not generate release notes.

For local inspection, `scripts/changelog.sh` renders the complete history and
accepts an optional output path. Release automation does not require local use
of either script.

## Recovery

Inspect the exact tag, merge commit, and workflow tasks before retrying:

```bash
git ls-remote --tags origin refs/tags/vX.Y.Z
fj actions tasks --repo gbrennon/good-news-everyone
```

The tag workflow runs only when a matching release pull request closes; it does
not support `workflow_dispatch`. If tag creation fails, inspect the failed run
first. If a safe rerun is unavailable and the tag does not exist, create the
tag manually at the verified release merge commit:

```bash
git tag vX.Y.Z <release-merge-commit>
git push origin refs/tags/vX.Y.Z
```

The npm, Codeberg, and GitHub workflows support manual dispatch. Dispatch only
the missing destination, using the tag as the workflow ref and passing its
required `ref_name` input:

```bash
fj actions dispatch publish-npm.yml vX.Y.Z \
  --repo gbrennon/good-news-everyone \
  --inputs 'ref_name=vX.Y.Z'
fj actions dispatch create-codeberg-release.yml vX.Y.Z \
  --repo gbrennon/good-news-everyone \
  --inputs 'ref_name=vX.Y.Z'
fj actions dispatch create-github-release.yml vX.Y.Z \
  --repo gbrennon/good-news-everyone \
  --inputs 'ref_name=vX.Y.Z'
```

Use the optional `source_ref` workflow input when the workflow definition must
come from a revision other than the release tag. Do not dispatch a destination
again while an equivalent run is pending or successful.

After npm publication, allow registry propagation and verify availability:

```bash
npm view @gbrennon/good-news-everyone@X.Y.Z version dist-tags --json
```

If the package version exists, do not retry publication; npm versions are
immutable. If a forge release was created but its asset upload failed, inspect
the existing release before retrying because rerunning the full workflow may
attempt to create a duplicate release.
