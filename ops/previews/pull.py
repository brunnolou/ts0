import argparse
import fcntl
import hashlib
import json
import os
import re
import shutil
import sys
import tarfile
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

REPO = "brunnolou/ts0"
PROJECTS = {"site": "ts0.dev", "url-app": "ts0.app"}
ROOT = Path("/srv/ts0-previews")
ROUTES = Path("/data/coolify/proxy/dynamic/ts0-previews.yaml")
MAX_BRANCHES = 30 // len(PROJECTS)
MAX_BYTES = 64 * 1024**2
MAX_ENTRIES = 12_000
WORKFLOW = ".github/workflows/preview.yml"


def branch_hash(branch):
    return hashlib.sha256(branch.encode()).hexdigest()


def branch_slugs(branches):
    slugs = {}
    needs_hash = {}
    used = set()
    for branch in sorted(set(branches), key=lambda name: (name != "main", name)):
        base = re.sub(r"[^a-z0-9]+", "-", branch.lower()).strip("-") or "branch"
        if len(base) > 63 or base in used:
            needs_hash[branch] = base
        else:
            slugs[branch] = base
            used.add(base)

    for branch, base in needs_hash.items():
        digest = branch_hash(branch)
        for length in range(10, 63):
            slug = f"{base[: 62 - length].rstrip('-')}-{digest[:length]}"
            if slug not in used:
                slugs[branch] = slug
                used.add(slug)
                break
        else:
            raise ValueError(f"cannot allocate a slug for {branch!r}")
    return slugs


def copy_limited(source, target, limit):
    total = 0
    while block := source.read(64 * 1024):
        total += len(block)
        if total > limit:
            raise ValueError("artifact exceeds size limit")
        target.write(block)


