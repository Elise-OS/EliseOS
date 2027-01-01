"""Unit checks for the Zigbee agent without hardware, Docker or root."""

import importlib.util
import json
import os
import pathlib
import re
import subprocess
import tempfile
import termios
import threading
import time
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("elise_zigbee_agent", HERE / "elise-zigbee-agent.py")
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)

MODELS = agent.load_models()


def usb(vid, pid, product, manufacturer=None, serial="0001"):
    return {"vid": vid, "pid": pid, "product": product, "manufacturer": manufacturer, "serial": serial}


def identify(descriptor=None, by_id=None, hostname=None, driver=None):
    return agent.identify(MODELS, descriptor, by_id, hostname, driver)


class ModelDatabaseTests(unittest.TestCase):
    def test_database_is_consistent(self):
        ids = [model["id"] for model in MODELS["models"]]
        self.assertEqual(len(ids), len(set(ids)))
        for model in MODELS["models"]:
            technology = MODELS["technologies"][model["technology"]]
            self.assertIn(model["technology"], agent.ADAPTERS)
            self.assertIn(model["baudrate"], agent.BAUDRATES, model["id"])
            self.assertIsInstance(model["rtscts"], bool)
            self.assertIn(model["kind"], ("usb", "network", "gpio"))
            self.assertIn(model["status"], ("recommended", "supported", "experimental", "discouraged"))
            self.assertTrue(model["match"], model["id"])
            patterns = list(model["match"].get("byId", [])) + list(model["match"].get("hostname", []))
            for rule in model["match"].get("usb", []):
                self.assertRegex(rule["vid"], r"^[0-9a-f]{4}$")
                self.assertRegex(rule["pid"], r"^[0-9a-f]{4}$")
                patterns += [rule["product"]] if "product" in rule else []
                for other in rule.get("ambiguousWith", []):
                    self.assertIn(other, ids)
            for pattern in patterns:
                re.compile(pattern)
            self.assertTrue(technology["baudrates"])
        for chip in MODELS["genericChips"]:
            for candidate in chip["candidates"]:
                self.assertIn(candidate["technology"], agent.ADAPTERS)
                self.assertIn(candidate["baudrate"], agent.BAUDRATES)

    def test_every_listed_technology_is_installable_and_probe_aware(self):
        for name, technology in MODELS["technologies"].items():
            self.assertIn(name, agent.ADAPTERS)
            self.assertTrue(all(rate in agent.BAUDRATES for rate in technology["baudrates"]))
            if technology["probe"]:
                self.assertIn(name, agent.PROBES)

    def test_no_python_only_regex_syntax(self):
        text = (HERE / "elise-zigbee-adapters.json").read_text(encoding="utf-8")
        # The same patterns are compiled by JavaScript in the contracts tests.
        self.assertNotIn("(?P<", text)
        self.assertNotIn("(?i", text)


class IdentificationTests(unittest.TestCase):
    def test_sonoff_dongle_p_and_e_share_a_descriptor_so_the_choice_is_ambiguous(self):
        result = identify(
            usb("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus", "ITead"),
            "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_abc-if00-port0",
        )
        self.assertEqual(result["confidence"], "ambiguous")
        self.assertEqual([o["technology"] for o in result["options"]], ["zstack", "ember"])
        self.assertIsNone(result["modelId"])

    def test_sonoff_dongle_e_v2_is_recognised(self):
        result = identify(
            usb("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus V2", "ITead"),
            "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0",
        )
        self.assertEqual((result["modelId"], result["confidence"]), ("sonoff-zbdongle-e", "high"))
        self.assertEqual(result["options"][0]["technology"], "ember")

    def test_sonoff_dongle_p_is_recognised_from_its_by_id_name(self):
        result = identify(None, "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_P_abc-if00-port0")
        self.assertEqual((result["modelId"], result["confidence"]), ("sonoff-zbdongle-p", "high"))

    def test_known_models_by_usb_id(self):
        cases = [
            (usb("10c4", "ea60", "SkyConnect v1.0", "Nabu Casa"), "nabu-casa-skyconnect", "ember"),
            (usb("10c4", "ea60", "Home Assistant Connect ZBT-1", "Nabu Casa"), "nabu-casa-connect-zbt-1", "ember"),
            (usb("1cf1", "0030", "ConBee II", "dresden elektronik"), "dresden-conbee-ii", "deconz"),
            (usb("0403", "6015", "ConBee III", "dresden elektronik"), "dresden-conbee-iii", "deconz"),
            (usb("0451", "16a8", "CC2531 USB CDC", "Texas Instruments"), "ti-cc2531", "zstack"),
            (usb("067b", "2303", "USB-Serial Controller", "Prolific"), "zigate-usb-ttl", "zigate"),
            (usb("10c4", "ea60", "SLZB-07", "SMLIGHT"), "smlight-slzb-07", "ember"),
            (usb("10c4", "ea60", "zig-a-zig-ah! (zzh)", "Electrolama"), "electrolama-zzh", "zstack"),
        ]
        for descriptor, model_id, technology in cases:
            with self.subTest(model=model_id):
                result = identify(descriptor)
                self.assertEqual(result["modelId"], model_id)
                self.assertEqual(result["options"][0]["technology"], technology)
                self.assertNotEqual(result["confidence"], "unknown")

    def test_conbee_generations_are_not_mixed_up(self):
        self.assertEqual(identify(None, "usb-dresden_elektronik_GmbH_ConBee_II_DE1-if00")["modelId"], "dresden-conbee-ii")
        self.assertEqual(identify(None, "usb-dresden_elektronik_GmbH_ConBee_III_DE1-if00-port0")["modelId"], "dresden-conbee-iii")
        self.assertEqual(identify(usb("0403", "6015", "ConBee", "dresden"))["modelId"], "dresden-conbee")
        self.assertEqual(identify(usb("0403", "6015", "ConBee", "dresden"))["options"][0]["baudrate"], 38400)

    def test_generic_chips_are_ambiguous_with_ordered_proposals(self):
        for descriptor, first in (
            (usb("1a86", "7523", "USB Serial"), "zstack"),
            (usb("1a86", "55d4", "USB Single Serial"), "ember"),
            (usb("10c4", "ea60", "CP2102N USB to UART Bridge Controller"), "zstack"),
        ):
            result = identify(descriptor)
            self.assertEqual(result["confidence"], "ambiguous")
            self.assertEqual(result["source"], "generic")
            self.assertEqual(result["options"][0]["technology"], first)
            self.assertGreaterEqual(len(result["options"]), 2)

    def test_cdc_acm_without_known_id_is_treated_as_generic(self):
        result = identify(usb("dead", "beef", "Some coordinator"), None, None, "cdc_acm")
        self.assertEqual(result["confidence"], "ambiguous")
        self.assertIn("zboss", [o["technology"] for o in result["options"]])

    def test_unknown_key_keeps_its_descriptor_for_a_manual_choice(self):
        result = identify(usb("dead", "beef", "Mystery", "Acme"))
        self.assertEqual((result["confidence"], result["options"]), ("unknown", []))
        self.assertEqual(result["vendor"], "Acme")

    def test_network_keys_are_recognised_by_their_name(self):
        for name, model_id, technology in (
            ("slzb-06", "smlight-slzb-06", "zstack"),
            ("slzb-06m", "smlight-slzb-06m", "ember"),
            ("slzb-06p7", "smlight-slzb-06p7", "zstack"),
            ("tubeszb-efr32-poe", "tubeszb-efr32", "ember"),
            ("tubeszb-cc2652-poe", "tubeszb-cc2652p", "zstack"),
            ("uzg-01", "zigstar-uzg-01", "zstack"),
        ):
            with self.subTest(name=name):
                result = identify(None, None, name)
                self.assertEqual(result["modelId"], model_id)
                self.assertEqual(result["options"][0]["technology"], technology)

    def test_a_positive_probe_settles_an_ambiguous_key(self):
        before = identify(usb("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus", "ITead"))
        after = agent.apply_probe(MODELS, before, {"technology": "ember", "baudrate": 115200})
        self.assertEqual((after["confidence"], after["source"]), ("high", "probe"))
        self.assertEqual(after["modelId"], "sonoff-zbdongle-e")
        self.assertEqual(len(after["options"]), 1)
        generic = identify(usb("1a86", "7523", "USB Serial"))
        settled = agent.apply_probe(MODELS, generic, {"technology": "zstack", "baudrate": 115200})
        self.assertEqual((settled["confidence"], settled["options"][0]["technology"]), ("high", "zstack"))
        self.assertIsNone(settled["modelId"])


class FakeTree:
    """A fake /dev, /sys and /proc with one Sonoff-like key on ttyUSB0."""

    def __init__(self, root: Path):
        self.dev, self.sys, self.proc = root / "dev", root / "sys", root / "proc"
        for folder in (self.dev / "serial" / "by-id", self.dev / "serial" / "by-path", self.proc):
            folder.mkdir(parents=True)
        self.patches = [
            patch.object(agent, "DEV_ROOT", self.dev),
            patch.object(agent, "SYS_ROOT", self.sys),
            patch.object(agent, "PROC_ROOT", self.proc),
        ]

    def __enter__(self):
        for item in self.patches:
            item.start()
        return self

    def __exit__(self, *_):
        for item in self.patches:
            item.stop()

    def plug(self, tty, by_id=None, descriptor=None, driver="cp210x"):
        (self.dev / tty).touch()
        if by_id:
            (self.dev / "serial" / "by-id" / by_id).symlink_to(self.dev / tty)
        interface = self.sys / "devices" / "usb1" / f"1-1-{tty}" / "1-1:1.0"
        interface.mkdir(parents=True)
        if descriptor:
            parent = interface.parent
            for name, key in (
                ("idVendor", "vid"),
                ("idProduct", "pid"),
                ("manufacturer", "manufacturer"),
                ("product", "product"),
                ("serial", "serial"),
            ):
                if descriptor.get(key):
                    (parent / name).write_text(descriptor[key] + "\n")
        (self.sys / "class" / "tty" / tty).mkdir(parents=True)
        (self.sys / "class" / "tty" / tty / "device").symlink_to(interface)
        driver_dir = self.sys / "bus" / "usb-serial" / "drivers" / driver
        driver_dir.mkdir(parents=True, exist_ok=True)
        (interface / "driver").symlink_to(driver_dir)

    def hold(self, pid, tty, name="minicom"):
        folder = self.proc / str(pid) / "fd"
        folder.mkdir(parents=True)
        (self.proc / str(pid) / "comm").write_text(name + "\n")
        (folder / "3").symlink_to(self.dev / tty)


