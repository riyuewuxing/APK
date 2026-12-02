#!/usr/bin/env python3
"""Fail-closed JUnit evidence gate for a single fresh build/test environment.

Supports this repository's simple, one-top-level-class JUnit4 Kotlin tests.
Unrecognized test declaration syntax requires an explicit review, not a silent skip.
No source text or individual test names are printed by default.
"""
import argparse
from pathlib import Path
import re
import sys
import xml.etree.ElementTree as ET


class GateError(RuntimeError):
    pass


def require(condition, reason):
    if not condition:
        raise GateError(reason)


def inventory(source_root, exclusion_file=None):
    root = Path(source_root)
    require(root.is_dir(), "source_root_missing")
    expected = set()
    for file in sorted(root.rglob("*.kt")):
        source = file.read_text(encoding="utf-8")
        count = len(re.findall(r"@Test\b", source))
        if not count:
            continue
        packages = re.findall(r"^package\s+([\w.]+)\s*$", source, re.M)
        classes = re.findall(r"^class\s+([A-Za-z_]\w*)\b", source, re.M)
        methods = re.findall(r"@Test(?:\s*\([^)]*\))?\s+fun\s+([A-Za-z_]\w*)\s*\(", source)
        require(len(packages) == len(classes) == 1, "unsupported_test_class_structure")
        require(not re.search(r"@Ignore\b", source), "ignored_test_declaration")
        require(count == len(methods) == len(set(methods)), "unsupported_or_duplicate_test_declaration")
        for method in methods:
            identity = packages[0] + "." + classes[0] + "#" + method
            require(identity not in expected, "duplicate_source_test")
            expected.add(identity)
    require(bool(expected), "empty_source_inventory")
    if exclusion_file is not None:
        excluded = [line.strip() for line in Path(exclusion_file).read_text(encoding="utf-8").splitlines()
                    if line.strip() and not line.lstrip().startswith("#")]
        require(len(excluded) == len(set(excluded)), "duplicate_exclusion")
        require(set(excluded) <= expected, "stale_exclusion")
        expected.difference_update(excluded)
    require(bool(expected), "all_source_tests_excluded")
    return expected


def cases_and_validate(node):
    require(node.tag in ("testsuite", "testsuites"), "unrecognized_report_root")
    children = list(node)
    cases = [item for item in children if item.tag == "testcase"]
    for child in children:
        if child.tag in ("testsuite", "testsuites"):
            cases.extend(cases_and_validate(child))
    totals = {"tests": len(cases)}
    for tag, count_name in (("failure", "failures"), ("error", "errors"), ("skipped", "skipped")):
        totals[count_name] = sum(case.find(tag) is not None for case in cases)
    for key, total in totals.items():
        raw = node.get(key)
        if raw is not None:
            require(raw.isdecimal() and int(raw) == total, "report_count_mismatch")
    require(not any(totals[k] for k in ("failures", "errors", "skipped")), "reported_failure_error_or_skip")
    require(node.find("error") is None and node.find("failure") is None, "suite_level_failure")
    return cases


def verify(source_root, report_root, exclusion_file=None):
    expected = inventory(source_root, exclusion_file)
    reports = Path(report_root)
    require(reports.is_dir(), "report_root_missing")
    files = sorted(reports.rglob("TEST-*.xml"))
    require(bool(files), "no_reports")
    actual = set()
    for file in files:
        data = file.read_bytes()
        require(len(data) <= 64 * 1024 * 1024, "oversized_report")
        require(b"<!DOCTYPE" not in data.upper() and b"<!ENTITY" not in data.upper(), "unsafe_xml")
        root = ET.fromstring(data)
        for case in cases_and_validate(root):
            require(case.get("status", "run").lower() in ("run", "passed", "success"), "test_not_run")
            classname, name = case.get("classname"), case.get("name")
            require(bool(classname) and bool(name), "missing_test_identity")
            identity = classname + "#" + name
            require(identity not in actual, "duplicate_test_evidence")
            actual.add(identity)
    require(bool(actual), "zero_tests")
    missing = expected - actual
    unexpected = actual - expected
    if missing or unexpected:
        raise GateError("inventory_mismatch missing=%d unexpected=%d" % (len(missing), len(unexpected)))
    return len(actual)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--source-root", required=True)
    p.add_argument("--report-root", required=True)
    p.add_argument("--exclude-file")
    args = p.parse_args()
    try:
        count = verify(args.source_root, args.report_root, args.exclude_file)
    except GateError as error:
        print("JUNIT_EVIDENCE_FAIL " + str(error), file=sys.stderr)
        return 1
    except (OSError, UnicodeError, ET.ParseError, ValueError):
        # Raw exceptions can embed private paths, source, or test output.
        print("JUNIT_EVIDENCE_FAIL unreadable_or_invalid_input", file=sys.stderr)
        return 1
    print("JUNIT_EVIDENCE_PASS cases=%d" % count)
    return 0


if __name__ == "__main__":
    sys.exit(main())
