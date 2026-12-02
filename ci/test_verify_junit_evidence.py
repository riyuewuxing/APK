import tempfile
import unittest
from pathlib import Path
from verify_junit_evidence import GateError, inventory, verify
import xml.etree.ElementTree as ET


class EvidenceGateTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.source = root / "sources"
        self.reports = root / "reports"
        self.source.mkdir()
        self.reports.mkdir()
        self.file = self.source / "Fixture.kt"
        self.file.write_text("package demo\nclass Fixture {\n @Test fun first() {}\n @Test fun second() {}\n}\n")
        self.exclude = root / "excluded.txt"

    def tearDown(self):
        self.tmp.cleanup()

    def xml(self, text, name="TEST-fixture.xml"):
        (self.reports / name).write_text(text, encoding="utf-8")

    def suite(self, cases, n=2, extra=""):
        return '<testsuite tests="%s" %s>%s</testsuite>' % (n, extra, cases)

    def case(self, method, inner="", cls="demo.Fixture", status="run"):
        return '<testcase classname="%s" name="%s" status="%s">%s</testcase>' % (cls, method, status, inner)

    def test_complete_inventory(self):
        self.xml(self.suite(self.case("first") + self.case("second"), extra='failures="0" errors="0" skipped="0"'))
        self.assertEqual(2, verify(self.source, self.reports))

    def test_nested_suite(self):
        self.xml('<testsuites tests="2">' + self.suite(self.case("first") + self.case("second")) + '</testsuites>')
        self.assertEqual(2, verify(self.source, self.reports))

    def test_empty_and_missing(self):
        with self.assertRaises(GateError):
            verify(self.source, self.reports)
        self.xml(self.suite("", n=0))
        with self.assertRaises(GateError):
            verify(self.source, self.reports)
        self.xml(self.suite(self.case("first"), n=1))
        with self.assertRaises(GateError):
            verify(self.source, self.reports)

    def test_failure_error_skip_and_notrun(self):
        for inner in ("<failure/>", "<error/>", "<skipped/>"):
            self.xml(self.suite(self.case("first", inner) + self.case("second")))
            with self.assertRaises(GateError):
                verify(self.source, self.reports)
        self.xml(self.suite(self.case("first", status="notrun") + self.case("second")))
        with self.assertRaises(GateError):
            verify(self.source, self.reports)

    def test_wrong_identity_and_duplicate_evidence(self):
        self.xml(self.suite(self.case("first") + self.case("other")))
        with self.assertRaises(GateError):
            verify(self.source, self.reports)
        self.xml(self.suite(self.case("first") + self.case("second")))
        self.xml(self.suite(self.case("first"), n=1), "TEST-other.xml")
        with self.assertRaises(GateError):
            verify(self.source, self.reports)

    def test_count_and_suite_failures(self):
        for xml in (self.suite(self.case("first") + self.case("second"), n=3),
                    self.suite(self.case("first") + self.case("second"), extra='failures="1"'),
                    self.suite(self.case("first") + self.case("second") + "<error/>")):
            self.xml(xml)
            with self.assertRaises(GateError):
                verify(self.source, self.reports)

    def test_exact_exclusion_and_stale_exclusion(self):
        self.exclude.write_text("# historical fixture\n demo.Fixture#second\n")
        self.xml(self.suite(self.case("first"), n=1))
        self.assertEqual(1, verify(self.source, self.reports, self.exclude))
        self.exclude.write_text("demo.Fixture#nonexistent\n")
        with self.assertRaises(GateError):
            inventory(self.source, self.exclude)

    def test_unsupported_and_ignored_test_declarations(self):
        for text in ("package demo\nclass Fixture {\n @Test fun \`unsupported name\`() {}\n}",
                     "package demo\nclass Fixture {\n @Ignore @Test fun first() {}\n}"):
            self.file.write_text(text)
            with self.assertRaises(GateError):
                inventory(self.source)

    def test_unsafe_or_malformed_xml(self):
        self.xml('<!DOCTYPE testsuite [<!ENTITY a "x">]><testsuite tests="0"/>')
        with self.assertRaises(GateError):
            verify(self.source, self.reports)
        self.xml("<testsuite>")
        with self.assertRaises(ET.ParseError):
            verify(self.source, self.reports)


if __name__ == "__main__":
    unittest.main()
