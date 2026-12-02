#!/usr/bin/env python3
"""Stream a bounded archive of explicit diagnostic files and JUnit XML only."""
import os
import stat
import sys
import tarfile
from pathlib import Path

MAX_FILE = 64 * 1024 * 1024
MAX_TOTAL = 256 * 1024 * 1024
MAX_COUNT = 512
DIAGNOSTIC = (
    "requested-sha.txt", "actual-sha.txt", "run.txt", "checkout.log",
    "gate.log", "gate.exit",
)
STAGE = (
    "commit.txt", "java.txt", "devices.txt", "emulator-api.txt",
    "exclusions.log", "evidence_selftest.log", "evidence_selftest.exit",
    "unit_and_build.log", "unit_and_build.exit", "unit_reports.log",
    "unit_reports.exit", "instrumentation.log", "instrumentation.exit",
    "instrumentation_reports.log", "instrumentation_reports.exit",
    "debug-apk.sha256", "test-apk.sha256", "debug-apk-recheck.log",
    "test-apk-recheck.log", "result.txt",
)
REPORTS = (
    ("unit", "app/build/test-results/testDebugUnitTest"),
    ("android", "app/build/outputs/androidTest-results/connected"),
)


def safe_path(root, relative):
    current = root
    for part in relative.parts:
        if part in ("", ".", ".."):
            raise ValueError("unsafe path")
        current = current / part
        if current.is_symlink():
            raise ValueError("symlink refused")
    return current


def collect(root):
    root = root.resolve(strict=True)
    entries = []

    def add(relative, name):
        path = safe_path(root, relative)
        if not path.exists():
            return
        info = path.lstat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError("non-regular file refused")
        if info.st_size > MAX_FILE:
            raise ValueError("oversized file")
        entries.append((path, name, info.st_size))

    for name in DIAGNOSTIC:
        add(Path("diagnostic") / name, "diagnostic/" + name)
    stages = safe_path(root, Path("stages"))
    stage_dirs = sorted(stages.glob("stage-evidence.*"))
    if len(stage_dirs) > 1:
        raise ValueError("multiple stage evidence roots")
    for stage in stage_dirs:
        if not stage.is_dir() or stage.is_symlink():
            raise ValueError("invalid stage root")
        for name in STAGE:
            add(stage.relative_to(root) / name, "stage/" + name)
    for kind, relative in REPORTS:
        report_root = safe_path(root, Path("source") / relative)
        if report_root.exists() and not report_root.is_dir():
            raise ValueError("invalid report root")
        if report_root.is_dir():
            for path in sorted(report_root.rglob("TEST-*.xml")):
                add(path.relative_to(root), "reports/" + kind + "/" + path.relative_to(report_root).as_posix())

    if not entries or len(entries) > MAX_COUNT or sum(x[2] for x in entries) > MAX_TOTAL:
        raise ValueError("evidence bounds")
    if len({x[1] for x in entries}) != len(entries):
        raise ValueError("duplicate archive entry")
    return entries


def stream(root, output):
    entries = collect(root)
    with tarfile.open(fileobj=output, mode="w|gz") as archive:
        for path, name, size in entries:
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, "rb") as file:
                info = os.fstat(file.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size != size:
                    raise ValueError("evidence changed")
                member = tarfile.TarInfo(name)
                member.size = size
                member.mode = 0o600
                archive.addfile(member, file)


if __name__ == "__main__":
    try:
        if len(sys.argv) != 2:
            raise ValueError("usage")
        stream(Path(sys.argv[1]), sys.stdout.buffer)
    except (OSError, ValueError, tarfile.TarError):
        print("GATE_EVIDENCE_COLLECTION_FAILED", file=sys.stderr)
        sys.exit(1)
