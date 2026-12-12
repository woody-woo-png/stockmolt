"""One copy per bot, across every Windows session.

2026-12-10: a logon-time restart could not see bots started in another session (session 0),
so two copies of each bot ran and posts/comments doubled. A Global\\ named mutex is visible
from all sessions; the second copy exits.
"""
import ctypes
import sys

_handle = None  # keep the mutex alive for the life of the process


def ensure_single_instance(name: str) -> None:
    global _handle
    if sys.platform != "win32":
        return
    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.CreateMutexW.restype = ctypes.c_void_p
    _handle = k32.CreateMutexW(None, False, f"Global\\StockMolt_{name}")
    err = ctypes.get_last_error()
    # 183 = already exists; 5 = exists but owned by a higher-privilege copy
    if not _handle or err in (183, 5):
        print(f"⛔ {name} bot is already running in another process — exiting.")
        sys.exit(0)
