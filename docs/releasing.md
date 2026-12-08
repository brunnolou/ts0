# Releasing ts0

Run `pnpm changeset` in PRs that change what an npm package ships. Select the
affected packages, bump type, and changelog entry. Changesets versions `ts0`,
`@ts0/core`, `@ts0/react`, `@ts0/dom`, `@ts0/ai`, and `@ts0/ui-sdk` together
because their workspace references resolve to exact versions. `@ts0/style`
has its own version. The packed consumer check verifies that `ts0` installs
`@ts0/core` at its own version.

After CI passes on `main`, the release workflow opens or updates the
**chore: version packages (beta)** PR. Review the versions and changelogs, then merge
the PR to release. On a PR created with `GITHUB_TOKEN`, use **Approve workflows
to run** if GitHub requires approval for its checks.

After CI passes on the merge commit, the release workflow publishes the exact
tarballs installed by `pnpm check:consumer`. It uploads missing versions under
`beta`, then moves `latest` to the new versions once all uploads succeed. This
keeps unqualified installs on the current release throughout the beta period.

If an upload or tag update fails, rerun the failed CI jobs for the version PR's
merge commit. The release resumes while those package versions are still current
on `main`, even if more changesets have merged. If the artifact expired, rerun
all jobs for that same commit to regenerate its tested tarballs.

## First-time setup

1. In GitHub Actions settings, enable **Allow GitHub Actions to create and
   approve pull requests**. Create a GitHub environment named `npm` and restrict
   it to `main`.
2. Publish new package names from `main` using an npm account with publishing
   access. Use the tarballs from the successful CI run and check that each
   exact workspace dependency is available on npm before publishing it.
3. Prepare the version PR for the packages that need a release.
4. When that PR is ready to merge, configure an npm Trusted Publisher for each
   package. Use repository `brunnolou/ts0`, calling workflow `ci.yml`, and
   environment `npm`. Enable both **Allow npm publish** and **Allow npm dist-tag**.
   Each configuration must complete its first successful publish within
   [two days](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry).
5. Set the GitHub Actions repository variable `NPM_PUBLISH` to `true`, merge the
   version PR, and confirm the new versions are on npm.

## Unscoped runtime entry

The registry rejected the first publication of `ts0` because its name is too
similar to existing packages. CI still builds and verifies the tarball against
the matching `@ts0/core` version. If npm approves the name, publish the matching
`@ts0/core` version first, publish the tested `ts0` tarball, configure its Trusted
Publisher, and add `ts0` to `packageDirectories` in `scripts/npm-release.mjs`.
