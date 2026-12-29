"""Unit checks for private Serve operations without contacting Tailscale."""

import importlib.util
import pathlib
import threading
import time
import unittest
from unittest.mock import patch

AGENT = pathlib.Path(__file__).with_name("remote-access-agent.py")
spec = importlib.util.spec_from_file_location("elise_remote_access_agent", AGENT)
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)


class FakeServe:
    """`tailscale serve`: says something, then ends or waits for the family's agreement."""

    def __init__(self, lines, returncode):
        self.lines, self.returncode, self.ended = lines, returncode, threading.Event()
        if returncode is not None:
            self.ended.set()

    @property
    def stdout(self):
        yield from (f"{line}\n" for line in self.lines)
        self.ended.wait(5)

    def finish(self, returncode):
        self.returncode = returncode
        self.ended.set()

    def poll(self):
        return self.returncode

    def wait(self):
        self.ended.wait(5)
        return self.returncode

    def terminate(self):
        self.finish(-15)


class TailscaleAnswers:
    def __init__(self, enabled):
        self.enabled = enabled

    def __call__(self, *args):
        if "serve" in args:
            return {"Web": {"elise.example.ts.net:8443": {}}} if self.enabled else {}
        return {"BackendState": "Running", "Self": {"DNSName": "elise.example.ts.net."}}


class RemoteAccessAgentTests(unittest.TestCase):
    def setUp(self):
        # Never reach the Tailscale of the computer that runs these tests.
        for name in ("run", "Popen"):
            guard = patch.object(agent.subprocess, name, side_effect=AssertionError("real command"))
            guard.start()
            self.addCleanup(guard.stop)
        self.addCleanup(agent.stop_serve_request)

    def tailscale(self, enabled):
        return TailscaleAnswers(enabled)

    def wait_until(self, condition):
        deadline = time.monotonic() + 5
        while not condition():
            self.assertLess(time.monotonic(), deadline, "the expected state never came")
            time.sleep(0.01)

    def test_reports_all_connection_states(self):
        node = {"DNSName": "elise.example.ts.net.", "HostName": "elise"}
        cases = (
            ("NeedsLogin", {}, False, "SIGNED_OUT"),
            ("Running", {}, False, "CONFIGURING"),
            ("Running", {"Web": {"elise.example.ts.net:8443": {}}}, False, "DEGRADED"),
            ("Running", {"Web": {"elise.example.ts.net:8443": {}}}, True, "READY"),
        )
        for backend, serve, webrtc, expected in cases:
            with self.subTest(state=expected), patch.object(
                agent, "command_json", side_effect=[{"BackendState": backend, "Self": node}, serve]
            ), patch.object(agent, "webrtc_available", return_value=webrtc):
                self.assertEqual(agent.status()["state"], expected)

        with patch.object(agent, "command_json", side_effect=FileNotFoundError):
            self.assertEqual(agent.status()["state"], "UNAVAILABLE")

        with patch.object(
            agent, "command_json", return_value={"BackendState": "NeedsLogin", "Self": node}
        ), patch.object(agent, "AUTH_PROCESS") as process:
            process.poll.return_value = None
            self.assertEqual(agent.status()["state"], "AUTHORIZING")

    def test_detects_only_private_8443_serve(self):
        self.assertFalse(agent.serve_is_enabled({"TCP": {"443": {"HTTPS": True}}}))
        self.assertTrue(agent.serve_is_enabled({"Web": {"home.ts.net:8443": {}}}))

    def test_enable_does_not_modify_existing_443(self):
        with (
            patch.object(agent, "command_json", side_effect=self.tailscale(enabled=True)),
            patch.object(agent.subprocess, "Popen", return_value=FakeServe([], 0)) as command,
            patch.object(agent, "webrtc_available", return_value=True),
            patch.object(agent, "configure_webrtc") as webrtc,
        ):
            agent.enable()
            self.wait_until(lambda: agent.status()["state"] == "READY")
        self.assertEqual(
            command.call_args.args[0],
            ["tailscale", "serve", "--bg", "--yes", "--https=8443", "http://127.0.0.1:18080"],
        )
        webrtc.assert_called_once_with("elise.example.ts.net")

    def test_new_account_gets_the_link_that_allows_https_then_finishes_alone(self):
        link = "https://login.tailscale.com/f/serve?node=abc"
        serve = FakeServe(["Serve is not enabled on your tailnet.", "To enable, visit:", f"  {link}"], None)
        answers = self.tailscale(enabled=False)
        with (
            patch.object(agent, "command_json", side_effect=answers),
            patch.object(agent.subprocess, "Popen", return_value=serve),
            patch.object(agent, "webrtc_available", return_value=True),
            patch.object(agent, "configure_webrtc") as webrtc,
        ):
            waiting = agent.enable()
            self.assertEqual(waiting["state"], "CONFIGURING")
            self.assertEqual(waiting["authUrl"], link)
            webrtc.assert_not_called()

            # The family accepts on the Tailscale page: nothing else to press in Élise.
            answers.enabled = True
            serve.finish(0)
            self.wait_until(lambda: agent.status()["state"] == "READY")
            self.assertIsNone(agent.status()["authUrl"])
        webrtc.assert_called_once_with("elise.example.ts.net")

    def test_answers_while_the_camera_service_restarts(self):
        restarted = threading.Event()
        with (
            patch.object(agent, "command_json", side_effect=self.tailscale(enabled=True)),
            patch.object(agent.subprocess, "Popen", return_value=FakeServe([], 0)),
            patch.object(agent, "webrtc_available", return_value=False),
            patch.object(agent, "configure_webrtc", side_effect=lambda _name: restarted.wait(5)),
        ):
            # CONFIGURING is the state that the dashboard and the app keep refreshing.
            self.assertEqual(agent.enable()["state"], "CONFIGURING")
            restarted.set()
            self.wait_until(lambda: agent.status()["state"] == "DEGRADED")

    def test_a_refusal_is_told_in_plain_words(self):
        with (
            patch.object(agent, "command_json", side_effect=self.tailscale(enabled=False)),
            patch.object(agent.subprocess, "Popen", return_value=FakeServe(["Access denied"], 1)),
            patch.object(agent, "webrtc_available", return_value=True),
            patch("builtins.print"),
        ):
            with self.assertRaisesRegex(RuntimeError, "Tailscale a refusé"):
                agent.enable()

    def test_disable_affects_only_elise_port(self):
        completed = type("Completed", (), {"returncode": 0, "stderr": "", "stdout": ""})()
        with patch.object(agent, "run", return_value=completed) as command, patch.object(
            agent, "status", return_value={"state": "CONFIGURING"}
        ):
            agent.disable()
        command.assert_called_once_with("tailscale", "serve", "--https=8443", "off")


if __name__ == "__main__":
    unittest.main()
