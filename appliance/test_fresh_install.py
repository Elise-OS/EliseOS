"""A first installation on a plain Ubuntu: no /etc/elise/elise.env yet, and the documented
command is `curl ... | sudo bash`, so bash reads the installer from a pipe."""

import re
import subprocess
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
INSTALLER = HERE.parent / "install" / "install-elise.sh"
ZIGBEE_SETUP = HERE / "elise-zigbee-setup.sh"


class HandoffTests(unittest.TestCase):
    """The downloaded installer hands over to the one shipped in the verified archive."""

    def run_handoff(self, piped):
        source = INSTALLER.read_text(encoding="utf-8")
        block = re.search(
            r'^  new_installer="\$work_dir/runtime/install/install-elise\.sh"\n.*?^  fi\n',
            source,
            re.S | re.M,
        ).group(0)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            shipped = root / "work" / "runtime" / "install" / "install-elise.sh"
            shipped.parent.mkdir(parents=True)
            shipped.write_text('#!/usr/bin/env bash\necho "shipped installer $ELISE_VERSION"\n')
            script = f'set -euo pipefail\nwork_dir="{root / "work"}"\nVERSION=v9.9.9\n{block}'
            if piped:
                command, stdin = ["bash"], script
            else:
                saved = root / "install-elise.sh"
                saved.write_text(script)
                command, stdin = ["bash", str(saved)], None
            return subprocess.run(
                command,
                input=stdin,
                env={"PATH": "/usr/bin:/bin", "TMPDIR": folder},
                capture_output=True,
                text=True,
                timeout=30,
            )

    def test_piped_and_downloaded_installs_reach_the_shipped_installer(self):
        for piped in (True, False):
            with self.subTest(piped=piped):
                result = self.run_handoff(piped)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("shipped installer v9.9.9", result.stdout)


