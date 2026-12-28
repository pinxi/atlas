import unittest

from orders import verify


class IsolationTest(unittest.TestCase):
    def setUp(self):
        self.project = "atlas-walk-example"
        self.services = {
            name: dict(project=self.project, service=name, mounts=[],
                       networks={self.project + "_default": {"IPAddress": "10.0.0.4"}})
            for name in ("web", "api", "db", "graph")
        }
        self.volumes = {}
        for service, key, path in (("db", "architecture_data", "/var/lib/postgresql/data"),
                                   ("graph", "architecture_graph", "/var/lib/memgraph")):
            name = self.project + "_" + key
            self.services[service]["mounts"].append(dict(Type="volume", Name=name, Destination=path))
            self.volumes[name] = {"com.docker.compose.project": self.project,
                                  "com.docker.compose.volume": key}
        self.services["graph"]["mounts"].append(dict(Destination="/var/log/memgraph"))

    def check(self):
        return verify(self.project, self.services, self.volumes)

    def test_only_project_volumes(self):
        self.assertEqual(self.check(), "10.0.0.4")
        for labels in self.volumes.values():
            labels["com.docker.compose.project"] = "development"
            with self.assertRaises(RuntimeError):
                self.check()
            labels["com.docker.compose.project"] = self.project

    def test_shared_network(self):
        self.services["web"]["networks"]["development"] = {}
        with self.assertRaises(RuntimeError):
            self.check()

    def test_shadow_mount(self):
        self.services["db"]["mounts"].append(dict(Destination="/var/lib/postgresql/data/other"))
        with self.assertRaises(RuntimeError):
            self.check()
