import io
import json
import re
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from pull import (
    GitHub,
    branch_hash,
    branch_slugs,
    extract_tar,
    install_release,
    publish,
    route_config,
)

SHA = "a" * 40


def archive(path, branch="main", sha=SHA, *, extra=()):
    with tarfile.open(path, "w") as tar:
        for name, body in {
            "manifest.json": json.dumps({"branch": branch, "sha": sha}).encode(),
            "site/index.html": b"site",
            "url-app/index.html": b"url app",
        }.items():
            member = tarfile.TarInfo(name)
            member.size = len(body)
            tar.addfile(member, io.BytesIO(body))
        for member in extra:
            tar.addfile(member)


class Slugs(unittest.TestCase):
    def test_normalizes_and_preserves_main(self):
        self.assertEqual(
            branch_slugs(["main", "Compare//Fancy__name"]),
            {
                "main": "main",
                "Compare//Fancy__name": "compare-fancy-name",
            },
        )

    def test_collisions_are_deterministic_and_do_not_steal_plain_slugs(self):
        digest = branch_hash("feature/a")
        branches = [
            "MAIN",
            "main",
            "feature-a",
            "feature/a",
            f"feature-a-{digest[:10]}",
        ]
        slugs = branch_slugs(branches)
        self.assertEqual(slugs, branch_slugs(reversed(branches)))
        self.assertEqual(slugs["main"], "main")
        self.assertEqual(slugs["feature-a"], "feature-a")
        self.assertEqual(slugs["feature/a"], f"feature-a-{digest[:11]}")
        self.assertEqual(len(set(slugs.values())), len(branches))

    def test_truncation_reserves_space_for_a_hash(self):
        branch = "long/" + "a" * 100
        slug = branch_slugs([branch])[branch]
        self.assertEqual(len(slug), 63)
        self.assertTrue(slug.endswith("-" + branch_hash(branch)[:10]))
        self.assertRegex(slug, r"^[a-z0-9][a-z0-9-]*[a-z0-9]$")


