import json
import pathlib
import unittest


ROOT = pathlib.Path(__file__).parents[1]


class ProjectTest(unittest.TestCase):
    def test_apps_script_manifest(self):
        manifest = json.loads((ROOT / "apps-script" / "appsscript.json").read_text(encoding="utf-8"))
        self.assertEqual(manifest["runtimeVersion"], "V8")

    def test_code_contains_required_pipeline(self):
        code = (ROOT / "apps-script" / "Code.gs").read_text(encoding="utf-8")
        for name in ("setup", "runAgent", "collectNews_", "analyze_", "sendReport_"):
            self.assertIn("function " + name, code)
        self.assertIn("deepseek/deepseek-v4-flash", code)
        self.assertIn("RunLog", code)
        self.assertIn("parseModelJson_", code)


if __name__ == "__main__":
    unittest.main()
