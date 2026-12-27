"""Counts cards and hands out breaks. No Anki code here, so it can be tested alone."""
import json
import threading
import time


class Bank:
    def __init__(self, path, cards_per_break=20, break_minutes=5, min_seconds=3, max_saved=2, clock=time.time):
        self.path = path
        self.cards_per_break = max(1, int(cards_per_break))
        self.break_seconds = max(10, int(float(break_minutes) * 60))
        self.min_seconds = float(min_seconds)
        self.max_saved = max(1, int(max_saved))
        self.clock = clock
        self.lock = threading.Lock()
        self.cards = 0
        self.saved = 0
        self.until = 0.0
        self._load()

    def _load(self):
        try:
            with open(self.path, encoding="utf-8") as f:
                data = json.load(f)
            self.cards = min(max(0, int(data["cards"])), self.cards_per_break - 1)
            self.saved = min(max(0, int(data["saved"])), self.max_saved)
            self.until = float(data["until"])
        except (OSError, ValueError, KeyError, TypeError):
            pass  # first run, or a damaged file: start from nothing

    def _save(self):
        try:
            with open(self.path, "w", encoding="utf-8") as f:
                json.dump({"cards": self.cards, "saved": self.saved, "until": self.until}, f)
        except OSError:
            pass  # only a restart would lose the count

    def _left(self):
        # Never more than one break, even if the computer's clock is moved.
        return max(0.0, min(self.until - self.clock(), self.break_seconds))

    def answer(self, seconds):
        """Count one answered card. True when it earns a break."""
        with self.lock:
            if seconds < self.min_seconds or self.saved >= self.max_saved:
                return False
            self.cards += 1
            earned = self.cards >= self.cards_per_break
            if earned:
                self.cards = 0
                self.saved += 1
            self._save()
            return earned

    def start(self):
        """Spend a saved break. False when there is none, or one is already running."""
        with self.lock:
            if self.saved < 1 or self._left() > 0:
                return False
            self.saved -= 1
            self.until = self.clock() + self.break_seconds
            self._save()
            return True

    def state(self):
        with self.lock:
            return {
                "cardsLeft": self.cards_per_break - self.cards,
                "cardsPerBreak": self.cards_per_break,
                "breakMinutes": round(self.break_seconds / 60, 1),
                "saved": self.saved,
                "secondsLeft": round(self._left(), 1),
            }
