"""Exercise local preview selection and manifests without a Docker daemon or cluster."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import call, patch

import atlas_preview as preview


ROOT = Path(__file__).resolve().parents[1]
URL = "http://git.argocd.svc/preview.git"
SHA = "d" * 40
IMAGES = ["atlas-web:" + "a" * 64, "atlas-api:" + "b" * 64]


class Preview(unittest.TestCase):
    def test_failure_reclaims_only_temporary_namespace(self):
        with patch.object(preview, "owned", return_value=None), patch.object(preview, "up") as up, \
             patch.object(preview, "operate", side_effect=SystemExit("failed")), \
             patch("atlas_preview_cleanup.cleanup") as cleanup, self.assertRaises(SystemExit):
            preview.smoke(argparse.Namespace())
        name = up.call_args.args[1]
        self.assertNotEqual(name, preview.name_for(ROOT))
        cleanup.assert_called_once_with(name)

    def test_worktree_root(self):
        self.assertEqual(preview.worktree_pin(ROOT), preview.output("git", "rev-parse", "HEAD"))
        with self.assertRaisesRegex(SystemExit, "worktree root"):
            preview.worktree_pin(ROOT / "web")

    def test_targets_are_worktree_scoped(self):
        name = preview.name_for(ROOT)
        self.assertEqual(name, preview.name_for(ROOT / "api/.."))
        self.assertNotEqual(name, preview.name_for(ROOT.parent / "other" / ROOT.name))
        namespace, project, app = preview.objects(name, URL, SHA, IMAGES)
        self.assertEqual(namespace["metadata"]["name"], name)
        self.assertEqual(project["spec"]["sourceRepos"], [URL])
        self.assertEqual(project["spec"]["destinations"], [app["spec"]["destination"]])
        self.assertEqual(app["spec"]["destination"]["namespace"], name)
        self.assertEqual(app["spec"]["project"], project["metadata"]["name"])
        self.assertEqual(app["spec"]["source"]["targetRevision"], SHA)
        self.assertEqual(app["spec"]["source"]["kustomize"]["images"], IMAGES)
        patch = json.loads(app["spec"]["source"]["kustomize"]["patches"][0]["patch"])
        api = patch["spec"]["template"]["spec"]["containers"][0]
        env = {row["name"]: row["value"] for row in api["env"]}
        self.assertEqual(api["name"], "api")
        self.assertEqual(env["ATLAS_PREVIEW"], name)
        self.assertEqual(env["ATLAS_API_IMAGE"], "b"*64)
        self.assertEqual(env["ATLAS_WEB_IMAGE"], "a"*64)
        self.assertNotIn("OTEL_EXPORTER_OTLP_ENDPOINT", env)

    @patch.object(preview, "output")
    def test_refuse_unowned_or_redirected_targets(self, output):
        output.return_value = '{"metadata": {}}'
        with self.assertRaises(SystemExit):
            preview.owned("Namespace", "preview")
        _, _, app = preview.objects("preview", URL, SHA, IMAGES)
        app["spec"]["destination"]["namespace"] = "argocd"
        output.return_value = json.dumps(app)
        with self.assertRaises(SystemExit):
            preview.owned("Application", "preview")

    @patch.object(subprocess, "run")
    def test_wait_for_health_through_the_web_proxy(self, run):
        run.return_value.returncode = 1
        self.assertFalse(preview.proxy_ready("preview"))
        run.return_value.returncode = 0
        run.return_value.stdout = '{"ready":false}'
        self.assertFalse(preview.proxy_ready("preview"))
        run.return_value.stdout = '{"ready":true}'
        self.assertTrue(preview.proxy_ready("preview"))
        self.assertIn("deployment/web", run.call_args.args[0])

    @patch.object(preview, "proxy_ready", lambda name: True)
    @patch.dict(os.environ, ATLAS_GIT_URL=URL, ATLAS_GIT_REV=SHA)
    @patch.object(preview, "owned", return_value={})
    @patch.object(preview, "ready", return_value=True)
    @patch.object(preview, "load_images")
    @patch.object(preview, "build", side_effect=IMAGES)
    @patch.object(subprocess, "run")
    def test_crossed_sources(self, run, build, load, ready, owned):
        preview.up(argparse.Namespace(worktree="A", ui=None, api="B"), "preview")
        self.assertEqual(build.call_args_list, [call("web", "A"), call("api", "B")])
        load.assert_called_once_with(IMAGES)
        app = json.loads(run.call_args.kwargs["input"])
        self.assertEqual(app["spec"]["source"]["kustomize"]["images"], IMAGES)

    @patch.object(preview, "output")
    def test_stale_argo_health_does_not_accept_prior_api(self, output):
        state = {"sync": {"revision": SHA, "status": "Synced"}, "health": {"status": "Healthy"}}
        pods = [{"metadata": {}, "spec": {"containers": [{"image": image}]},
                 "status": {"containerStatuses": [{"ready": True}]}} for image in IMAGES]
        output.return_value = json.dumps({"items": pods})
        self.assertTrue(preview.ready("preview", state, SHA, IMAGES))
        self.assertFalse(preview.ready("preview", state, SHA, IMAGES, deploying=True))
        pods[1]["spec"]["containers"][0]["env"] = preview.preview_env("preview", IMAGES)
        output.return_value = json.dumps({"items": pods})
        self.assertTrue(preview.ready("preview", state, SHA, IMAGES, deploying=True))
        self.assertFalse(preview.ready("preview", state, "f" * 40, IMAGES))
        self.assertFalse(preview.ready("preview", state, SHA, [IMAGES[0], "atlas-api:new"]))
        pods[1]["status"]["containerStatuses"][0]["ready"] = False
        output.return_value = json.dumps({"items": pods})
        self.assertFalse(preview.ready("preview", state, SHA, IMAGES))

    @unittest.skipUnless(shutil.which("kubectl"), "kubectl kustomize unavailable")
    def test_render_local_overrides(self):
        with tempfile.TemporaryDirectory(dir=ROOT) as directory:
            path = Path(directory)
            shutil.copytree(ROOT / "dev/k8s/preview", path / "base")
            overrides = [{"name": image.split(":")[0], "newTag": image.split(":")[1]}
                         for image in IMAGES]
            (path / "kustomization.yaml").write_text(json.dumps(
                {"resources": ["base"], "images": overrides}))
            text = subprocess.check_output(["kubectl", "kustomize", path], text=True)
        for image in [*IMAGES, "postgres:16.6-bookworm", "memgraph/memgraph:3.5.0"]:
            self.assertIn("image: " + image, text)
        self.assertNotIn("hostPath:", text)
        self.assertNotIn("persistentVolumeClaim:", text)
        self.assertIn("@build-db/postgres", text)
        self.assertEqual(text.count("emptyDir:"), 3)
        self.assertEqual(text.count("type: Recreate"), 4)


if __name__ == "__main__":
    unittest.main()
