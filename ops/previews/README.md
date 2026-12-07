# VPS previews

GitHub Actions builds both projects from the head of completed CI runs for `main` and same-repository PRs, including stacked PRs. The preview workflow has read-only contents access and runs without a shared build cache. Its artifacts identify the triggering branch and commit. Production continues to deploy through Vercel.

The VPS checks the current `main` and open same-repository PR heads each minute. It verifies the successful workflow run against its originating CI run, GitHub's archive digest, and the branch and commit in the manifest. Each archive and its extracted contents are limited to 64 MiB. Both projects switch together. The previous build stays live while CI builds a new head. The timer removes previews for closed branches and serves up to 30 hosts across both projects (main and the 14 oldest distinct PR branches).

Preview URLs follow `<slug>.preview.ts0.dev` and `<slug>.preview.ts0.app`. The site adds trailing slashes to extensionless paths and removes extra slashes after filenames. The URL app keeps Vercel's default slash behavior. Both projects serve `X-Robots-Tag: noindex, nofollow` and a restrictive `robots.txt`. The previews are public. Story Studio displays “Chat is unavailable right now. You can still edit the report in Source.”

## VPS setup

Point `*.preview` A records in both Vercel DNS zones to the public IPv4 address of the preview ingress. Add AAAA records pointing to its public IPv6 address if Traefik is reachable over IPv6. Coolify's existing `http` and `https` entry points and `letsencrypt` resolver handle routing and per-host certificates. The preview server joins the existing `coolify` Docker network and publishes zero ports on the host.

Copy `compose.yaml`, `nginx.conf`, `pull.py` and both units to `/etc/ts0-previews/` on the VPS. Run the following as root there.

```sh
install -d -m 755 /srv/ts0-previews
ln -sfn active/site /srv/ts0-previews/site
ln -sfn active/url-app /srv/ts0-previews/url-app
docker compose -f /etc/ts0-previews/compose.yaml up -d
install -m 644 /etc/ts0-previews/ts0-previews-pull.* /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now ts0-previews-pull.timer
```

Create a fine-grained GitHub personal access token with resource owner `brunnolou`, repository access limited to `ts0`, and these repository permissions.

- Actions, Contents and Pull requests — Read
- Commit statuses — Read and write

On your workstation, set `TS0_PREVIEWS_SSH_HOST` to a local SSH config alias that connects to the VPS as root. Configure the host address and identity file in that SSH config. Run the command below and paste the token at the hidden prompt. It writes `/etc/ts0-previews/env` with mode `0600` and starts the puller. The timer skips its service until the file exists and has content.

```sh
ssh -t -o IdentitiesOnly=yes "$TS0_PREVIEWS_SSH_HOST" 'umask 077; read -rsp "GitHub token: " token && printf "\n" && test -n "$token" && env_file=$(mktemp /etc/ts0-previews/.env.XXXXXX) && printf "TS0_PREVIEWS_GITHUB_TOKEN=%s\n" "$token" > "$env_file" && mv -f "$env_file" /etc/ts0-previews/env && systemctl start ts0-previews-pull.service'
```

After the workflow lands on `main`, its push CI completion triggers the first build. Re-run the current CI run for each existing PR to backfill its preview without changing the branch. A successful deployment writes `preview/ts0.dev` and `preview/ts0.app` commit statuses. GitHub stores one latest status per context on each commit, so branches sharing a commit share the status links. Use `journalctl -u ts0-previews-pull.service -n 50` to inspect the timer's work.

## Verify without a token

Run `python3 -B ops/previews/test.py -v`. For a live check, build both outputs locally and package `site/dist` as `site/` and `examples/url-app/dist` as `url-app/` in an uncompressed tar. Include a root `manifest.json` with `branch` and `sha` string fields. As root on the VPS, run `python3 /etc/ts0-previews/pull.py --publish-local /path/to/preview.tar BRANCH SHA`.

## Remove

On the VPS, disable the timer first. Remove the preview router file, container, units, credentials and content as root.

```sh
systemctl disable --now ts0-previews-pull.timer
systemctl stop ts0-previews-pull.service
rm -f /data/coolify/proxy/dynamic/ts0-previews.yaml
docker compose -f /etc/ts0-previews/compose.yaml down
rm -f /etc/systemd/system/ts0-previews-pull.{service,timer}
systemctl daemon-reload
rm -rf /srv/ts0-previews /etc/ts0-previews
```

Remove the `*.preview` records added to both Vercel DNS zones using `vercel dns ls` and `vercel dns rm <record-id>`. Revoke the dedicated GitHub token. Removing the workflow from `main` stops future preview builds.
