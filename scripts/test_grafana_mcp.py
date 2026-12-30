import unittest
from unittest.mock import patch

import grafana_mcp as mcp


class Viewer(unittest.TestCase):
    def test_access(self):
        self.assertFalse({"atlas_challenger", "catalog", "atlas_modeler"} & set(mcp.ROLES))
        self.assertEqual(mcp.handle({"method": "tools/list"})["tools"], [mcp.TOOL])
        for params in ({"name": "write"}, {"name": "atlas_signals", "arguments": {"view": "x"}}):
            with self.assertRaises(ValueError):
                mcp.handle(dict(method="tools/call", params=params))
        for minutes in (0, 61, True, "5"):
            with self.assertRaises(ValueError):
                mcp.summary("graph", minutes)

    def test_unknown(self):
        with patch.object(mcp, "get", side_effect=OSError("PRIVATE")):
            data = mcp.summary("agents")
            self.assertIn("unavailable", data)
            self.assertNotIn("PRIVATE", str(data))

    def test_redaction(self):
        def read(path, **params):
            self.assertLessEqual(params["end"] - params["start"], 3600)
            if path.startswith("loki"):
                return [{"stream": {"atlas_commit": "PRIVATE", "trace_id": "a"*32}, "values": ["PRIVATE"]}]
            return [{"metric": {"session": "PRIVATE"}, "values": [[1, "1"]]}]
        with patch.object(mcp, "get", read):
            for view in mcp.VIEWS:
                data = mcp.summary(view, 60)
                self.assertIn("/d/atlas-" + view, data["source"])
                self.assertNotIn("PRIVATE", str(data))
                self.assertIn("a"*32, str(data))
