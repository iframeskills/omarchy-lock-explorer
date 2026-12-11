import json
from pathlib import Path
import subprocess
import unittest

REPORT = Path(__file__).resolve().parents[1] / "extras/qml-syntax-report.py"

class QmlReportTests(unittest.TestCase):
    def check_report(self, category, severity="warning", message="fixture"):
        report = {"files": [{"filename": "Service.qml", "warnings": [
            {"id": category, "type": severity, "message": message, "line": 1}
        ]}]}
        return subprocess.run(["python3", str(REPORT), "1"], input=json.dumps(report),
                              text=True, capture_output=True).returncode

    def test_blocking_diagnostics(self):
        for category in ("syntax", "duplicated-name", "duplicate-property-binding"):
            with self.subTest(category=category):
                self.assertEqual(self.check_report(category), 1)
        self.assertEqual(self.check_report("other", "critical"), 1)

    def test_unused_import_fails(self):
        self.assertEqual(self.check_report("unused-imports", "info"), 1)

    def test_broken_module_contract_fails(self):
        for category in ("unresolved-alias", "alias-cycle"):
            with self.subTest(category=category):
                self.assertEqual(self.check_report(category), 1)
        for local, status in (("ExplorerNavigation", 1), ("DesignBase", 1), ("QtObject", 0)):
            with self.subTest(type=local):
                message = f'Member "gone" not found on type "{local}"'
                self.assertEqual(self.check_report("missing-property", message=message), status)

    def test_unavailable_import_warning_is_allowed(self):
        self.assertEqual(self.check_report("import"), 0)

    def test_invalid_report_fails(self):
        result = subprocess.run(["python3", str(REPORT)], input="invalid",
                                text=True, capture_output=True)
        self.assertEqual(result.returncode, 1)

    def run_report(self, text, *args):
        return subprocess.run(["python3", str(REPORT), *args], input=text,
                              text=True, capture_output=True)

    def test_broken_files_are_listed_with_their_place(self):
        report = [{"filename": "Lock.qml", "warnings": [
            {"id": "syntax", "type": "warning", "message": "Expected token", "line": 3, "column": 5}]},
            {"warnings": [{"severity": "Error", "message": "bad"}]}]
        result = self.run_report(json.dumps(report), "2")
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, "FAIL: QML that will not parse\n"
                         "  Lock.qml:3:5: Expected token\n  ?:0:0: bad\n")

    def test_a_clean_report_counts_the_files(self):
        report = {"files": [{"filename": "A.qml", "warnings": []}, {"filename": "B.qml"}]}
        self.assertEqual(self.run_report(json.dumps(report), "2").stdout,
                         "qml syntax: OK (2 of 2 files reported)\n")
        self.assertEqual(self.run_report("[]").stdout, "qml syntax: OK (0 of ? files reported)\n")

    def test_a_report_that_is_not_json_is_quoted(self):
        result = self.run_report("x" * 150 + "\n" + "y" * 100)
        self.assertEqual(result.returncode, 1)
        lines = result.stdout.splitlines()
        self.assertTrue(lines[0].startswith("FAIL: qmllint report is not JSON ("))
        self.assertEqual(lines[1], "  report started: " + "x" * 150 + " " + "y" * 49)
        self.assertEqual(len(lines), 2)
        self.assertNotIn("Traceback", result.stderr)
        self.assertEqual(self.run_report("").stdout.count("\n"), 1)

if __name__ == "__main__":
    unittest.main()