def extract_tar(path, destination, branch, sha, limit=MAX_BYTES):
    if path.stat().st_size > limit:
        raise ValueError("archive exceeds size limit")
    seen = set()
    total = 0
    # Accept an uncompressed tar and write files ourselves. Archive ownership,
    # permissions and links never cross into the served directory.
    with tarfile.open(path, "r:") as archive:
        for member in archive:
            parts = member.name.split("/")
            if (
                any(part in ("", ".", "..") or "\\" in part for part in parts)
                or (parts[0] not in PROJECTS and parts != ["manifest.json"])
                or member.name in seen
                or member.type
                not in (tarfile.DIRTYPE, tarfile.REGTYPE, tarfile.AREGTYPE)
                or (parts == ["manifest.json"] and member.size > 4096)
            ):
                raise ValueError(f"invalid archive entry {member.name!r}")
            seen.add(member.name)
            total += member.size
            if len(seen) > MAX_ENTRIES or total > limit or member.size < 0:
                raise ValueError("archive exceeds extraction limits")
            target = destination.joinpath(*parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as source, target.open("xb") as output:
                    copy_limited(source, output, member.size)

    manifest = json.loads((destination / "manifest.json").read_bytes())
    if manifest != {"branch": branch, "sha": sha}:
        raise ValueError(
            "artifact manifest does not match the requested branch and SHA"
        )
    if any(
        not (destination / project / "index.html").is_file() for project in PROJECTS
    ):
        raise ValueError("artifact is missing a project index.html")


def preview_host(project, slug):
    return f"{slug}.preview.{PROJECTS[project]}"


def route_config(slugs):
    noindex = "ts0-previews-noindex"
    service = {"service": "ts0-previews", "middlewares": [noindex]}
    wildcard = r"HostRegexp(`^[a-z0-9-]+\.preview\.ts0\.(dev|app)$`)"
    routers = {
        "ts0-previews-missing": dict(
            service, rule=wildcard, entryPoints=["https"], tls={}, priority=1
        ),
        "ts0-previews-missing-http": dict(
            service, rule=wildcard, entryPoints=["http"], priority=1
        ),
    }
    for slug in sorted(slugs):
        for project in PROJECTS:
            name = f"ts0-previews-{project}-{slug}"
            host = preview_host(project, slug)
            rule = f"Host(`{host}`)"
            routers[name] = dict(
                service,
                rule=rule,
                entryPoints=["https"],
                priority=100,
                tls={"certResolver": "letsencrypt"},
            )
            routers[f"{name}-http"] = dict(
                service,
                rule=rule,
                entryPoints=["http"],
                priority=100,
                middlewares=[noindex, "ts0-previews-https"],
            )
    return {
        "http": {
            "routers": routers,
            "services": {
                "ts0-previews": {
                    "loadBalancer": {
                        "servers": [{"url": "http://ts0-previews-static:8080"}]
                    }
                }
            },
            "middlewares": {
                noindex: {
                    "headers": {
                        "customResponseHeaders": {"X-Robots-Tag": "noindex, nofollow"}
                    }
                },
                "ts0-previews-https": {
                    "redirectScheme": {"scheme": "https", "permanent": True}
                },
            },
        }
    }


def write_routes(path, config):
    data = json.dumps(config, indent=2) + "\n"  # JSON is a subset of YAML.
    if path.exists() and path.read_text() == data:
        return
    with tempfile.NamedTemporaryFile(
        mode="w", dir=path.parent, prefix=".ts0-previews-", delete=False
    ) as temp:
        staged = Path(temp.name)
        try:
            temp.write(data)
            temp.close()
            staged.chmod(0o644)
            staged.replace(path)
        finally:
            staged.unlink(missing_ok=True)


def deployed(root):
    state = root / "active" / "state.json"
    return json.loads(state.read_bytes()) if state.exists() else {}


def install_release(root, archive, branch, sha, artifact_id):
    release = Path(tempfile.mkdtemp(dir=root / "releases"))
    try:
        extract_tar(archive, release, branch, sha)
        release.chmod(0o755)
    except Exception:
        shutil.rmtree(release)
        raise
    return {"directory": release.name, "sha": sha, "artifact": artifact_id}


def publish(root, routes, releases, branches):
    slugs = branch_slugs(branches)
    state = {
        branch: dict(release, slug=slugs[branch])
        for branch, release in releases.items()
        if branch in slugs
    }
    if state != deployed(root) or not (root / "active").exists():
        snapshot = Path(tempfile.mkdtemp(dir=root / "snapshots"))
        snapshot.chmod(0o755)
        for project in PROJECTS:
            (snapshot / project).mkdir()
            for release in state.values():
                (snapshot / project / release["slug"]).symlink_to(
                    f"../../../releases/{release['directory']}/{project}"
                )
        (snapshot / "state.json").write_text(json.dumps(state) + "\n")
        staged = root / ".active-next"
        staged.unlink(missing_ok=True)
        staged.symlink_to(snapshot.relative_to(root))
        staged.replace(root / "active")

    write_routes(routes, route_config(release["slug"] for release in state.values()))
    active = (root / "active").readlink().name
    live_releases = {release["directory"] for release in state.values()}
    for parent, keep in (("snapshots", {active}), ("releases", live_releases)):
        for directory in (root / parent).iterdir():
            if directory.name not in keep:
                shutil.rmtree(directory)
    return state


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class GitHub:
    def __init__(self, token):
        self.headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        }
        self.opener = urllib.request.build_opener(NoRedirect())

    def request(self, path, payload=None):
        headers = self.headers
        data = None
        if payload is not None:
            headers = {**headers, "Content-Type": "application/json"}
            data = json.dumps(payload).encode()
        request = urllib.request.Request(
            f"https://api.github.com/repos/{REPO}{path}", data=data, headers=headers
        )
        return self.opener.open(request, timeout=20)

    def get(self, path):
        with self.request(path) as response:
            return json.load(response)

    def heads(self):
        heads = {"main": self.get("/git/ref/heads/main")["object"]["sha"]}
        for page in range(1, sys.maxsize):
            pulls = self.get(
                f"/pulls?state=open&sort=created&direction=asc&per_page=100&page={page}"
            )
            for pull in pulls:
                head = pull["head"]
                if (
                    head["repo"]
                    and head["repo"]["full_name"] == REPO
                    and head["ref"] != "main"
                ):
                    heads[head["ref"]] = head["sha"]
            if len(heads) > MAX_BRANCHES:
                print(
                    f"Preview limit reached. Serving main and the {MAX_BRANCHES - 1} oldest PR branches.",
                    file=sys.stderr,
                )
                break
            if len(pulls) < 100:
                break
        return dict(list(heads.items())[:MAX_BRANCHES])

    def latest_artifact(self, branch, sha, installed):
        # A workflow_run build is listed under main's SHA. The artifact name
        # encodes the triggering CI run's actual head instead.
        name = f"ts0-preview-{sha}-{branch_hash(branch)}"
        candidates = []
        for page in range(1, sys.maxsize):
            artifacts = self.get(
                f"/actions/artifacts?name={name}&per_page=100&page={page}"
            )["artifacts"]
            candidates.extend(
                artifact
                for artifact in artifacts
                if not artifact["expired"]
                and artifact["name"] == name
                and artifact["workflow_run"]
            )
            if len(artifacts) < 100:
                break

        for artifact in sorted(
            candidates, key=lambda a: (a["created_at"], a["id"]), reverse=True
        ):
            if artifact["id"] == installed:
                break
            run = self.get(f"/actions/runs/{int(artifact['workflow_run']['id'])}")
            if self.matches_run(run, branch, sha):
                return artifact

    def matches_run(self, run, branch, sha):
        # GitHub sets the title before the build runs. A job can upload another
        # artifact name, but cannot change the run's originating CI run ID.
        origin_id = re.fullmatch(r"VPS preview for CI (\d+)", run["display_title"])
        if (
            run["path"] != WORKFLOW
            or run["event"] != "workflow_run"
            or run["conclusion"] != "success"
            or not origin_id
        ):
            return False
        origin = self.get(f"/actions/runs/{origin_id[1]}")
        return (
            origin["path"] == ".github/workflows/ci.yml"
            and origin["head_branch"] == branch
            and origin["head_sha"] == sha
            and (origin["head_repository"] or {}).get("full_name") == REPO
        )

    def download(self, artifact, folder):
        if artifact["size_in_bytes"] > MAX_BYTES:
            raise ValueError("ZIP exceeds size limit")
        try:
            with self.request(f"/actions/artifacts/{int(artifact['id'])}/zip"):
                raise ValueError("expected a GitHub download redirect")
        except urllib.error.HTTPError as error:
            with error:
                location = error.headers.get("Location", "")
                if (
                    error.code != 302
                    or urllib.parse.urlsplit(location).scheme != "https"
                ):
                    raise

        archive = folder / "preview.zip"
        # The signed artifact URL gets its own request without GitHub credentials.
        with (
            self.opener.open(location, timeout=25) as source,
            archive.open("wb") as target,
        ):
            copy_limited(source, target, MAX_BYTES)
        with archive.open("rb") as source:
            digest = "sha256:" + hashlib.file_digest(source, "sha256").hexdigest()
        if digest != artifact["digest"]:
            raise ValueError("downloaded artifact digest does not match GitHub")

        path = folder / "preview.tar"
        with zipfile.ZipFile(archive) as outer:
            entries = outer.infolist()
            if (
                len(entries) != 1
                or entries[0].filename != "preview.tar"
                or entries[0].file_size > MAX_BYTES
            ):
                raise ValueError("unexpected artifact ZIP contents")
            with outer.open(entries[0]) as source, path.open("wb") as target:
                copy_limited(source, target, MAX_BYTES)
        return path

    def mark_ready(self, root, release):
        sha = release["sha"]
        for project, domain in PROJECTS.items():
            url = f"https://{preview_host(project, release['slug'])}"
            recorded = root / "releases" / release["directory"] / f"status-{project}"
            if recorded.exists() and recorded.read_text() == url:
                continue
            # A new router may be serving Traefik's default certificate while
            # ACME issues the certificate. Retry on the next timer tick.
            with self.opener.open(
                urllib.request.Request(url, method="HEAD"), timeout=8
            ):
                pass
            context = f"preview/{domain}"
            statuses = self.get(f"/commits/{sha}/status?per_page=100")["statuses"]
            if not any(
                status["context"] == context
                and status["state"] == "success"
                and status["target_url"] == url
                for status in statuses
            ):
                with self.request(
                    f"/statuses/{sha}",
                    {
                        "state": "success",
                        "context": context,
                        "target_url": url,
                        "description": "Static preview deployed",
                    },
                ):
                    pass
            recorded.write_text(url)


