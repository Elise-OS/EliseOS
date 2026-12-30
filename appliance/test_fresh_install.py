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


if __name__ == "__main__":
    unittest.main()
