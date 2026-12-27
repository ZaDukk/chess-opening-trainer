"""Chess Breaks: earn time on the opening trainer by answering cards."""
import os
import webbrowser

from aqt import gui_hooks, mw
from aqt.qt import QAction, QTimer
from aqt.utils import showWarning, tooltip

from .bank import Bank
from .server import serve

PORT = 8777
_here = os.path.dirname(__file__)
_config = mw.addonManager.getConfig(__name__) or {}
_url = _config.get("trainer_url", "http://localhost:5173/")
_files = os.path.join(_here, "user_files")  # Anki keeps this folder when the add-on is updated
os.makedirs(_files, exist_ok=True)

bank = Bank(
    os.path.join(_files, "state.json"),
    _config.get("cards_per_break", 20),
    _config.get("break_minutes", 5),
    _config.get("min_seconds_per_card", 3),
    _config.get("max_saved_breaks", 2),
)


def _start_break():
    if bank.state()["secondsLeft"] <= 0 and not bank.start():
        tooltip(f"{bank.state()['cardsLeft']} more cards to earn a chess break.")
        return
    webbrowser.open(_url)


def _on_answer(_reviewer, card, _ease):
    if bank.answer(card.time_taken(capped=False) / 1000):
        tooltip("Chess break earned! Press Ctrl+Shift+B to take it, or keep going and save it.", period=6000)


_was_on_break = False


def _tick():
    """Brings Anki back to the front when a break runs out."""
    global _was_on_break
    state = bank.state()
    on_break = state["secondsLeft"] > 0
    if _was_on_break and not on_break:
        mw.showNormal() if mw.isMinimized() else mw.show()
        mw.raise_()
        mw.activateWindow()
        mw.app.alert(mw)
        tooltip(f"Break over. {state['cardsLeft']} cards to the next one.", period=6000)
    _was_on_break = on_break
    if on_break:
        _action.setText(f"Chess break ({int(state['secondsLeft'] // 60)}:{int(state['secondsLeft'] % 60):02d} left)")
    elif state["saved"]:
        _action.setText(f"Take a chess break ({state['saved']} saved)")
    else:
        _action.setText(f"Chess break ({state['cardsLeft']} cards to go)")


_action = QAction("Chess break", mw)
_action.setShortcut("Ctrl+Shift+B")
_action.triggered.connect(lambda *_: _start_break())
mw.form.menuTools.addAction(_action)
gui_hooks.reviewer_did_answer_card.append(_on_answer)
_timer = QTimer(mw)
_timer.timeout.connect(_tick)
_timer.start(1000)

try:
    _server = serve(bank, _url, PORT)
except OSError as error:
    _problem = str(error)
    gui_hooks.main_window_did_init.append(
        lambda: showWarning(f"Chess Breaks can't talk to the trainer: port {PORT} is in use.\n\n{_problem}")
    )
