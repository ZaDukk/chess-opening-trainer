"""Run with: python anki-addon/test_chess_breaks.py"""
import http.client
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "chess_breaks"))
from bank import Bank  # noqa: E402
from server import serve  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = os.path.join(folder.name, "state.json")
        self.now = 1000.0

    def bank(self, **over):
        return Bank(self.path, **{"cards_per_break": 3, "break_minutes": 5, "clock": lambda: self.now, **over})


class BankTest(Base):
    def test_cards_earn_a_break_that_runs_out(self):
        bank = self.bank()
        self.assertFalse(bank.start())
        self.assertEqual([bank.answer(9), bank.answer(1), bank.answer(9), bank.answer(9)], [False, False, False, True])
        self.assertTrue(bank.start())
        self.assertFalse(bank.start())
        self.assertEqual(bank.state(), {"cardsLeft": 3, "cardsPerBreak": 3, "breakMinutes": 5, "saved": 0, "secondsLeft": 300})
        self.now += 300
        self.assertEqual(bank.state()["secondsLeft"], 0)
        self.assertFalse(bank.start())

    def test_saved_breaks_are_capped(self):
        bank = self.bank()
        for _ in range(20):
            bank.answer(9)
        self.assertEqual(bank.state()["saved"], 2)
        self.assertEqual(bank.state()["cardsLeft"], 3)

    def test_restarting_keeps_everything_and_a_damaged_file_is_ignored(self):
        bank = self.bank()
        for _ in range(4):
            bank.answer(9)
        bank.start()
        self.assertEqual(self.bank().state(), bank.state())
        with open(self.path, "w") as f:
            f.write("{oops")
        self.assertEqual(self.bank().state()["cardsLeft"], 3)

    def test_moving_the_clock_never_gives_more_than_one_break(self):
        bank = self.bank()
        for _ in range(3):
            bank.answer(9)
        bank.start()
        self.now -= 9999
        self.assertEqual(bank.state()["secondsLeft"], 300)


class ServerTest(Base):
    def ask(self, method, path, origin="http://localhost:5173"):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        c.request(method, path, headers={"Origin": origin} if origin else {})
        r = c.getresponse()
        return r.status, r.getheader("Access-Control-Allow-Origin"), json.loads(r.read() or "null")

    def test_only_the_trainer_can_ask(self):
        bank = self.bank(cards_per_break=1)
        server = serve(bank, "http://localhost:5173/", 0)
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.port = server.server_address[1]
        bank.answer(9)
        for origin in ("https://example.com", None):
            self.assertEqual(self.ask("POST", "/start", origin)[:2], (403, None))
        self.assertEqual(self.ask("GET", "/state")[2]["saved"], 1)
        status, allowed, state = self.ask("POST", "/start")
        self.assertEqual((status, allowed, state["secondsLeft"]), (200, "http://localhost:5173", 300))
        self.assertEqual(self.ask("GET", "/other")[0], 404)


if __name__ == "__main__":
    unittest.main()