class InstalledVersionTests(unittest.TestCase):
    """The downgrade check reads elise.env, which a first installation does not have yet."""

    def read_installed_version(self, env_text):
        source = INSTALLER.read_text(encoding="utf-8")
        block = re.search(
            r'^installed_version=.*?(?=^if \[\[ "\$VERSION" != dev)', source, re.S | re.M
        ).group(0)
        with tempfile.TemporaryDirectory() as folder:
            if env_text is not None:
                (Path(folder) / "elise.env").write_text(env_text)
            script = f'set -euo pipefail\nELISE_CONFIG="{folder}"\n{block}echo "[$installed_version]"\n'
            return subprocess.run(
                ["bash", "-c", script], capture_output=True, text=True, timeout=30
            )

    def test_first_installation_goes_on_without_settings_file(self):
        result = self.read_installed_version(None)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "[]")

    def test_update_still_reads_the_installed_version(self):
        result = self.read_installed_version("ELISE_VERSION=v1.2.3\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "[v1.2.3]")


class NoSerialDeviceTests(unittest.TestCase):
    """A new box without any USB serial device has no /dev/serial folder at all."""

    def test_zigbee_detection_still_runs(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "releases" / "v1").mkdir(parents=True)
            (root / "current").symlink_to(root / "releases" / "v1")
            (root / "elise.env").write_text("ELISE_VERSION=v1\n")
            (root / "adapters.json").write_text("{}")
            agent = root / "agent"
            agent.write_text(f'#!/bin/sh\necho "$1" > "{root}/agent-ran"\n')
            agent.chmod(0o755)
            result = subprocess.run(
                ["bash", str(ZIGBEE_SETUP)],
                env={
                    "PATH": "/usr/bin:/bin",
                    "ELISE_ROOT_DIR": folder,
                    "ELISE_CONFIG_FILE": str(root / "elise.env"),
                    "ELISE_SERIAL_BY_ID_DIR": str(root / "no-such-folder"),
                    "ELISE_ZIGBEE_AGENT": str(agent),
                    "ELISE_ZIGBEE_MODELS_FILE": str(root / "adapters.json"),
                },
                capture_output=True,
                text=True,
                timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((root / "agent-ran").read_text().strip(), "auto")


class UpdateVersionTests(unittest.TestCase):
    """`elise update` exports a placeholder version that would override elise.env in Compose."""

    def test_compose_never_sees_the_version_passed_to_the_installer(self):
        source = INSTALLER.read_text(encoding="utf-8")
        unset = source.index("\nunset ELISE_VERSION\n")
        self.assertLess(source.index('ELISE_VERSION="$VERSION" exec "$handoff"'), unset)
        first_compose = re.search(r"compose=\(docker compose|\$\{old_compose\[@\]\}", source)
        self.assertLess(unset, first_compose.start())


class DamagedDownloadTests(unittest.TestCase):
    """A power cut during the first download must not block every later attempt."""

    def run_pull(self, ingests, first_boot):
        source = INSTALLER.read_text(encoding="utf-8")
        helper = re.search(r"^discard_damaged_downloads\(\) \{\n.*?^\}\n", source, re.S | re.M)
        loop = re.search(r"^pull_attempt=1\n.*?^done\n", source, re.S | re.M)
        with tempfile.TemporaryDirectory() as folder:
            store = Path(folder) / "io.containerd.content.v1.content" / "ingest"
            for name, (ref, size, total) in ingests.items():
                (store / name).mkdir(parents=True)
                (store / name / "ref").write_text(ref)
                (store / name / "total").write_text(str(total))
                (store / name / "data").write_bytes(b"x" * size)
            # The fake registry fails as long as the damaged download is there.
            script = (
                "set -euo pipefail\n"
                'fail() { echo "FAIL $*"; exit 1; }\nsleep() { :; }\n'
                f'registry() {{ [[ ! -d "{store}/damaged" && ! -d "{store}/offline" ]]; }}\n'
                "compose=(registry)\npull_or_build=(pull)\nVERSION=v1.0.0\n"
                f"{helper.group(0)}{loop.group(0)}echo PULLED\n"
            )
            result = subprocess.run(
                ["bash", "-c", script],
                env={
                    "PATH": "/usr/bin:/bin",
                    "ELISE_CONTAINERD_ROOT": folder,
                    "ELISE_FIRST_BOOT": "true" if first_boot else "false",
                },
                capture_output=True,
                text=True,
                timeout=30,
            )
            left = sorted(path.name for path in store.glob("*"))
            return result, left

    def test_damaged_download_is_dropped_and_partial_ones_are_kept(self):
        result, left = self.run_pull(
            {
                "damaged": ("moby/1/layer-sha256:aa", 8, 8),
                "partial": ("moby/1/layer-sha256:bb", 3, 8),
                "another-tool": ("k8s.io/1/layer-sha256:cc", 8, 8),
            },
            first_boot=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("PULLED", result.stdout)
        self.assertEqual(left, ["another-tool", "partial"])

    def test_first_boot_does_not_ask_to_run_a_command_again(self):
        # "offline" is partial, so it stays and every attempt fails.
        offline = {"offline": ("moby/1/layer-sha256:dd", 3, 8)}
        first_boot, _ = self.run_pull(offline, first_boot=True)
        by_hand, _ = self.run_pull(offline, first_boot=False)
        self.assertEqual((first_boot.returncode, by_hand.returncode), (1, 1))
        self.assertNotIn("relancez", first_boot.stdout)
        self.assertIn("téléchargement a été interrompu", first_boot.stdout)
        self.assertIn("relancez la même commande", by_hand.stdout)


class ReadyScreenTests(unittest.TestCase):
    """The TV of an Élise box must not end on a text login once the installation is done."""

    def run_end(self, first_boot, fresh):
        source = INSTALLER.read_text(encoding="utf-8")
        block = source[source.index('progress "Élise est prête"') :]
        script = (
            "set -euo pipefail\nprogress() { :; }\nsleep() { :; }\n"
            'systemctl() { echo "systemctl $*"; }\nlocal_suffix=\ninstallation_tv_started=true\n'
            f"ELISE_FRESH_INSTALL={fresh}\n{block}"
        )
        result = subprocess.run(
            ["bash", "-c", script],
            env={"PATH": "/usr/bin:/bin", "ELISE_FIRST_BOOT": first_boot},
            capture_output=True,
            text=True,
            timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)
        return [line for line in result.stdout.splitlines() if line.startswith("systemctl")]

    def test_elise_box_keeps_the_ready_screen(self):
        calls = self.run_end(first_boot="true", fresh="true")
        self.assertIn("systemctl enable elise-install-screen.service", calls)
        self.assertIn("systemctl disable --now elise-preparation.service", calls)
        self.assertFalse([c for c in calls if "disable" in c and "elise-install-screen" in c])

    def test_generic_ubuntu_gets_its_console_back_and_updates_change_nothing(self):
        calls = self.run_end(first_boot="false", fresh="true")
        self.assertEqual(
            calls,
            ["systemctl disable --now elise-install-screen.service elise-preparation.service"],
        )
        self.assertEqual(self.run_end(first_boot="false", fresh="false"), [])


if __name__ == "__main__":
    unittest.main()
