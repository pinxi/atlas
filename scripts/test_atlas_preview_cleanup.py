"""Offline teardown controls. No kubectl calls or real namespaces."""

import json
import subprocess
import unittest
from unittest.mock import patch

import atlas_preview as preview
import atlas_preview_cleanup as cleanup


NAME = "atlas-preview-0123456789ab"
JOB = "atlas-check-0123456789ab"


def resource(kind, key, parent=None):
    meta = {"name": key, "uid": f"{kind}-{key}", "labels": {preview.OWNER: NAME}}
    if parent:
        meta["ownerReferences"] = [dict(kind=parent["kind"], controller=True,
                                        name=parent["metadata"]["name"], uid=parent["metadata"]["uid"])]
    return {"kind": kind, "metadata": meta}


class Cleanup(unittest.TestCase):
    def setUp(self):
        objects = preview.objects(NAME, "http://git/preview.git", "d" * 40, [])
        self.controls = {obj["kind"]: obj for obj in objects}
        self.items = []
        self.deleted = []
        self.enterContext(patch.object(cleanup, "owned", side_effect=lambda k, n: self.controls.get(k)))
        self.output = self.enterContext(patch.object(cleanup, "output", return_value='{"items": []}'))
        self.inventory = self.enterContext(patch.object(cleanup, "inventory", return_value=self.items))
        self.enterContext(patch.object(subprocess, "run", side_effect=self.delete))

    def delete(self, args, check):
        self.assertTrue(check)
        self.assertIn("--wait", args)
        kind = args[args.index("delete") + 1]
        self.assertEqual(args[args.index("delete") + 2], NAME)
        self.deleted.append(kind)
        del self.controls[{"application": "Application", "namespace": "Namespace",
                           "appproject": "AppProject"}[kind]]

    def test_remove_app_first_and_retry(self):
        for key in ("api", "web", "db", "build-db", "graph"):
            service, deployment = resource("Service", key), resource("Deployment", key)
            service["metadata"]["labels"]["app.kubernetes.io/instance"] = NAME
            deployment["metadata"]["annotations"] = {
                "argocd.argoproj.io/tracking-id": f"{NAME}:apps/Deployment:{NAME}/{key}"}
            replica = resource("ReplicaSet", key + "-abc", deployment)
            self.items.extend([service, deployment, resource("EndpointSlice", key + "-abc", service),
                               resource("Endpoints", key), replica, resource("Pod", key + "-def", replica)])
        job = resource("Job", JOB)
        job["status"] = {"conditions": [{"type": "Failed", "status": "True"}]}
        pod = resource("Pod", JOB + "-abc", job)
        pod["status"] = {"phase": "Failed"}
        self.items.extend([job, pod])
        cleanup.validate(NAME)
        cleanup.cleanup(NAME)
        cleanup.cleanup(NAME)
        self.assertEqual(self.deleted, ["application", "namespace", "appproject"])

    def test_refuse_unexpected_objects_before_any_deletion(self):
        durable = resource("Deployment", "build-db")
        durable["metadata"]["labels"]["app.kubernetes.io/instance"] = NAME
        durable["spec"] = {"template": {"spec": {"volumes": [{"hostPath": {"path": "/data"}}]}}}
        for item in (resource("PersistentVolumeClaim", "db"), resource("Deployment", "db"),
                     resource("Job", JOB), resource("Job", "other"), resource("Pod", "unrelated"),
                     resource("ConfigMap", "other"), durable):
            with self.subTest(item=item):
                self.items[:] = [item]
                with self.assertRaises(SystemExit):
                    cleanup.cleanup(NAME)
        self.assertEqual(self.deleted, [])

    def test_refuse_other_app_or_project_target(self):
        self.output.return_value = json.dumps({"items": [
            {"metadata": {"name": "other"}, "spec": {"project": NAME}}]})
        with self.assertRaises(SystemExit):
            cleanup.cleanup(NAME)
        self.output.return_value = '{"items":[]}'
        self.controls["AppProject"]["spec"]["destinations"] = [{"namespace": "*"}]
        with self.assertRaises(SystemExit):
            cleanup.cleanup(NAME)
        with self.assertRaises(SystemExit):
            cleanup.cleanup("default")
        self.assertEqual(self.deleted, [])

    def test_recheck_after_app_deletion_and_resume(self):
        self.inventory.side_effect = [[], [resource("Job", JOB)]]
        with self.assertRaises(SystemExit):
            cleanup.cleanup(NAME)
        self.assertEqual(self.deleted, ["application"])
        self.inventory.side_effect = None
        with self.assertRaises(SystemExit):
            cleanup.validate(NAME)
        cleanup.cleanup(NAME)
        self.assertEqual(self.deleted, ["application", "namespace", "appproject"])


if __name__ == "__main__":
    unittest.main()