DONGLE = {"vid": "10c4", "pid": "ea60", "manufacturer": "ITead", "product": "Sonoff Zigbee 3.0 USB Dongle Plus V2", "serial": "abc"}
DONGLE_P = {"vid": "10c4", "pid": "ea60", "manufacturer": "ITead", "product": "Sonoff Zigbee 3.0 USB Dongle Plus", "serial": "e8b1"}
DONGLE_P_BY_ID = "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_e8b1d2c3a4f5ed11a2b3c4d5e6f70809-if00-port0"


class UsbScanTests(unittest.TestCase):
    def test_lists_keys_with_descriptor_driver_and_stable_path(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            tree.plug("ttyUSB0", "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0", DONGLE)
            found = agent.scan_usb()
            self.assertEqual(len(found), 1)
            item = found[0]
            self.assertEqual(item["usb"]["vid"], "10c4")
            self.assertEqual(item["usb"]["product"], "Sonoff Zigbee 3.0 USB Dongle Plus V2")
            self.assertEqual(item["driver"], "cp210x")
            self.assertEqual(item["portStability"], "by-id")
            self.assertTrue(item["port"].endswith("Plus_V2_abc-if00-port0"))
            self.assertIsNone(item["busyBy"])
            described = agent.describe(MODELS, item, None)
            self.assertEqual(described["identity"]["modelId"], "sonoff-zbdongle-e")
            self.assertFalse(described["isCurrent"])

    def test_key_without_by_id_falls_back_to_by_path_then_raw(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            tree.plug("ttyUSB0", None, {**DONGLE, "product": "USB Serial", "vid": "1a86", "pid": "7523"})
            (tree.dev / "serial" / "by-path" / "platform-xhci-usb-0:1:1.0-port0").symlink_to(tree.dev / "ttyUSB0")
            tree.plug("ttyUSB1", None, {**DONGLE, "vid": "1a86", "pid": "7523"})
            stability = sorted(item["portStability"] for item in agent.scan_usb())
            self.assertEqual(stability, ["by-path", "raw"])

    def test_two_keys_and_a_busy_port(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            tree.plug("ttyUSB0", "usb-A-if00-port0", DONGLE)
            tree.plug("ttyACM0", "usb-B-if00", {**DONGLE, "vid": "1cf1", "pid": "0030", "product": "ConBee II"}, "cdc_acm")
            tree.hold(4242, "ttyACM0", "modemmanager")
            found = {item["device"].rsplit("/", 1)[1]: item for item in agent.scan_usb()}
            self.assertEqual(set(found), {"ttyUSB0", "ttyACM0"})
            self.assertEqual(found["ttyACM0"]["busyBy"], "modemmanager")
            self.assertIsNone(found["ttyUSB0"]["busyBy"])

    def test_non_serial_by_id_links_are_ignored(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            (tree.dev / "sda").touch()
            (tree.dev / "serial" / "by-id" / "usb-disk").symlink_to(tree.dev / "sda")
            self.assertEqual(agent.scan_usb(), [])


class ProbeTests(unittest.TestCase):
    def test_probe_frames(self):
        self.assertEqual(agent.MT_PING.hex(), "fe00210120")
        self.assertEqual(agent.ASH_RESET.hex(), "1ac038bc7e")
        self.assertEqual(agent.ZIGATE_VERSION[0], 0x01)
        self.assertEqual(agent.ZIGATE_VERSION[-1], 0x03)
        frame = agent.deconz_version_frame(1)
        self.assertEqual((frame[0], frame[-1]), (0xC0, 0xC0))
        body = frame[1:-1]
        # The trailing little-endian word is the two's complement of the byte sum.
        self.assertEqual((sum(body[:-2]) + int.from_bytes(body[-2:], "little")) & 0xFFFF, 0)
        self.assertEqual(frame.hex(), "c00d0100090000000000e9ffc0")

    def test_answer_recognisers(self):
        self.assertTrue(agent.answers_mt(bytes.fromhex("fe026101077 97f".replace(" ", ""))))
        self.assertFalse(agent.answers_mt(b"hello"))
        self.assertTrue(agent.answers_ash(bytes.fromhex("c1020b0a527e")))
        self.assertFalse(agent.answers_ash(b"\x00\x01"))
        self.assertTrue(agent.answers_deconz(bytes.fromhex("c00d0100")))
        self.assertTrue(agent.answers_zigate(bytes.fromhex("0180100002")))

    def test_probe_tries_technologies_and_speeds_in_order(self):
        calls = []

        class Transport:
            def __init__(self, port, baudrate):
                self.baudrate = baudrate
                self.sent = b""

            def write(self, data):
                self.sent = data
                calls.append((self.baudrate, data))

            def read(self, timeout):
                # Only an EmberZNet key at 460800 answers its reset.
                if self.sent == agent.ASH_RESET and self.baudrate == 460800:
                    return bytes.fromhex("c1020b0a527e")
                return b""

            def close(self):
                pass

        result = agent.probe_technology(MODELS, "/dev/x", ["zstack", "ember"], Transport)
        self.assertEqual(result, {"technology": "ember", "baudrate": 460800})
        self.assertEqual([baud for baud, _ in calls], [115200, 115200, 460800])

    def test_probe_returns_none_when_nothing_answers_or_the_port_cannot_open(self):
        class Silent:
            def __init__(self, *_):
                pass

            def write(self, _):
                pass

            def read(self, _):
                return b""

            def close(self):
                pass

        self.assertIsNone(agent.probe_technology(MODELS, "/dev/x", ["zstack", "deconz"], Silent))

        def refuse(*_):
            raise OSError("busy")

        self.assertIsNone(agent.probe_technology(MODELS, "/dev/x", ["zstack"], refuse))


class ParsingTests(unittest.TestCase):
    def test_bridge_topics(self):
        info = {
            "coordinator": {"type": "EZSP v13", "ieee_address": "0x00124b0001", "meta": {"revision": "7.4.4.0 build 0"}},
            "network": {"channel": 15, "pan_id": 6754, "extended_pan_id": [221, 221, 221, 221, 221, 221, 221, 221]},
        }
        devices = [{"type": "Coordinator"}, {"type": "EndDevice"}, {"type": "Router"}]
        output = "\n".join(
            [
                'zigbee2mqtt/bridge/state {"state":"online"}',
                "zigbee2mqtt/bridge/info " + json.dumps(info),
                "zigbee2mqtt/bridge/devices " + json.dumps(devices),
                "not json at all",
            ]
        )
        bridge = agent.parse_bridge(output)
        self.assertEqual(bridge["state"], "online")
        self.assertEqual(bridge["deviceCount"], 2)
        self.assertEqual(bridge["coordinator"]["type"], "EZSP v13")
        self.assertEqual(bridge["coordinator"]["firmware"], "7.4.4.0 build 0")
        self.assertEqual(bridge["coordinator"]["panId"], "0x1a62")
        self.assertEqual(bridge["coordinator"]["extendedPanId"], "0xdddddddddddddddd")
        self.assertEqual(bridge["coordinator"]["channel"], 15)
        self.assertEqual(agent.parse_bridge("")["state"], "unknown")
        self.assertEqual(agent.parse_bridge('zigbee2mqtt/bridge/state {"state":"offline"}')["state"], "offline")

    def test_firmware_hints(self):
        self.assertEqual(agent.firmware_status("zstack", {"firmware": "20240710"}), "ok")
        self.assertEqual(agent.firmware_status("zstack", {"firmware": "20200101"}), "old")
        self.assertEqual(agent.firmware_status("ember", {"firmware": "7.4.4.0 build 0"}), "ok")
        self.assertEqual(agent.firmware_status("ember", {"firmware": "6.10.3.0 build 297"}), "old")
        self.assertEqual(agent.firmware_status("deconz", {"firmware": "0x26580700"}), "old")
        self.assertEqual(agent.firmware_status("deconz", {"firmware": "0x26780700"}), "ok")
        self.assertEqual(agent.firmware_status("zigate", {"firmware": "3.21"}), "unknown")
        self.assertEqual(agent.firmware_status("zstack", None), "unknown")

    def test_failure_classification(self):
        self.assertEqual(
            agent.classify_failure("Error: Configuration is not consistent with adapter state/backup!"),
            "NETWORK_MISMATCH",
        )
        self.assertEqual(agent.classify_failure("Error: Error while opening serialport 'Error: ENOENT'"), "PORT_UNAVAILABLE")
        self.assertEqual(
            agent.classify_failure("Adapter EZSP protocol version (8) is not supported by Host [13-14]"),
            "FIRMWARE_OLD",
        )
        self.assertEqual(agent.classify_failure("Failed to start zigbee-herdsman"), "NO_ANSWER")
        self.assertIsNone(agent.classify_failure("Zigbee2MQTT started!"))

    def test_avahi_output(self):
        line = "=;eth0;IPv4;SLZB-06M;_slzb-06._tcp;local;slzb-06m.local;192.168.1.50;80;\"radio_type=zigbee\""
        found = agent.parse_avahi("+;eth0;IPv4;SLZB-06M;_slzb-06._tcp;local\n" + line)
        self.assertEqual(found, [{"host": "192.168.1.50", "port": 6638, "name": "slzb-06m", "service": "_slzb-06"}])
        candidate = agent.network_candidate("192.168.1.50", 6638, "slzb-06m", "_slzb-06")
        self.assertEqual(candidate["port"], "tcp://192.168.1.50:6638")
        described = agent.describe(MODELS, candidate, None)
        self.assertEqual(described["identity"]["modelId"], "smlight-slzb-06m")


class CombinedSearchTests(unittest.TestCase):
    """One search = USB keys + mDNS keys; one channel failing never hides the other."""

    SLZB = {"host": "192.168.1.50", "port": 6638, "name": "slzb-06m", "service": "_slzb-06"}

    def usb_key(self):
        return {
            "id": agent.candidate_id("/dev/serial/by-id/usb-x"),
            "kind": "usb",
            "port": "/dev/serial/by-id/usb-x",
            "portStability": "by-id",
            "device": "/dev/ttyUSB0",
            "byIdName": "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0",
            "usb": usb("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus V2", "ITead"),
            "driver": "cp210x",
            "network": None,
            "busyBy": None,
        }

    def search(self, usb_result, network_result, include_network=True):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            (root / "elise.env").write_text("ZIGBEE_ADAPTER=/dev/null\n")
            agent.NETWORK_MEMORY.update(at=0.0, items=[])
            patches = [
                patch.object(agent, "ENV_FILE", root / "elise.env"),
                patch.object(agent, "STATE_DIR", root / "state"),
                patch.object(agent, "container_id", return_value=None),
                patch.object(agent, "container_state", return_value="missing"),
                patch.object(agent, "read_bridge", return_value=None),
                patch.object(agent, "scan_usb", **usb_result),
                patch.object(agent, "scan_network", **network_result),
            ]
            for item in patches:
                item.start()
            try:
                return agent.build_status(include_network=include_network), agent.build_status()
            finally:
                for item in patches:
                    item.stop()
                agent.NETWORK_MEMORY.update(at=0.0, items=[])

    def network_key(self):
        return agent.network_candidate(self.SLZB["host"], 6638, "slzb-06m", "_slzb-06")

    def test_usb_and_network_keys_come_back_in_one_list(self):
        full, plain = self.search(
            {"return_value": [self.usb_key()]}, {"return_value": ([self.network_key()], "ok")}
        )
        self.assertEqual([c["kind"] for c in full["candidates"]], ["usb", "network"])
        self.assertEqual(full["scan"], {"usb": "ok", "network": "ok"})
        # The cheap status polled in between keeps showing the network key found a moment ago.
        self.assertEqual([c["kind"] for c in plain["candidates"]], ["usb", "network"])
        self.assertEqual(plain["scan"]["network"], "skipped")

    def test_a_failing_network_search_keeps_the_usb_keys(self):
        full, _ = self.search({"return_value": [self.usb_key()]}, {"side_effect": RuntimeError("avahi")})
        self.assertEqual([c["kind"] for c in full["candidates"]], ["usb"])
        self.assertEqual(full["scan"], {"usb": "ok", "network": "failed"})

    def test_a_failing_usb_scan_keeps_the_network_keys(self):
        full, _ = self.search({"side_effect": OSError("sysfs")}, {"return_value": ([self.network_key()], "ok")})
        self.assertEqual([c["kind"] for c in full["candidates"]], ["network"])
        self.assertEqual(full["scan"], {"usb": "failed", "network": "ok"})

    def test_missing_avahi_is_reported_without_failing(self):
        full, _ = self.search({"return_value": [self.usb_key()]}, {"return_value": ([], "unavailable")})
        self.assertEqual(full["scan"]["network"], "unavailable")
        self.assertEqual(len(full["candidates"]), 1)

    def test_network_is_not_searched_unless_asked(self):
        full, _ = self.search(
            {"return_value": [self.usb_key()]}, {"return_value": ([self.network_key()], "ok")}, False
        )
        self.assertEqual(full["scan"], {"usb": "ok", "network": "skipped"})
        self.assertEqual([c["kind"] for c in full["candidates"]], ["usb"])

    def test_nothing_found_is_an_empty_list_not_an_error(self):
        full, _ = self.search({"return_value": []}, {"return_value": ([], "ok")})
        self.assertEqual(full["candidates"], [])
        self.assertEqual(full["scan"], {"usb": "ok", "network": "ok"})
        self.assertEqual(full["state"], "NO_KEY")

    def test_a_slow_service_does_not_block_the_others(self):
        calls = []

        def browse(_avahi, service):
            calls.append(service)
            if service == "_slzb-06._tcp":
                raise subprocess.TimeoutExpired("avahi-browse", 8)
            return [self.SLZB] if service == "_zigstar_gw._tcp" else []

        with patch.object(agent.shutil, "which", return_value="/usr/bin/avahi-browse"), patch.object(
            agent, "browse_service", side_effect=browse
        ):
            found, state = agent.scan_network()
        self.assertEqual(state, "ok")
        self.assertEqual([item["port"] for item in found], ["tcp://192.168.1.50:6638"])
        self.assertCountEqual(calls, agent.MDNS_SERVICES)

    def test_every_service_failing_is_a_failed_search(self):
        with patch.object(agent.shutil, "which", return_value="/usr/bin/avahi-browse"), patch.object(
            agent, "browse_service", side_effect=OSError("no daemon")
        ):
            self.assertEqual(agent.scan_network(), ([], "failed"))
        with patch.object(agent.shutil, "which", return_value=None):
            self.assertEqual(agent.scan_network(), ([], "unavailable"))


class EnvAndConfigTests(unittest.TestCase):
    def test_env_values_are_set_and_removed_atomically(self):
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / "elise.env"
            env.write_text("TZ=Europe/Paris\nZIGBEE_ADAPTER=/dev/null\nZIGBEE_BAUDRATE=9600\n")
            os.chmod(env, 0o640)
            agent.write_env({"ZIGBEE_ADAPTER": "/dev/serial/by-id/usb-A", "ZIGBEE_BAUDRATE": None, "ZIGBEE_RTSCTS": "false"}, env)
            self.assertEqual(
                env.read_text(), "TZ=Europe/Paris\nZIGBEE_ADAPTER=/dev/serial/by-id/usb-A\nZIGBEE_RTSCTS=false\n"
            )
            self.assertEqual(os.stat(env).st_mode & 0o777, 0o640)

    def test_env_rejects_injection_and_foreign_keys(self):
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / "elise.env"
            env.write_text("TZ=Europe/Paris\n")
            for updates in (
                {"ZIGBEE_ADAPTER": "/dev/x\nPOSTGRES_PASSWORD=pwned"},
                {"ZIGBEE_ADAPTER": "/dev/x; reboot"},
                {"ZIGBEE_ADAPTER": "$(id)"},
                {"POSTGRES_PASSWORD": "x"},
            ):
                with self.assertRaises(ValueError):
                    agent.write_env(updates, env)
            self.assertEqual(env.read_text(), "TZ=Europe/Paris\n")

    def test_current_configuration_for_usb_and_network_keys(self):
        with tempfile.TemporaryDirectory() as folder:
            env = Path(folder) / "elise.env"
            with patch.object(agent, "ENV_FILE", env):
                env.write_text("ZIGBEE_ADAPTER=/dev/null\nZIGBEE_ADAPTER_TYPE=auto\n")
                self.assertIsNone(agent.current_config()["port"])
                env.write_text(
                    "ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER=/dev/serial/by-id/usb-A\nZIGBEE_ADAPTER_TYPE=ember\n"
                    "ZIGBEE_BAUDRATE=115200\nZIGBEE_RTSCTS=false\n"
                )
                config = agent.current_config()
                self.assertEqual((config["port"], config["adapter"], config["baudrate"], config["rtscts"], config["mode"]),
                                 ("/dev/serial/by-id/usb-A", "ember", 115200, False, "manual"))
                env.write_text("ZIGBEE_ADAPTER=/dev/null\nZIGBEE_SERIAL_PORT=tcp://10.0.0.5:6638\nZIGBEE_ADAPTER_TYPE=zstack\n")
                self.assertEqual(agent.current_config()["port"], "tcp://10.0.0.5:6638")

    def test_new_network_resets_only_the_network_identifiers(self):
        text = (
            "version: 4\nmqtt:\n  base_topic: zigbee2mqtt\nadvanced:\n  log_level: info\n"
            "  network_key:\n    - 1\n    - 2\n  pan_id: 6754\n  ext_pan_id: [1, 2, 3]\n  channel: 11\n"
            "devices:\n  '0x00124b':\n    friendly_name: Salon\n"
        )
        result = agent.strip_network_keys(text)
        self.assertIn("  network_key: GENERATE\n", result)
        self.assertIn("  pan_id: GENERATE\n", result)
        self.assertIn("  ext_pan_id: GENERATE\n", result)
        self.assertNotIn("- 1", result)
        self.assertIn("  channel: 11\n", result)
        self.assertIn("friendly_name: Salon", result)
        # A configuration that never held them gets them added under advanced.
        added = agent.strip_network_keys("advanced:\n  log_level: info\n")
        self.assertEqual(added.count("GENERATE"), 3)
        self.assertTrue(added.startswith("advanced:\n  network_key: GENERATE"))
        self.assertEqual(agent.strip_network_keys("mqtt:\n  a: 1\n").count("advanced:"), 1)


class RequestValidationTests(unittest.TestCase):
    def request(self, **changes):
        base = {"port": None, "adapter": "ember", "baudrate": 115200, "rtscts": False, "networkMode": "keep"}
        return {**base, **changes}

    def test_accepts_a_plugged_serial_port_and_a_network_address(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            tree.plug("ttyUSB0", "usb-A-if00-port0", DONGLE)
            port = str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0")
            target = agent.validate_install(self.request(port=port), MODELS)
            self.assertEqual((target["port"], target["kind"]), (port, "usb"))
            network = agent.validate_install(self.request(port="tcp://slzb-06m.local:6638"), MODELS)
            self.assertEqual(network["kind"], "network")
            scanned = agent.scan_usb()[0]
            by_candidate = agent.validate_install(self.request(candidateId=scanned["id"]), MODELS)
            self.assertEqual(by_candidate["port"], port)

    def test_rejects_dangerous_or_wrong_input(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            tree.plug("ttyUSB0", "usb-A-if00-port0", DONGLE)
            (tree.dev / "sda").touch()
            (tree.dev / "serial" / "by-id" / "usb-disk").symlink_to(tree.dev / "sda")
            for bad in (
                self.request(port="/etc/passwd"),
                self.request(port=str(tree.dev / "sda")),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-disk")),
                self.request(port=str(tree.dev / "serial" / "by-id" / "missing")),
                self.request(port="tcp://host;reboot:6638"),
                self.request(port="tcp://host:99999"),
                self.request(port="tcp://:6638"),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"), adapter="ezsp"),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"), adapter="rm -rf"),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"), baudrate=1),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"), rtscts="yes"),
                self.request(port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"), networkMode="new"),
                self.request(candidateId="unknown"),
            ):
                with self.subTest(request=bad), self.assertRaises(agent.RequestError):
                    agent.validate_install(bad, MODELS)
            agent.validate_install(
                self.request(
                    port=str(tree.dev / "serial" / "by-id" / "usb-A-if00-port0"),
                    networkMode="new",
                    confirmNewNetwork=True,
                ),
                MODELS,
            )


class InstallHarness:
    """Runs run_install() against a temporary state, env and Zigbee2MQTT data folder."""

    def __init__(self, test: unittest.TestCase, healthy=True, code=None, previous_key=True, cancel_during_verify=False):
        self.test = test
        self.healthy = healthy
        self.code = code
        self.previous_key = previous_key
        self.cancel_during_verify = cancel_during_verify
        self.events = []

    def __enter__(self):
        self.folder = tempfile.TemporaryDirectory()
        root = Path(self.folder.name)
        self.env = root / "elise.env"
        self.data = root / "z2m"
        self.data.mkdir()
        (self.data / "configuration.yaml").write_text("advanced:\n  network_key: [1, 2]\n  pan_id: 7\n")
        (self.data / "coordinator_backup.json").write_text('{"old": true}')
        (self.data / "database.db").write_text("{old}")
        old = (
            "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/serial/by-id/usb-OLD\nZIGBEE_ADAPTER_TYPE=zstack\n"
            if self.previous_key
            else "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\nZIGBEE_ADAPTER_TYPE=auto\n"
        )
        self.env.write_text("TZ=Europe/Paris\n" + old)
        self.target = {
            "port": "/dev/serial/by-id/usb-NEW",
            "kind": "usb",
            "adapter": "ember",
            "baudrate": 115200,
            "rtscts": False,
            "networkMode": "keep",
            "modelId": "sonoff-zbdongle-e",
            "modelName": "Sonoff ZBDongle-E",
        }
        harness = self

        def fake_wait(_seconds):
            harness.events.append("verify")
            if harness.cancel_during_verify:
                agent.CANCEL.set()
                return False, "CANCELLED", None, None
            if harness.healthy or len(harness.events) > 6 and "rollback-start" in harness.events:
                bridge = {"state": "online", "coordinator": {"type": "EZSP v13", "firmware": "7.4.4.0 build 0", "meta": {}, "ieee": "0x1", "channel": 11, "panId": "0x1a62", "extendedPanId": "0x01"}, "deviceCount": 3}
                return True, None, None, bridge
            return False, harness.code, "Error: boom", None

        def fake_start():
            harness.events.append("start:" + harness.env.read_text().split("ZIGBEE_ADAPTER=")[1].split("\n")[0])
            if "usb-OLD" in harness.events[-1] or harness.events[-1].endswith("/dev/null"):
                harness.events.append("rollback-start")

        self.patches = [
            patch.object(agent, "STATE_DIR", root / "state"),
            patch.object(agent, "ENV_FILE", self.env),
            patch.object(agent, "Z2M_DATA_DIR_OVERRIDE", str(self.data)),
            patch.object(agent, "compose_base", return_value=["docker"]),
            patch.object(agent.shutil, "which", return_value="/usr/bin/docker"),
            patch.object(agent, "port_holders", return_value=[]),
            patch.object(agent, "stop_z2m", side_effect=lambda: self.events.append("stop")),
            patch.object(agent, "start_z2m", side_effect=fake_start),
            patch.object(agent, "wait_for_z2m", side_effect=fake_wait),
            patch.object(agent.os.path, "realpath", side_effect=lambda value, *a, **k: value),
            patch.object(agent, "key_reachable", return_value=True),
        ]
        for item in self.patches:
            item.start()
        agent.CANCEL.clear()
        return self

    def __exit__(self, *_):
        for item in self.patches:
            item.stop()
        self.folder.cleanup()

    def run(self):
        agent.run_install(self.target)
        return agent.load_install()


class InstallTests(unittest.TestCase):
    def test_successful_install_writes_the_settings_and_reports_the_coordinator(self):
        with InstallHarness(self) as harness:
            install = harness.run()
            env = agent.read_env(harness.env)
            self.assertEqual(install["state"], "SUCCEEDED")
            self.assertEqual(install["progress"], 100)
            self.assertEqual([step["state"] for step in install["steps"]], ["done"] * 5)
            self.assertEqual(install["coordinator"]["type"], "EZSP v13")
            self.assertEqual(env["ZIGBEE_ADAPTER"], "/dev/serial/by-id/usb-NEW")
            self.assertEqual(env["ZIGBEE_ADAPTER_TYPE"], "ember")
            self.assertEqual(env["ZIGBEE_BAUDRATE"], "115200")
            self.assertEqual(env["ZIGBEE_RTSCTS"], "false")
            self.assertEqual(env["ZIGBEE_ADAPTER_MODE"], "manual")
            self.assertEqual(env["TZ"], "Europe/Paris")
            self.assertEqual(harness.events[:2], ["stop", "start:/dev/serial/by-id/usb-NEW"])
            # "keep": the network settings and the coordinator backup are untouched.
            self.assertIn("network_key: [1, 2]", (harness.data / "configuration.yaml").read_text())
            self.assertEqual((harness.data / "coordinator_backup.json").read_text(), '{"old": true}')
            backup = agent.backup_dir(install["backupId"])
            self.assertEqual(json.loads((backup / "env.json").read_text())["ZIGBEE_ADAPTER"], "/dev/serial/by-id/usb-OLD")
            self.assertTrue((backup / "coordinator_backup.json").exists())

    def test_failed_start_rolls_everything_back(self):
        with InstallHarness(self, healthy=False, code="NO_ANSWER") as harness:
            install = harness.run()
            env = agent.read_env(harness.env)
            self.assertEqual(install["state"], "ROLLED_BACK")
            self.assertEqual(install["errorCode"], "NO_ANSWER")
            self.assertTrue(install["rolledBack"])
            self.assertEqual(install["detail"], "Error: boom")
            self.assertEqual(env["ZIGBEE_ADAPTER"], "/dev/serial/by-id/usb-OLD")
            self.assertEqual(env["ZIGBEE_ADAPTER_TYPE"], "zstack")
            self.assertEqual(env["ZIGBEE_ADAPTER_MODE"], "auto")
            self.assertNotIn("ZIGBEE_BAUDRATE", env)
            self.assertIn("start:/dev/serial/by-id/usb-OLD", harness.events)
            self.assertEqual(install["steps"][-1]["state"], "failed")

    def test_new_network_is_restored_when_the_install_fails(self):
        with InstallHarness(self, healthy=False, code="NO_ANSWER") as harness:
            harness.target.update({"networkMode": "new"})
            install = harness.run()
            self.assertEqual(install["state"], "ROLLED_BACK")
            self.assertIn("network_key: [1, 2]", (harness.data / "configuration.yaml").read_text())
            self.assertEqual((harness.data / "coordinator_backup.json").read_text(), '{"old": true}')
            self.assertEqual((harness.data / "database.db").read_text(), "{old}")

    def test_new_network_install_regenerates_the_identifiers(self):
        with InstallHarness(self) as harness:
            harness.target.update({"networkMode": "new"})
            install = harness.run()
            self.assertEqual(install["state"], "SUCCEEDED")
            configuration = (harness.data / "configuration.yaml").read_text()
            self.assertIn("network_key: GENERATE", configuration)
            self.assertFalse((harness.data / "coordinator_backup.json").exists())
            self.assertFalse((harness.data / "database.db").exists())
            self.assertTrue((agent.backup_dir(install["backupId"]) / "database.db").exists())

    def test_network_mismatch_is_reported_with_its_own_code(self):
        with InstallHarness(self, healthy=False, code="NETWORK_MISMATCH") as harness:
            install = harness.run()
            self.assertEqual((install["state"], install["errorCode"]), ("ROLLED_BACK", "NETWORK_MISMATCH"))

    def test_first_key_failure_restores_the_no_key_state(self):
        with InstallHarness(self, healthy=False, code="NO_ANSWER", previous_key=False) as harness:
            install = harness.run()
            env = agent.read_env(harness.env)
            self.assertEqual(install["state"], "ROLLED_BACK")
            self.assertEqual(env["ZIGBEE_ADAPTER"], "/dev/null")
            self.assertNotIn("stop", harness.events[:1])
            self.assertNotIn("start:/dev/null", harness.events)

    def test_cancel_while_verifying_rolls_back(self):
        with InstallHarness(self, cancel_during_verify=True) as harness:
            install = harness.run()
            self.assertEqual(install["state"], "CANCELLED")
            self.assertEqual(agent.read_env(harness.env)["ZIGBEE_ADAPTER"], "/dev/serial/by-id/usb-OLD")

    def test_busy_port_stops_before_touching_anything(self):
        with InstallHarness(self) as harness, patch.object(agent, "port_holders", return_value=["minicom"]):
            before = harness.env.read_text()
            install = harness.run()
            self.assertEqual((install["state"], install["errorCode"], install["detail"]), ("FAILED", "PORT_BUSY", "minicom"))
            self.assertEqual(harness.env.read_text(), before)
            self.assertEqual(harness.events, [])

    def test_unreachable_network_key_stops_before_touching_anything(self):
        with InstallHarness(self) as harness, patch.object(agent.socket, "create_connection", side_effect=OSError("down")):
            harness.target.update({"port": "tcp://10.9.9.9:6638", "kind": "network"})
            before = harness.env.read_text()
            install = harness.run()
            self.assertEqual((install["state"], install["errorCode"]), ("FAILED", "KEY_UNREACHABLE"))
            self.assertEqual(harness.env.read_text(), before)

    def test_network_key_is_written_as_a_tcp_serial_port(self):
        with InstallHarness(self) as harness, patch.object(agent.socket, "create_connection"):
            harness.target.update({"port": "tcp://10.0.0.5:6638", "kind": "network", "adapter": "zstack"})
            install = harness.run()
            env = agent.read_env(harness.env)
            self.assertEqual(install["state"], "SUCCEEDED")
            self.assertEqual(env["ZIGBEE_ADAPTER"], "/dev/null")
            self.assertEqual(env["ZIGBEE_SERIAL_PORT"], "tcp://10.0.0.5:6638")

    def test_crash_in_the_middle_is_recovered_at_start_up(self):
        with InstallHarness(self) as harness:
            agent.make_backup("20260101T000000")
            agent.apply_target({**harness.target})
            (harness.data / "configuration.yaml").write_text("broken")
            interrupted = agent.idle_install()
            interrupted.update({"state": "RUNNING", "backupId": "20260101T000000", "startedAt": agent.now()})
            agent.save_install(interrupted)
            agent.recover_interrupted()
            install = agent.load_install()
            self.assertEqual((install["state"], install["errorCode"]), ("ROLLED_BACK", "INTERRUPTED"))
            self.assertEqual(agent.read_env(harness.env)["ZIGBEE_ADAPTER"], "/dev/serial/by-id/usb-OLD")
            self.assertIn("network_key: [1, 2]", (harness.data / "configuration.yaml").read_text())

    def test_a_backup_cut_short_never_erases_the_paired_devices(self):
        for damage in ("manifest", "content"):
            with self.subTest(damage), InstallHarness(self) as harness:
                before = harness.env.read_text()
                agent.make_backup("20260101T000000")
                folder = agent.backup_dir("20260101T000000")
                if damage == "manifest":
                    (folder / "manifest.json").unlink()
                else:
                    (folder / "database.db").write_text("")
                interrupted = agent.idle_install()
                interrupted.update({"state": "RUNNING", "backupId": "20260101T000000", "startedAt": agent.now()})
                agent.save_install(interrupted)
                agent.recover_interrupted()
                install = agent.load_install()
                self.assertEqual((install["state"], install["errorCode"]), ("FAILED", "INTERRUPTED"))
                self.assertEqual((harness.data / "database.db").read_text(), "{old}")
                self.assertEqual(harness.env.read_text(), before)

    def test_the_agent_leaves_the_install_of_the_boot_detection_alone(self):
        with InstallHarness(self) as harness:
            agent.make_backup("20260101T000000")
            running = agent.idle_install()
            running.update({"state": "RUNNING", "backupId": "20260101T000000", "startedAt": agent.now()})
            agent.save_install(running)
            # Another open file of the same lock, as the detection process holds it.
            with (agent.STATE_DIR / ".lock").open("a+") as detection:
                agent.fcntl.flock(detection.fileno(), agent.fcntl.LOCK_EX)
                recovery = agent.threading.Thread(target=agent.recover_at_start, daemon=True)
                recovery.start()
                recovery.join(0.3)
                self.assertTrue(recovery.is_alive())
                self.assertEqual(harness.events, [])
                agent.finish(running, "SUCCEEDED")
            recovery.join(5)
            self.assertEqual(agent.load_install()["state"], "SUCCEEDED")
            self.assertEqual(harness.events, [])

    def test_only_five_backups_are_kept(self):
        with InstallHarness(self):
            for index in range(8):
                agent.make_backup(f"2026010{index}T000000")
            agent.prune_backups()
            self.assertEqual(len(list((agent.STATE_DIR / "backups").iterdir())), 5)


class StatusTests(unittest.TestCase):
    def test_status_states(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            root = Path(folder)
            env = root / "elise.env"
            bridge = {
                "state": "online",
                "coordinator": {"type": "EZSP v13", "firmware": "7.4.4.0 build 0", "meta": {}, "ieee": "0x1", "channel": 11, "panId": "0x1", "extendedPanId": "0x2"},
                "deviceCount": 4,
            }
            patches = [
                patch.object(agent, "ENV_FILE", env),
                patch.object(agent, "STATE_DIR", root / "state"),
                patch.object(agent, "container_id", return_value="abc"),
                patch.object(agent, "container_state", return_value="running"),
                patch.object(agent, "read_bridge", return_value=bridge),
            ]
            for item in patches:
                item.start()
            try:
                env.write_text("ZIGBEE_ADAPTER=/dev/null\n")
                self.assertEqual(agent.build_status()["state"], "NO_KEY")

                by_id = "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0"
                tree.plug("ttyUSB0", by_id, DONGLE)
                status = agent.build_status()
                self.assertEqual(status["state"], "NEW_KEY")
                self.assertEqual(status["candidates"][0]["identity"]["modelId"], "sonoff-zbdongle-e")

                port = str(tree.dev / "serial" / "by-id" / by_id)
                env.write_text(f"ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=ember\n")
                status = agent.build_status()
                self.assertEqual(status["state"], "READY")
                self.assertEqual(status["current"]["model"]["name"], "Sonoff ZBDongle-E")
                self.assertEqual(status["current"]["coordinator"]["channel"], 11)
                self.assertEqual(status["current"]["deviceCount"], 4)
                self.assertEqual(status["current"]["firmware"], "ok")
                self.assertTrue(status["candidates"][0]["isCurrent"])
                self.assertEqual(status["issues"], [])

                tree.plug("ttyACM0", "usb-CB-if00", {**DONGLE, "vid": "1cf1", "pid": "0030", "product": "ConBee II"}, "cdc_acm")
                status = agent.build_status()
                self.assertEqual(status["state"], "READY")
                self.assertIn("other-key-plugged", status["issues"])
                self.assertIn("multiple-keys", status["issues"])

                (tree.dev / "serial" / "by-id" / by_id).unlink()
                (tree.dev / "ttyUSB0").unlink()
                status = agent.build_status()
                self.assertEqual(status["state"], "NEW_KEY")

                (tree.dev / "serial" / "by-id" / "usb-CB-if00").unlink()
                (tree.dev / "ttyACM0").unlink()
                self.assertEqual(agent.build_status()["state"], "KEY_MISSING")
            finally:
                for item in patches:
                    item.stop()

    def test_status_flags_a_stopped_or_offline_bridge(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            root = Path(folder)
            env = root / "elise.env"
            by_id = "usb-A-if00-port0"
            tree.plug("ttyUSB0", by_id, DONGLE)
            port = str(tree.dev / "serial" / "by-id" / by_id)
            env.write_text(f"ZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=ember\n")
            offline = {"state": "offline", "coordinator": None, "deviceCount": None}
            with patch.object(agent, "ENV_FILE", env), patch.object(agent, "STATE_DIR", root / "state"), patch.object(
                agent, "container_id", return_value="abc"
            ), patch.object(agent, "read_bridge", return_value=offline):
                with patch.object(agent, "container_state", return_value="stopped"):
                    status = agent.build_status()
                    self.assertEqual(status["state"], "ATTENTION")
                    self.assertIn("z2m-stopped", status["issues"])
                with patch.object(agent, "container_state", return_value="running"):
                    status = agent.build_status()
                    self.assertIn("z2m-offline", status["issues"])


class AutoTests(unittest.TestCase):
    def setup_auto(self, tree, root, env_text):
        env = root / "elise.env"
        env.write_text(env_text)
        (root / "current").mkdir(exist_ok=True)
        return env

    def test_auto_installs_a_single_certain_key_when_none_is_configured(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            root = Path(folder)
            tree.plug("ttyUSB0", "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0", DONGLE)
            env = self.setup_auto(tree, root, "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\n")
            ran = []
            with patch.object(agent, "ENV_FILE", env), patch.object(agent, "ROOT_DIR", root), patch.object(
                agent, "STATE_DIR", root / "state"
            ), patch.object(agent, "run_install", side_effect=lambda target: ran.append(target)), patch.object(
                agent, "build_current", return_value=None
            ), patch.object(agent.subprocess, "run"):
                self.assertEqual(agent.auto(), 0)
            self.assertEqual(len(ran), 1)
            self.assertEqual((ran[0]["adapter"], ran[0]["baudrate"]), ("ember", 115200))

    def test_auto_leaves_a_silent_generic_device_alone_and_never_overrides_a_chosen_key(self):
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            root = Path(folder)
            tree.plug("ttyUSB0", "usb-1a86_USB_Serial-if00-port0", {**DONGLE, "vid": "1a86", "pid": "7523", "product": "USB Serial"})
            env = self.setup_auto(tree, root, "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\n")
            ran = []
            with patch.object(agent, "ENV_FILE", env), patch.object(agent, "ROOT_DIR", root), patch.object(
                agent, "STATE_DIR", root / "state"
            ), patch.object(agent, "run_install", side_effect=lambda target: ran.append(target)), patch.object(
                agent, "build_current", return_value=None
            ), patch.object(agent.subprocess, "run"), patch.object(agent, "PROBE_SETTLE_SECONDS", 0):
                agent.auto()
                self.assertEqual(ran, [])
                tree.plug("ttyUSB1", "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0", DONGLE)
                env.write_text("ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER=/dev/serial/by-id/usb-old\n")
                agent.auto()
                self.assertEqual(ran, [])


    def run_auto(self, env_text, container, plug=True, by_id=DONGLE_P_BY_ID, descriptor=DONGLE_P):
        """auto() with a fake tree and Docker; returns the Zigbee2MQTT actions it took."""
        actions = []
        with tempfile.TemporaryDirectory() as folder, FakeTree(Path(folder)) as tree:
            root = Path(folder)
            if plug:
                tree.plug("ttyUSB0", by_id, descriptor)
            port = str(tree.dev / "serial" / "by-id" / by_id)
            env = self.setup_auto(tree, root, env_text.format(port=port))
            with patch.object(agent, "ENV_FILE", env), patch.object(agent, "ROOT_DIR", root), patch.object(
                agent, "STATE_DIR", root / "state"
            ), patch.object(agent, "container_id", return_value="abc"), patch.object(
                agent, "container_state", return_value=container
            ), patch.object(agent, "read_bridge", return_value={"state": "offline", "coordinator": None, "deviceCount": None}), patch.object(
                agent, "start_z2m", side_effect=lambda: actions.append("start")
            ), patch.object(agent, "stop_z2m", side_effect=lambda: actions.append("stop")), patch.object(
                agent, "run_install", side_effect=lambda target: actions.append("install")
            ), patch.object(agent.subprocess, "run"):
                self.assertEqual(agent.auto(), 0)
        return actions

    def test_a_key_chosen_in_the_app_restarts_zigbee2mqtt_when_plugged_back(self):
        # ZBDongle-P (zstack) and ZBDongle-E (ember) installed from the app are in manual mode.
        chosen = "ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=%s\n"
        for technology, by_id, descriptor in (
            ("zstack", DONGLE_P_BY_ID, DONGLE_P),
            ("ember", "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0", DONGLE),
        ):
            with self.subTest(technology):
                for container in ("stopped", "missing", "restarting"):
                    self.assertEqual(self.run_auto(chosen % technology, container, by_id=by_id, descriptor=descriptor), ["start"])
                self.assertEqual(self.run_auto(chosen % technology, "running", by_id=by_id, descriptor=descriptor), [])

    def test_a_key_chosen_at_installation_restarts_zigbee2mqtt_when_plugged_back(self):
        automatic = "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=zstack\n"
        with patch.object(agent, "key_works", return_value=True):
            self.assertEqual(self.run_auto(automatic, "stopped"), ["start"])

    def test_an_unplugged_key_stops_zigbee2mqtt_instead_of_a_restart_loop(self):
        for mode in ("manual", "auto"):
            env = f"ZIGBEE_ADAPTER_MODE={mode}\nZIGBEE_ADAPTER={{port}}\nZIGBEE_ADAPTER_TYPE=zstack\n"
            with self.subTest(mode):
                self.assertEqual(self.run_auto(env, "restarting", plug=False), ["stop"])
                self.assertEqual(self.run_auto(env, "stopped", plug=False), [])

    def test_no_key_ever_configured_starts_nothing(self):
        env = "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\nZIGBEE_ADAPTER_TYPE=auto\n"
        self.assertEqual(self.run_auto(env, "missing", plug=False), ["stop"])


class SerialKey:
    """A Zigbee key on a real pseudo serial port: it only answers its own protocol, at its own speed."""

    ANSWERS = {
        "zstack": (agent.MT_PING, bytes([0xFE, 0x02, 0x61, 0x01, 0x79, 0x07, 0x1D])),
        "ember": (agent.ASH_RESET, bytes([0x1A, 0xC1, 0x02, 0x0B, 0x0A, 0x52, 0x7E])),
        "deconz": (agent.deconz_version_frame(), bytes([0xC0, 0x0D, 0x01, 0x00, 0x09, 0x00, 0x00, 0x07, 0x78, 0x26, 0xC0])),
        "zigate": (agent.ZIGATE_VERSION, bytes([0x01, 0x80, 0x10, 0x02, 0x10, 0x02, 0x15, 0x03])),
    }

    def __init__(self, technology, baudrate=115200, rtscts=False, bootloader=False, silent=False):
        self.technology, self.baudrate, self.rtscts = technology, baudrate, rtscts
        self.asleep, self.silent = bootloader, silent
        self.master, self.slave = os.openpty()
        attrs = termios.tcgetattr(self.slave)
        attrs[0] = attrs[1] = attrs[3] = 0
        termios.tcsetattr(self.slave, termios.TCSANOW, attrs)
        self.path = os.ttyname(self.slave)
        threading.Thread(target=self.serve, daemon=True).start()

    def serve(self):
        request, answer = self.ANSWERS.get(self.technology, (None, b""))
        received = b""
        while True:
            try:
                received = (received + os.read(self.master, 256))[-64:]
                if self.asleep:
                    if b"\xef" in received:
                        self.asleep, received = False, b""
                    continue
                speed = termios.tcgetattr(self.slave)[5]
                if request and request in received and not self.silent and speed == getattr(termios, f"B{self.baudrate}"):
                    received = b""
                    os.write(self.master, answer)
            except OSError:
                return

    def close(self):
        os.close(self.master)
        os.close(self.slave)


class PluggedBox:
    """A box whose Zigbee2MQTT only starts with the very settings the plugged key needs."""

    def __init__(self, env="ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\n"):
        self.env_text, self.keys, self.starts = env, {}, []

    def __enter__(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = Path(self.folder.name)
        self.tree = FakeTree(self.root)
        self.tree.__enter__()
        (self.root / "current").mkdir()
        self.env = self.root / "elise.env"
        self.env.write_text(self.env_text)
        (self.root / "z2m").mkdir()
        self.state = "missing"
        real = agent.SerialTransport
        online = {"state": "online", "coordinator": {"type": "x", "firmware": None, "meta": {}}, "deviceCount": 0}
        offline = {"state": "offline", "coordinator": None, "deviceCount": None}

        def works():
            env = agent.read_env()
            key = self.keys.get(env.get("ZIGBEE_ADAPTER"))
            if key is None or self.state != "running":
                return False
            # Empty settings let Zigbee2MQTT use its own, right for a key it knows.
            speed, flow = env.get("ZIGBEE_BAUDRATE"), env.get("ZIGBEE_RTSCTS")
            return (
                env.get("ZIGBEE_ADAPTER_TYPE") == key.technology
                and (not speed or int(speed) == key.baudrate)
                and (not flow or (flow == "true") == key.rtscts)
            )

        def start():
            env = agent.read_env()
            self.starts.append((env.get("ZIGBEE_ADAPTER_TYPE"), env.get("ZIGBEE_BAUDRATE"), env.get("ZIGBEE_RTSCTS")))
            self.state = "running"

        self.patches = [
            patch.object(agent, "ENV_FILE", self.env),
            patch.object(agent, "ROOT_DIR", self.root),
            patch.object(agent, "STATE_DIR", self.root / "state"),
            patch.object(agent, "Z2M_DATA_DIR_OVERRIDE", str(self.root / "z2m")),
            patch.object(agent, "PROBE_READ_SECONDS", 0.06),
            patch.object(agent, "WAKE_SECONDS", 0.05),
            patch.object(agent, "PROBE_SETTLE_SECONDS", 0),
            patch.object(agent, "BUSY_WAIT_SECONDS", 5),
            patch.object(agent, "POLL_SECONDS", 0.02),
            patch.object(agent, "SerialTransport", side_effect=lambda port, speed: real(self.keys[port].path, speed)),
            patch.object(agent, "compose_base", return_value=["docker"]),
            patch.object(agent.shutil, "which", return_value="/usr/bin/docker"),
            patch.object(agent, "container_id", return_value="z2m"),
            patch.object(agent, "container_state", side_effect=lambda _: self.state),
            patch.object(agent, "container_logs", return_value=""),
            patch.object(agent, "read_bridge", side_effect=lambda force=False: online if works() else offline),
            patch.object(agent, "start_z2m", side_effect=start),
            patch.object(agent, "stop_z2m", side_effect=lambda: setattr(self, "state", "stopped")),
            patch.object(agent, "key_works", side_effect=lambda _: works()),
            patch.object(
                agent, "wait_for_z2m", side_effect=lambda _: (True, None, None, online) if works() else (False, "NO_ANSWER", None, None)
            ),
            patch.object(agent.subprocess, "run"),
        ]
        for item in self.patches:
            item.start()
        self.works = works
        return self

    def __exit__(self, *_):
        for item in reversed(self.patches):
            item.stop()
        for key in self.keys.values():
            key.close()
        self.tree.__exit__()
        self.folder.cleanup()

    def plug(self, by_id, descriptor, key, tty="ttyUSB0"):
        self.tree.plug(tty, by_id, descriptor)
        port = str(self.tree.dev / "serial" / "by-id" / by_id)
        self.keys[port] = key
        return port


# Every USB key Zigbee2MQTT 2.13 knows by name: descriptor, by-id name, technology, speed, flow control.
KNOWN_KEYS = [
    ("1cf1", "0030", "ConBee II", "usb-dresden_elektronik_ingenieurtechnik_GmbH_ConBee_II_DE2132111-if00", "deconz", 115200, False),
    ("0403", "6015", "ConBee III", "usb-dresden_elektronik_ConBee_III_DE03188111-if00-port0", "deconz", 115200, False),
    ("10c4", "ea60", "SkyConnect v1.0", "usb-Nabu_Casa_SkyConnect_v1.0_3abe54797c91ed11-if00-port0", "ember", 115200, True),
    ("10c4", "ea60", "Home Assistant Connect ZBT-1", "usb-Nabu_Casa_Home_Assistant_Connect_ZBT-1_3abe5479-if00-port0", "ember", 115200, True),
    ("303a", "4001", "ZBT-2", "usb-Nabu_Casa_ZBT-2_10B41DE58D6C-if00", "ember", 460800, True),
    ("10c4", "ea60", "SMLIGHT SLZB-06M", "usb-SMLIGHT_SMLIGHT_SLZB-06M_be9faa07-if00-port0", "ember", 115200, False),
    ("10c4", "ea60", "SMLIGHT SLZB-07", "usb-SMLIGHT_SMLIGHT_SLZB-07_be9faa0786e1ea11-if00-port0", "ember", 115200, True),
    ("10c4", "ea60", "SMLIGHT SLZB-07mg24", "usb-SMLIGHT_SMLIGHT_SLZB-07mg24_be9faa07-if00-port0", "ember", 115200, True),
    ("1a86", "55d4", "SONOFF Zigbee 3.0 USB Dongle Plus V2", "usb-ITEAD_SONOFF_Zigbee_3.0_USB_Dongle_Plus_V2_20240122184111-if00", "ember", 115200, False),
    ("1a86", "55d4", "Sonoff Zigbee 3.0 USB Dongle Plus", "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_186ff44314e2ed11-if00-port0", "ember", 115200, False),
    ("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus V2", "usb-Itead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_a6ee897e-if00-port0", "ember", 115200, False),
    ("10c4", "ea60", "SONOFF Dongle Max MG24", "usb-SONOFF_SONOFF_Dongle_Max_MG24_08965d6b-if00-port0", "ember", 115200, False),
    ("10c4", "ea60", "SONOFF Dongle Plus MG24", "usb-SONOFF_SONOFF_Dongle_Plus_MG24_b023a583-if00-port0", "ember", 115200, False),
    ("10c4", "ea60", "SONOFF Dongle Lite MG21", "usb-SONOFF_SONOFF_Dongle_Lite_MG21_c82fc0a1-if00-port0", "ember", 115200, False),
    ("0403", "6015", "FT230X Basic UART", "usb-Electrolama_FT230X_Basic_UART_D30A1-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "slae.sh cc2652rb stick - slaesh's iot stuff", "usb-Silicon_Labs_slae.sh_cc2652rb_stick_-_slaesh_s_iot_stuff_00_12-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "SONOFF Dongle Plus CC2674P10", "usb-SONOFF_SONOFF_Dongle_Plus_CC2674P10_141ff85f-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "Sonoff Zigbee 3.0 USB Dongle Plus", "usb-Silicon_Labs_Sonoff_Zigbee_3.0_USB_Dongle_Plus_0111-if00-port0", "zstack", 115200, False),
    ("0451", "16c8", "CC2538 USB CDC", "usb-Texas_Instruments_CC2538_USB_CDC-if00", "zstack", 115200, False),
    ("0451", "16a8", "TI CC2531 USB CDC", "usb-Texas_Instruments_TI_CC2531_USB_CDC___0X00124B0018ED1111-if00", "zstack", 115200, False),
    ("0451", "bef3", "XDS110 (03.00.00.20) Embed with CMSIS-DAP", "usb-Texas_Instruments_XDS110__03.00.00.20__Embed_with_CMSIS-DAP_L1-if00", "zstack", 115200, False),
    ("10c4", "ea60", "SMLIGHT SLZB-07p7", "usb-SMLIGHT_SMLIGHT_SLZB-07p7_be9faa07-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "SMLIGHT SLZB-06p7", "usb-SMLIGHT_SMLIGHT_SLZB-06p7_82e43faf-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "SMLIGHT SLZB-06p10", "usb-SMLIGHT_SMLIGHT_SLZB-06p10_40df2f3e-if00-port0", "zstack", 115200, False),
    ("10c4", "ea60", "TubesZB", "usb-Silicon_Labs_TubesZB_0001-if00-port0", "zstack", 115200, False),
    ("1a86", "7523", "TubesZB", "usb-1a86_TubesZB-if00-port0", "zstack", 115200, False),
    ("1a86", "7523", "ZigStar Stick", "usb-1a86_ZigStar_Stick-if00-port0", "zstack", 115200, False),
    ("2fe3", "0100", "Zigbee NCP", "usb-ZEPHYR_Zigbee_NCP_54ACCFAFA6DAD111-if00", "zboss", 115200, False),
    ("067b", "2303", "ZiGate", "usb-zigate_PL2303_ZiGate-if00-port0", "zigate", 115200, False),
    ("10c4", "ea60", "ZiGate", "usb-zigate_cp2102_ZiGate-if00-port0", "zigate", 115200, False),
    ("0403", "6015", "ZiGate", "usb-FTDI_ZiGate_ZIGATE+-if00-port0", "zigate", 115200, False),
]
GENERIC_CP210X = ("10c4", "ea60", "CP2102N USB to UART Bridge Controller", "usb-Silicon_Labs_CP2102N_USB_to_UART_Bridge_Controller_a215-if00-port0")
GENERIC_CH340 = ("1a86", "7523", "USB Serial", "usb-1a86_USB_Serial-if00-port0")
GENERIC_CH9102 = ("1a86", "55d4", "USB Single Serial", "usb-1a86_USB_Single_Serial_5479-if00")


class PlugAndPlayTests(unittest.TestCase):
    """Plugging a key is enough: the right driver, speed and flow control are found without the app."""

    def assert_ready(self, box, port, technology):
        env = agent.read_env()
        self.assertTrue(box.works(), (env, box.starts))
        self.assertEqual((env["ZIGBEE_ADAPTER"], env["ZIGBEE_ADAPTER_TYPE"]), (port, technology))
        self.assertEqual(env["ZIGBEE_ADAPTER_MODE"], "auto")
        self.assertIn(f"{port}={technology}", (self.state(box) / "adapters").read_text().splitlines())

    def state(self, box):
        return box.root / "state"

    def test_every_key_zigbee2mqtt_knows_starts_when_it_is_plugged(self):
        for vid, pid, product, by_id, technology, speed, flow in KNOWN_KEYS:
            with self.subTest(by_id), PluggedBox() as box:
                port = box.plug(by_id, usb(vid, pid, product), SerialKey(technology, speed, flow))
                self.assertEqual(agent.auto(), 0)
                self.assert_ready(box, port, technology)
                self.assertEqual(len(box.starts), 1, "the right settings must be the first ones tried")

    def test_keys_without_a_name_are_asked_what_they_are(self):
        for generic in (GENERIC_CP210X, GENERIC_CH340, GENERIC_CH9102):
            for technology, speed in (("zstack", 115200), ("ember", 115200), ("ember", 460800), ("deconz", 38400), ("zigate", 115200)):
                with self.subTest(generic[3], technology=technology, speed=speed), PluggedBox() as box:
                    port = box.plug(generic[3], usb(*generic[:3]), SerialKey(technology, speed))
                    agent.auto()
                    self.assert_ready(box, port, technology)

    def test_an_unnamed_key_with_hardware_flow_control(self):
        with PluggedBox() as box:
            port = box.plug(GENERIC_CP210X[3], usb(*GENERIC_CP210X[:3]), SerialKey("ember", 115200, True))
            agent.auto()
            self.assert_ready(box, port, "ember")
            self.assertEqual(agent.read_env()["ZIGBEE_RTSCTS"], "true")

    def test_a_texas_instruments_key_waiting_in_its_bootloader(self):
        with PluggedBox() as box:
            port = box.plug(GENERIC_CH340[3], usb(*GENERIC_CH340[:3]), SerialKey("zstack", bootloader=True))
            agent.auto()
            self.assert_ready(box, port, "zstack")

    def test_a_silent_sonoff_key_is_settled_by_zigbee2mqtt(self):
        for technology in ("zstack", "ember"):
            with self.subTest(technology), PluggedBox() as box:
                port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey(technology, silent=True))
                agent.auto()
                self.assert_ready(box, port, technology)

    def test_a_key_reflashed_with_another_firmware(self):
        with PluggedBox() as box:
            port = box.plug("usb-SMLIGHT_SMLIGHT_SLZB-07_be9f-if00-port0", usb("10c4", "ea60", "SMLIGHT SLZB-07"), SerialKey("ember", 460800))
            agent.auto()
            self.assert_ready(box, port, "ember")
            self.assertEqual(agent.read_env()["ZIGBEE_BAUDRATE"], "460800")

    def test_the_zigbee_key_is_found_among_other_serial_devices(self):
        with PluggedBox() as box:
            box.plug("usb-Arduino_Uno-if00", usb("1a86", "7523", "USB Serial"), SerialKey("none"), "ttyUSB1")
            port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("zstack"))
            agent.auto()
            self.assert_ready(box, port, "zstack")

    def test_two_zigbee_keys_are_left_to_the_family(self):
        with PluggedBox() as box:
            box.plug(GENERIC_CH340[3], usb(*GENERIC_CH340[:3]), SerialKey("zstack"), "ttyUSB1")
            box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("zstack"))
            agent.auto()
            self.assertEqual(agent.read_env()["ZIGBEE_ADAPTER"], "/dev/null")

    def test_a_device_that_is_not_a_zigbee_key_changes_nothing(self):
        with PluggedBox() as box:
            box.plug(GENERIC_CH340[3], usb(*GENERIC_CH340[:3]), SerialKey("none"))
            before = box.env.read_text()
            agent.auto()
            self.assertEqual((box.starts, box.env.read_text()), ([], before))

    def test_a_port_held_for_a_moment_is_waited_for(self):
        with PluggedBox() as box:
            port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("zstack"))
            box.tree.hold(4242, "ttyUSB0", "ModemManager")
            release = threading.Timer(0.4, lambda: agent.shutil.rmtree(box.tree.proc / "4242"))
            release.start()
            agent.auto()
            release.join()
            self.assert_ready(box, port, "zstack")

    def test_a_key_plugged_during_an_install_waits_for_its_turn(self):
        with PluggedBox() as box:
            port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("zstack"))
            (self.state(box)).mkdir()
            handle = (self.state(box) / ".lock").open("a+")
            agent.fcntl.flock(handle.fileno(), agent.fcntl.LOCK_EX)
            release = threading.Timer(0.4, handle.close)
            release.start()
            agent.auto()
            release.join()
            self.assert_ready(box, port, "zstack")

    def test_a_wrong_driver_written_at_installation_is_corrected(self):
        # A ZBDongle-E without "V2" in its name: the installer takes it for a ZBDongle-P.
        for written in ("zstack", "auto"):
            with self.subTest(written), PluggedBox() as box:
                port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("ember"))
                box.env.write_text(f"ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE={written}\n")
                box.state = "running"
                agent.auto()
                self.assert_ready(box, port, "ember")

    def test_a_right_driver_written_at_installation_is_left_alone(self):
        with PluggedBox() as box:
            port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("zstack"))
            box.env.write_text(f"ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=zstack\n")
            box.state = "running"
            agent.auto()
            self.assertEqual(box.starts, [])
            self.assert_ready(box, port, "zstack")
            # Once proven, a passing failure never triggers a new search.
            box.keys[port].technology = "ember"
            agent.auto()
            self.assertEqual(box.starts, [])

    def test_a_new_key_replaces_an_unplugged_automatic_one(self):
        with PluggedBox("ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/serial/by-id/usb-gone\nZIGBEE_ADAPTER_TYPE=zstack\n") as box:
            port = box.plug(DONGLE_P_BY_ID, DONGLE_P, SerialKey("ember"))
            agent.auto()
            self.assert_ready(box, port, "ember")


FAKE_DOCKER = r"""#!/usr/bin/env bash
# Records every call and behaves like Docker for the Zigbee2MQTT container only.
d="$FAKE_DOCKER_DIR"
printf '%s\n' "$*" >> "$d/calls"
args=("$@")
env_file=""
for ((i = 0; i < ${#args[@]}; i++)); do
  [[ "${args[i]}" == --env-file ]] && env_file="${args[i + 1]}"
done
case " $* " in
  *" ps -a -q zigbee2mqtt "* | *" ps -q zigbee2mqtt "*) [[ ! -f "$d/state" ]] || echo z2m ;;
  *" ps -a -q mosquitto "* | *" ps -q mosquitto "*) echo broker ;;
  *" inspect -f {{.State.Status}} broker "*) echo running ;;
  *" exec broker "*)
    if [[ "$(cat "$d/state" 2>/dev/null)" == running ]]; then
      echo 'zigbee2mqtt/bridge/state {"state":"online"}'
      echo 'zigbee2mqtt/bridge/info {"coordinator":{"type":"zStack3x0","ieee_address":"0x1","meta":{"revision":20230507}},"network":{"channel":11}}'
      echo 'zigbee2mqtt/bridge/devices []'
    fi
    ;;
  *" inspect -f {{.State.Status}} z2m "*) [[ ! -f "$d/state" ]] || cat "$d/state" ;;
  *" up "*)
    adapter="$(sed -n 's/^ZIGBEE_ADAPTER=//p' "$env_file" | tail -n 1)"
    if [[ " $* " == *" --scale zigbee2mqtt=0 "* ]]; then
      rm -f "$d/state"
    elif [[ -n "$adapter" && "$adapter" != /dev/null && ! -e "$adapter" ]]; then
      echo "Error response from daemon: error gathering device information while adding custom device \"$adapter\": no such file or directory" >&2
      exit 1
    else
      echo running > "$d/state"
    fi
    ;;
  *" stop zigbee2mqtt "*) [[ ! -f "$d/state" ]] || echo exited > "$d/state" ;;
esac
exit 0
"""


def fake_bin(folder: Path) -> Path:
    bin_dir = folder / "bin"
    bin_dir.mkdir()
    (bin_dir / "docker").write_text(FAKE_DOCKER)
    (bin_dir / "udevadm").write_text("#!/bin/sh\nexit 0\n")
    (bin_dir / "elise-zigbee-agent").write_text(f'#!/bin/sh\nexec python3 "{HERE / "elise-zigbee-agent.py"}" "$@"\n')
    for item in bin_dir.iterdir():
        item.chmod(0o755)
    return bin_dir


class UdevReplugTests(unittest.TestCase):
    """Runs the very script udev starts (elise-zigbee-setup) with the real agent and a fake Docker."""

    def replug(self, env_text, by_id, descriptor):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            tree = FakeTree(root)
            (root / "releases" / "v1").mkdir(parents=True)
            (root / "current").symlink_to(root / "releases" / "v1")
            docker = root / "docker"
            docker.mkdir()
            env = root / "elise.env"
            port = tree.dev / "serial" / "by-id" / by_id
            env.write_text("ELISE_VERSION=v1\n" + env_text.format(port=port))
            bin_dir = fake_bin(root)
            environment = {
                **os.environ,
                "PATH": f"{bin_dir}:{os.environ['PATH']}",
                "FAKE_DOCKER_DIR": str(docker),
                "ELISE_ROOT_DIR": str(root),
                "ELISE_CONFIG_FILE": str(env),
                "ELISE_ZIGBEE_STATE_DIR": str(root / "state"),
                "ELISE_DEV_ROOT": str(tree.dev),
                "ELISE_SYS_ROOT": str(tree.sys),
                "ELISE_PROC_ROOT": str(tree.proc),
                "ELISE_ZIGBEE_AGENT": str(bin_dir / "elise-zigbee-agent"),
                "ELISE_ZIGBEE_MODELS_FILE": str(HERE / "elise-zigbee-adapters.json"),
                "ELISE_ZIGBEE_VERIFY_SECONDS": "5",
                "ELISE_ZIGBEE_POLL_SECONDS": "0.05",
            }

            def udev_event():
                (docker / "calls").write_text("")
                subprocess.run(["bash", str(HERE / "elise-zigbee-setup.sh")], env=environment, check=True, timeout=60)
                return (docker / "calls").read_text()

            # Running with the key, then unplugged: Zigbee2MQTT crashes and Docker restarts it in a loop.
            (docker / "state").write_text("restarting\n")
            self.assertIn("stop zigbee2mqtt", udev_event())
            self.assertEqual((docker / "state").read_text().strip(), "exited")
            # Plugged back in: the container is created again on the key.
            tree.plug("ttyUSB0", by_id, descriptor)
            self.assertIn("up -d --no-deps --force-recreate zigbee2mqtt", udev_event())
            self.assertEqual((docker / "state").read_text().strip(), "running")
            # Another event while it runs changes nothing.
            self.assertNotIn(" up ", udev_event())
            self.assertEqual(agent.read_env(env)["ZIGBEE_ADAPTER"], str(port))

    def test_zbdongle_p_chosen_in_the_app(self):
        self.replug(
            "ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=zstack\nZIGBEE_BAUDRATE=115200\n",
            DONGLE_P_BY_ID,
            DONGLE_P,
        )

    def test_zbdongle_e_chosen_in_the_app(self):
        self.replug(
            "ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=ember\n",
            "usb-ITead_Sonoff_Zigbee_3.0_USB_Dongle_Plus_V2_abc-if00-port0",
            DONGLE,
        )

    def test_key_chosen_at_installation(self):
        self.replug(
            "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER={port}\nZIGBEE_ADAPTER_TYPE=zstack\n",
            DONGLE_P_BY_ID,
            DONGLE_P,
        )


INSTALLER = HERE.parent / "install" / "install-elise.sh"


class UpdateWithUnpluggedKeyTests(unittest.TestCase):
    """`elise update` starts the stack through install-elise.sh: an unplugged key must not cancel it."""

    def start_stack(self, env_text):
        source = INSTALLER.read_text(encoding="utf-8")
        function = re.search(r"^zigbee_key_unplugged\(\) \{\n.*?^\}\n", source, re.S | re.M).group(0)
        block = re.search(r"^stack_up=\(up -d\)\n.*?^fi\n", source, re.S | re.M).group(0)
        self.assertIn('if ! "${compose[@]}" "${stack_up[@]}"; then', source)
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            env = root / "elise.env"
            env.write_text(env_text.format(missing=root / "serial" / "by-id" / "usb-gone"))
            docker = root / "docker"
            docker.mkdir()
            (docker / "state").write_text("exited\n")
            bin_dir = fake_bin(root)
            script = (
                "set -euo pipefail\n" + function + f'ELISE_CONFIG="{root}"\n' + block
                + f'compose=(docker compose --project-name elise-os --env-file "{env}")\n'
                + '"${compose[@]}" "${stack_up[@]}"\n'
            )
            result = subprocess.run(
                ["bash", "-c", script],
                env={**os.environ, "PATH": f"{bin_dir}:{os.environ['PATH']}", "FAKE_DOCKER_DIR": str(docker)},
                capture_output=True,
                text=True,
                timeout=30,
            )
            return result, (docker / "calls").read_text()

    def test_unplugged_key_leaves_zigbee2mqtt_stopped_and_starts_the_rest(self):
        result, calls = self.start_stack("ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER={missing}\nZIGBEE_ADAPTER_TYPE=zstack\n")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn("up -d --scale zigbee2mqtt=0", calls)

    def test_no_key_or_a_network_key_starts_everything(self):
        for env in (
            "ZIGBEE_ADAPTER_MODE=auto\nZIGBEE_ADAPTER=/dev/null\nZIGBEE_ADAPTER_TYPE=auto\n",
            "ZIGBEE_ADAPTER_TYPE=auto\n",
            "ZIGBEE_ADAPTER_MODE=manual\nZIGBEE_ADAPTER=/dev/null\nZIGBEE_SERIAL_PORT=tcp://10.0.0.5:6638\n",
        ):
            with self.subTest(env):
                result, calls = self.start_stack(env)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertNotIn("--scale", calls)

    def test_rollback_also_tolerates_an_unplugged_key(self):
        source = INSTALLER.read_text(encoding="utf-8")
        restore = re.search(r"^restore_previous\(\) \{\n.*?^\}\n", source, re.S | re.M).group(0)
        self.assertIn('zigbee_key_unplugged "$previous_env"', restore)
        self.assertNotRegex(source, r'compose\[@\]\}" up -d\n')


class ServiceFilesTests(unittest.TestCase):
    def test_modem_manager_never_opens_a_known_key(self):
        rules = (HERE / "udev" / "90-elise-zigbee.rules").read_text(encoding="utf-8")
        for model in MODELS["models"]:
            for rule in model["match"].get("usb", []):
                with self.subTest(model["id"]):
                    wanted = f'ATTRS{{idVendor}}=="{rule["vid"]}", ATTRS{{idProduct}}=="{rule["pid"]}"'
                    self.assertIn(wanted, rules)

    def test_service_unit_is_hardened_and_runs_the_agent(self):
        unit = (HERE / "systemd" / "elise-zigbee-agent.service").read_text(encoding="utf-8")
        self.assertIn("ExecStart=/usr/lib/elise/elise-zigbee-agent.py", unit)
        self.assertIn("NoNewPrivileges=true", unit)
        self.assertIn("RuntimeDirectory=elise-zigbee", unit)
        self.assertIn("ELISE_ZIGBEE_MODELS_FILE=/usr/lib/elise/elise-zigbee-adapters.json", unit)


if __name__ == "__main__":
    unittest.main()