class Artifacts(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.tar = self.root / "preview.tar"
        self.destination = self.root / "staging"
        self.destination.mkdir()

    def test_extracts_both_outputs_and_checks_manifest(self):
        archive(self.tar)
        extract_tar(self.tar, self.destination, "main", SHA)
        self.assertEqual((self.destination / "site/index.html").read_bytes(), b"site")
        self.assertEqual(
            (self.destination / "url-app/index.html").read_bytes(), b"url app"
        )
        with self.assertRaisesRegex(ValueError, "manifest does not match"):
            extract_tar(self.tar, self.root / "wrong-head", "main", "b" * 40)

    def test_rejects_traversal_and_absolute_paths(self):
        for name in (
            "../escape",
            "site/../../escape",
            "/etc/passwd",
            "site/./index.html",
            "site\\escape",
        ):
            with self.subTest(name=name):
                archive(self.tar, extra=[tarfile.TarInfo(name)])
                with self.assertRaisesRegex(ValueError, "invalid archive entry"):
                    extract_tar(self.tar, self.root / name.encode().hex(), "main", SHA)
        self.assertFalse((self.root / "escape").exists())

    def test_rejects_symbolic_and_hard_links(self):
        for kind in (tarfile.SYMTYPE, tarfile.LNKTYPE):
            with self.subTest(kind=kind):
                link = tarfile.TarInfo("site/link")
                link.type = kind
                link.linkname = "site/index.html"
                archive(self.tar, extra=[link])
                with self.assertRaisesRegex(ValueError, "invalid archive entry"):
                    extract_tar(self.tar, self.root / kind.decode(), "main", SHA)

    def test_caps_total_size(self):
        archive(self.tar)
        with self.assertRaisesRegex(ValueError, "size limit"):
            extract_tar(
                self.tar,
                self.destination,
                "main",
                SHA,
                limit=self.tar.stat().st_size - 1,
            )

    def test_installs_both_projects_and_removes_closed_branches(self):
        for directory in ("releases", "snapshots"):
            (self.root / directory).mkdir()
        for project in ("site", "url-app"):
            (self.root / project).symlink_to(f"active/{project}")
        releases = {}
        for branch in ("main", "some/pr"):
            archive(self.tar, branch)
            releases[branch] = install_release(self.root, self.tar, branch, SHA, None)
        routes = self.root / "routes.yaml"
        publish(self.root, routes, releases, releases)
        self.assertTrue((self.root / "site/some-pr/index.html").is_file())
        self.assertTrue((self.root / "url-app/some-pr/index.html").is_file())
        self.assertIn("some-pr.preview.ts0.app", routes.read_text())
        publish(self.root, routes, releases, ["main"])
        self.assertTrue((self.root / "site/main/index.html").is_file())
        self.assertFalse((self.root / "site/some-pr").exists())
        self.assertFalse((self.root / "url-app/some-pr").exists())
        self.assertNotIn("some-pr.preview.ts0.app", routes.read_text())
        self.assertEqual(len(list((self.root / "releases").iterdir())), 1)


class Routes(unittest.TestCase):
    def test_only_explicit_hosts_request_certificates(self):
        http = route_config(["main", "compare-foundation"])["http"]
        routers = http["routers"]
        explicit = [
            router
            for router in routers.values()
            if router.get("tls", {}).get("certResolver")
        ]
        self.assertEqual(
            {router["rule"] for router in explicit},
            {
                "Host(`main.preview.ts0.dev`)",
                "Host(`main.preview.ts0.app`)",
                "Host(`compare-foundation.preview.ts0.dev`)",
                "Host(`compare-foundation.preview.ts0.app`)",
            },
        )
        self.assertEqual(
            {router["tls"]["certResolver"] for router in explicit}, {"letsencrypt"}
        )
        fallback = routers["ts0-previews-missing"]
        self.assertLess(fallback["priority"], explicit[0]["priority"])
        rule = fallback["rule"].split("`")[1]
        self.assertIsNotNone(re.fullmatch(rule, "missing.preview.ts0.app"))
        self.assertIsNone(re.fullmatch(rule, "ts0.app"))
        self.assertEqual(fallback["tls"], {})


class ArtifactSelection(unittest.TestCase):
    def test_selects_latest_successful_artifact_from_preview_workflow(self):
        github = GitHub("test-token")
        branch = "compare/foundation"
        name = f"ts0-preview-{SHA}-{branch_hash(branch)}"
        candidates = [
            {
                "id": i,
                "name": name,
                "created_at": f"2026-12-0{i}T00:00:00Z",
                "expired": False,
                "workflow_run": {"id": i},
            }
            for i in range(1, 6)
        ]
        run = {
            "path": ".github/workflows/preview.yml",
            "event": "workflow_run",
            "conclusion": "success",
            "display_title": "VPS preview for CI 101",
        }
        origin = {
            "path": ".github/workflows/ci.yml",
            "head_branch": branch,
            "head_sha": SHA,
            "head_repository": {"full_name": "brunnolou/ts0"},
        }
        results = {
            "/actions/runs/5": dict(run, display_title="VPS preview for CI 100"),
            "/actions/runs/4": dict(run, conclusion="failure"),
            "/actions/runs/3": dict(run, path=".github/workflows/ci.yml"),
            "/actions/runs/2": run,
            "/actions/runs/100": dict(origin, head_branch="another/branch"),
            "/actions/runs/101": origin,
            f"/actions/artifacts?name={name}&per_page=100&page=1": {
                "artifacts": candidates
            },
        }
        with patch.object(github, "get", side_effect=results.__getitem__):
            self.assertEqual(github.latest_artifact(branch, SHA, None), candidates[1])
            self.assertIsNone(github.latest_artifact(branch, SHA, 2))


if __name__ == "__main__":
    unittest.main()
