import io
import os
import pathlib
import subprocess
import tarfile
import tempfile
import unittest
import yaml

HELPERS = pathlib.Path(__file__).resolve().parent
WORKFLOW = HELPERS.parent / "workflows/neuroboost-private-cloud-gate.yml"


class TransportTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = pathlib.Path(self.tmp.name)
        self.env = os.environ.copy()
        self.env["RUNNER_TEMP"] = str(self.root)
        self.env["GITHUB_OUTPUT"] = str(self.root / "output")
        self.env["GITHUB_RUN_ID"] = "1"
        self.env["GITHUB_RUN_ATTEMPT"] = "1"
        self.env["GITHUB_SHA"] = "b" * 40
        self.env["APPROVED_WORKFLOW_SHA"] = "b" * 40
        self.env["SOURCE_SHA"] = "a" * 40
        self.env["RUNNER_DEBUG"] = "0"
        self.env["ANDROID_HOME"] = str(self.root / "sdk")
        self.env["JAVA_HOME"] = str(self.root / "java")
        (self.root / "sdk/platforms/android-36").mkdir(parents=True)
        self.key = self.root / "key.txt"
        subprocess.run(["age-keygen", "-o", str(self.key)], check=True, capture_output=True)
        self.env["EVIDENCE_RECIPIENT"] = subprocess.check_output(
            ["age-keygen", "-y", str(self.key)], text=True).strip()

    def tearDown(self):
        self.tmp.cleanup()

    def run_shell(self, name, **extra):
        return subprocess.run(["bash", str(HELPERS / name)],
                              env=self.env | extra, capture_output=True)

    def prepared(self):
        result = self.run_shell("prepare.sh")
        self.assertEqual(0, result.returncode, result.stdout)
        outputs = dict(line.split("=", 1) for line in
                       (self.root / "output").read_text().splitlines())
        root = pathlib.Path(outputs["root"])
        self.env["BUILD_ROOT"] = str(root)
        return root

    def write(self, root, name, content):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
        return path

    def test_prepare_and_no_token_refusal(self):
        self.assertNotEqual(0, self.run_shell("prepare.sh", RUNNER_DEBUG="1").returncode)
        self.assertNotEqual(0, self.run_shell("prepare.sh", SOURCE_SHA="bad").returncode)
        self.assertNotEqual(0, self.run_shell("prepare.sh", APPROVED_WORKFLOW_SHA="c" * 40).returncode)
        self.assertNotEqual(0, self.run_shell("prepare.sh", EVIDENCE_RECIPIENT="bad").returncode)
        root = self.prepared()
        self.assertEqual("a" * 40, (root / "diagnostic/requested-sha.txt").read_text().strip())
        self.assertNotEqual(0, self.run_shell("fetch_source.sh", SOURCE_READ_TOKEN="").returncode)
        self.assertFalse((root / "source").exists())

    def test_ciphertext_only_roundtrip_and_wrong_key(self):
        root = self.prepared()
        self.write(root, "diagnostic/gate.log", "SYNTHETIC_PRIVATE_DIAGNOSTIC")
        self.write(root, "stages/stage-evidence.fixture/unit_reports.log", "JUNIT_EVIDENCE_PASS cases=2\n")
        self.write(root, "stages/stage-evidence.fixture/gradle-home/cache", "EXCLUDE_CACHE")
        self.write(root, "source/app/build/test-results/testDebugUnitTest/TEST-fixture.xml", "<testsuite/>")
        self.write(root, "source/app/build/outputs/androidTest-results/connected/API35/TEST-fixture.xml", "<testsuite/>")
        self.write(root, "source/app/src/main/DoNotArchive.kt", "EXCLUDE_SOURCE")
        self.write(root, "source/app/build/outputs/apk/debug/app.apk", "EXCLUDE_APK")
        result = self.run_shell("seal.sh")
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        cipher = root / "encrypted/evidence.tar.gz.age"
        self.assertNotIn(b"SYNTHETIC_PRIVATE_DIAGNOSTIC", cipher.read_bytes())
        decrypted = subprocess.check_output(["age", "-d", "-i", str(self.key), str(cipher)])
        with tarfile.open(fileobj=io.BytesIO(decrypted), mode="r:gz") as archive:
            self.assertEqual({
                "diagnostic/requested-sha.txt", "diagnostic/run.txt", "diagnostic/gate.log",
                "stage/unit_reports.log", "reports/unit/TEST-fixture.xml",
                "reports/android/API35/TEST-fixture.xml",
            }, set(archive.getnames()))
            self.assertEqual(b"SYNTHETIC_PRIVATE_DIAGNOSTIC",
                             archive.extractfile("diagnostic/gate.log").read())
        other = self.root / "other.txt"
        subprocess.run(["age-keygen", "-o", str(other)], check=True, capture_output=True)
        self.assertNotEqual(0, subprocess.run(
            ["age", "-d", "-i", str(other), str(cipher)], capture_output=True).returncode)

    def test_symlink_and_hardlink_refusal(self):
        root = self.prepared()
        forbidden = self.write(root, "source/private.txt", "SYNTHETIC_EXCLUDED")
        path = root / "diagnostic/gate.log"
        path.symlink_to(forbidden)
        self.assertNotEqual(0, self.run_shell("seal.sh").returncode)
        path.unlink()
        os.link(forbidden, path)
        self.assertNotEqual(0, self.run_shell("seal.sh").returncode)
        self.assertFalse((root / "encrypted/evidence.tar.gz.age").exists())
        self.assertFalse((root / "encrypted/evidence.tar.gz.age.tmp").exists())

    def test_evidence_bounds_and_multiple_stages(self):
        root = self.prepared()
        path = root / "diagnostic/gate.log"
        with path.open("wb") as handle:
            handle.truncate(64 * 1024 * 1024 + 1)
        self.assertNotEqual(0, self.run_shell("seal.sh").returncode)
        path.unlink()
        (root / "stages/stage-evidence.one").mkdir()
        (root / "stages/stage-evidence.two").mkdir()
        self.assertNotEqual(0, self.run_shell("seal.sh").returncode)

    def test_wrapper_isolates_environment_and_suppresses_raw_output(self):
        root = self.prepared()
        source = root / "source"
        source.mkdir()
        fake = """#!/usr/bin/env bash
set -euo pipefail
[[ -z "${SOURCE_READ_TOKEN:-}" && -z "${GITHUB_TOKEN:-}" && -z "${GITHUB_OUTPUT:-}" &&
   -z "${ACTIONS_RUNTIME_TOKEN:-}" && -z "${EVIDENCE_RECIPIENT:-}" ]]
[[ "$NEUROBOOST_PRIVATE_BUILD_APPROVED" == 1 && "$GITHUB_ACTIONS" == true ]]
echo SYNTHETIC_PRIVATE_OUTPUT
mkdir "$2/stage-evidence.fixture"
printf 'FULL_APP_BUILD_AND_TEST_PASS\\n' > "$2/stage-evidence.fixture/result.txt"
printf 'JUNIT_EVIDENCE_PASS cases=2\\n' > "$2/stage-evidence.fixture/unit_reports.log"
printf 'JUNIT_EVIDENCE_PASS cases=3\\n' > "$2/stage-evidence.fixture/instrumentation_reports.log"
"""
        self.write(source, "ci/run_authorized_cloud_gate.sh", fake)
        for args in (["init", "-q"], ["add", "."],
                     ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture"]):
            subprocess.run(["git", "-C", str(source), *args], check=True, capture_output=True)
        sha = subprocess.check_output(["git", "-C", str(source), "rev-parse", "HEAD"], text=True).strip()
        self.write(root, "diagnostic/requested-sha.txt", sha + "\n")
        self.write(root, "diagnostic/actual-sha.txt", sha + "\n")
        result = self.run_shell("run_gate.sh", SOURCE_READ_TOKEN="fake-token",
                                GITHUB_TOKEN="fake-token", ACTIONS_RUNTIME_TOKEN="fake-token")
        self.assertEqual(0, result.returncode, result.stdout + result.stderr)
        self.assertNotIn(b"SYNTHETIC_PRIVATE_OUTPUT", result.stdout + result.stderr)
        self.assertIn("SYNTHETIC_PRIVATE_OUTPUT", (root / "diagnostic/gate.log").read_text())
        self.assertEqual("0", (root / "diagnostic/gate.exit").read_text().strip())
        self.assertEqual(0, self.run_shell("seal.sh").returncode)
        outcomes = {"EXECUTION_OUTCOME": "success", "SEAL_OUTCOME": "success", "UPLOAD_OUTCOME": "success"}
        result = self.run_shell("status.sh", **outcomes)
        self.assertEqual(0, result.returncode)
        self.assertIn(b"NEUROBOOST_FULL_APP_GATE_PASS", result.stdout)
        self.assertIn(b"cases=2", result.stdout)
        self.assertIn(b"cases=3", result.stdout)
        self.assertNotEqual(0, self.run_shell("status.sh", **(outcomes | {"UPLOAD_OUTCOME": "failure"})).returncode)
        self.write(root, "stages/stage-evidence.fixture/unit_reports.log", "JUNIT_EVIDENCE_PASS cases=2\nRAW_PRIVATE_OUTPUT\n")
        bad = self.run_shell("status.sh", **outcomes)
        self.assertNotEqual(0, bad.returncode)
        self.assertNotIn(b"RAW_PRIVATE_OUTPUT", bad.stdout + bad.stderr)

    def test_workflow_manual_only_and_scoped_token(self):
        wf = yaml.load(WORKFLOW.read_text(), Loader=yaml.BaseLoader)
        self.assertEqual({"workflow_dispatch"}, set(wf["on"]))
        self.assertEqual({"contents": "read"}, wf["permissions"])
        jobs = wf["jobs"]
        self.assertEqual("authorize", jobs["build"]["needs"])
        guard = jobs["authorize"]["steps"][0]["run"]
        self.assertIn("refs/heads/neuroboost/secure-cloud-gate", guard)
        self.assertNotIn("refs/heads/main", guard)
        self.assertIn('"$PROTECTED" == true', guard)
        prepare = next(step for step in jobs["build"]["steps"] if step.get("id") == "prepare")
        self.assertEqual("${{ vars.NEUROBOOST_PUBLIC_GATE_SHA }}", prepare["env"]["APPROVED_WORKFLOW_SHA"])
        self.assertEqual("neuroboost-private-build", jobs["build"]["environment"])
        steps = jobs["build"]["steps"]
        token_steps = [s for s in steps if "SOURCE_READ_TOKEN" in s.get("env", {})]
        self.assertEqual(["fetch"], [s["id"] for s in token_steps])
        self.assertEqual("false", steps[0]["with"]["persist-credentials"])
        uploads = [s for s in steps if s.get("uses", "").startswith("actions/upload-artifact@")]
        self.assertEqual(1, len(uploads))
        self.assertEqual("${{ steps.prepare.outputs.encrypted }}", uploads[0]["with"]["path"])
        self.assertFalse(any("cache" in s.get("uses", "") for s in steps))


if __name__ == "__main__":
    unittest.main(verbosity=2)