def sync(root, routes, github):
    heads = github.heads()
    releases = deployed(root)
    failed = False
    for branch, sha in heads.items():
        try:
            installed = releases.get(branch, {}).get("artifact")
            artifact = github.latest_artifact(branch, sha, installed)
            if artifact:
                with tempfile.TemporaryDirectory(dir=root / "downloads") as directory:
                    archive = github.download(artifact, Path(directory))
                    releases[branch] = install_release(
                        root, archive, branch, sha, artifact["id"]
                    )
                print(f"Published {branch} at {sha}")
        except (OSError, ValueError, tarfile.TarError, zipfile.BadZipFile) as error:
            print(f"{branch}: {error}", file=sys.stderr)
            failed = True

    for branch, release in publish(root, routes, releases, heads).items():
        if release["artifact"] is not None and release["sha"] == heads[branch]:
            try:
                github.mark_ready(root, release)
            except OSError as error:
                print(f"{branch} status: {error}", file=sys.stderr)
                failed = True
    return int(failed)


def main():
    parser = argparse.ArgumentParser(description="Publish ts0 static previews")
    parser.add_argument("--publish-local", nargs=3, metavar=("TAR", "BRANCH", "SHA"))
    args = parser.parse_args()
    with (ROOT / ".pull-lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name in ("downloads", "releases", "snapshots"):
            directory = ROOT / name
            directory.mkdir(exist_ok=True)
        for directory in (ROOT / "downloads").iterdir():
            shutil.rmtree(directory)
        if args.publish_local:
            archive, branch, sha = args.publish_local
            if not re.fullmatch(r"[a-f0-9]{40}", sha):
                parser.error("SHA must be a full Git commit hash")
            releases = deployed(ROOT)
            if branch not in releases and len(releases) >= MAX_BRANCHES:
                parser.error("preview limit reached")
            releases[branch] = install_release(ROOT, Path(archive), branch, sha, None)
            publish(ROOT, ROUTES, releases, releases)
            return 0
        return sync(ROOT, ROUTES, GitHub(os.environ["TS0_PREVIEWS_GITHUB_TOKEN"]))


if __name__ == "__main__":
    sys.exit(main())
