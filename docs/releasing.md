# Releasing ts0

Run `pnpm changeset` in PRs that change what an npm package ships. Select the
affected packages, bump type, and changelog entry. Changesets versions `core`,
`react`, `dom`, and `ai` together because their workspace references resolve to
exact versions. `style` has its own version.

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
2. Publish the initial `@ts0/ai` beta from `main` using an npm account with
   publishing access. Install the workspace with `pnpm install --frozen-lockfile`
   and confirm the exact `core` and `react` peer versions are available on npm.
   Then run `pnpm --filter @ts0/ai publish --access public --tag latest`.
3. Prepare the first version PR with new versions for all five `@ts0/*`
   packages, including the independently versioned `style` package.
4. When that PR is ready to merge, configure an npm Trusted Publisher for each
   package. Use repository `brunnolou/ts0`, calling workflow `ci.yml`, and
   environment `npm`. Enable both **Allow npm publish** and **Allow npm dist-tag**.
   Each configuration must complete its first successful publish within
   [two days](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry).
5. Set the GitHub Actions repository variable `NPM_PUBLISH` to `true`, merge the
   version PR, and confirm the new versions are on npm.
