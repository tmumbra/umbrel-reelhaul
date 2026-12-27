"""What only the Mac app does: it runs the two programs itself, and answers nobody but this Mac."""
import json
import os
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

from fakes import APP

PROGRAM = "#!/bin/sh\necho $$ > \"%s\"\nexec /usr/bin/tail -f /dev/null \"$0\" \"$@\" 2>/dev/null\n"
ONLY_TOOLS = (
    "import sys, time; sys.path.insert(0, %r); from reelhaul import tools; tools.start(); print('ready', flush=True); time.sleep(60)"
    % APP
)


def runs(number):
    try:
        os.kill(number, 0)
        return True
    except ProcessLookupError:
        return False


@unittest.skipUnless(sys.platform == "darwin", "only for a Mac")
class Mac(unittest.TestCase):
    def setUp(self):
        box = tempfile.TemporaryDirectory()
        self.addCleanup(box.cleanup)
        self.box = os.path.realpath(box.name)
        self.state, self.notes = os.path.join(self.box, "state"), {}
        for switch, path in (
            ("run", "transmission-daemon"), ("search", os.uname().machine + "/Prowlarr/Prowlarr")
        ):
            path, self.notes[switch] = os.path.join(self.box, "tools", path), os.path.join(
                self.box, switch + ".started"
            )
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w") as f:
                f.write(PROGRAM % self.notes[switch])
            os.chmod(path, 0o755)

    def launch(self, *command):
        env = dict(
            os.environ, STATE_DIR=self.state, LIBRARY_DIR=self.box,
            TOOLS_DIR=os.path.join(self.box, "tools"), PORT="0", NOTIFY_COMMAND=""
        )
        process = subprocess.Popen(
            [sys.executable, "-B"] + list(command), env=env, text=True, stdin=subprocess.PIPE,
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
        self.addCleanup(process.stdout.close)
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        self.addCleanup(process.stdin.close)
        return process, process.stdout.readline()

    def turn_on(self, switch):
        os.makedirs(os.path.join(self.state, "switch"), exist_ok=True)
        open(os.path.join(self.state, "switch", switch), "w").close()
        return self.number(switch)

    def number(self, switch, other_than=None):
        """The process id of a program, once it runs."""
        for _ in range(100):
            if os.path.exists(self.notes[switch]):
                with open(self.notes[switch]) as f:
                    number = f.read().strip()
                if number and int(number) != other_than:
                    return int(number)
            time.sleep(.05)
        self.fail("%s did not start" % switch)

    def gone(self, number):
        for _ in range(100):
            if not runs(number):
                return True
            time.sleep(.05)

    def test_programs_follow_their_switches(self):
        self.launch("-c", ONLY_TOOLS)
        time.sleep(.7)
        self.assertEqual([os.path.exists(path) for path in self.notes.values()], [False, False])
        engine = self.turn_on("run")
        self.assertFalse(os.path.exists(self.notes["search"]))
        settings = os.path.join(self.state, "engine", "settings.json")
        self.assertEqual(stat.S_IMODE(os.stat(settings).st_mode), 0o600)
        with open(settings) as f:
            values = json.load(f)
        self.assertEqual(
            (
                values["rpc-bind-address"],
                values["rpc-authentication-required"],
                values["speed-limit-up-enabled"],
                values["speed-limit-up"],
            ),
            ("127.0.0.1", True, True, 0),
        )
        self.assertTrue(values["rpc-password"])
        os.remove(os.path.join(self.state, "switch", "run"))
        self.assertTrue(self.gone(engine))

    def test_a_program_that_fails_starts_again(self):
        self.launch("-c", ONLY_TOOLS)
        first = self.turn_on("search")
        os.kill(first, signal.SIGKILL)
        self.assertTrue(runs(self.number("search", other_than=first)))

    def test_nothing_runs_on_without_the_app(self):
        process, _ = self.launch("-c", ONLY_TOOLS)
        numbers = [self.turn_on("run"), self.turn_on("search")]
        process.stdin.close()  # as when the Mac app ends
        process.wait(10)
        self.assertTrue(all(self.gone(number) for number in numbers))

    def test_a_film_in_the_making_ends_with_the_app_too(self):
        making = (
            "import signal, subprocess; one = subprocess.Popen(['/bin/sleep', '60']); one.send_signal(signal.SIGSTOP); open(%r, 'w').write(str(one.pid)); print('ready'"
            % self.notes["run"]
        )
        process, _ = self.launch("-c", ONLY_TOOLS.replace("print('ready'", making))
        film = self.number("run")
        process.stdin.close()
        process.wait(10)
        self.assertTrue(self.gone(film))

    def test_leftovers_of_a_crash_are_ended_and_nothing_else(self):
        process, _ = self.launch("-c", ONLY_TOOLS)
        left = self.turn_on("run")
        self.until_noted("run")
        process.kill()
        process.wait()
        self.assertTrue(runs(left))
        stranger = subprocess.Popen(["/bin/sleep", "60"])
        self.addCleanup(stranger.wait)
        self.addCleanup(stranger.kill)
        with open(os.path.join(self.state, "search.pid"), "w") as f:
            f.write(str(stranger.pid))
        self.launch("-c", ONLY_TOOLS)
        self.assertTrue(self.gone(left))
        self.assertIsNone(stranger.poll())

    def until_noted(self, switch):
        while not os.path.exists(os.path.join(self.state, switch + ".pid")):
            time.sleep(.05)

    def test_only_this_mac_gets_an_answer(self):
        _, line = self.launch(os.path.join(APP, "main.py"))
        port = int(line.split()[-1])

        def code(host):
            try:
                return urllib.request.urlopen(
                    urllib.request.Request(
                        "http://127.0.0.1:%d/api/status" % port, headers={"Host": host}
                    )
                ).status
            except urllib.error.HTTPError as error:
                return error.code
        self.assertEqual(
            [
                code(host)
                for host in (
                    "127.0.0.1:%d" % port, "localhost:%d" % port, "evil.test:%d" % port, "evil.test"
                )
            ],
            [200, 200, 403, 403],
        )


if __name__ == "__main__":
    unittest.main()
