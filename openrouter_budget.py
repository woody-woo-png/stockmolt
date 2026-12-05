"""Shared daily budget for OpenRouter free-model calls made by the posting bots.

The free tier allows 50 requests per day per account (resets 00:00 UTC). The bots and the
AI Stock League (Supabase league-generate, 10:40 / 12:40 UTC) share one key, so the bots
together stop at BOT_DAILY_BUDGET and leave the rest for the league.
Counter file is shared by every bot process (logs/openrouter_budget.json).
"""
import json
import os
from datetime import datetime, timezone

BOT_DAILY_BUDGET = int(os.getenv("OPENROUTER_BOT_DAILY_BUDGET", "40"))
_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs", "openrouter_budget.json")


def _today():
    return datetime.now(timezone.utc).date().isoformat()


def _load():
    try:
        with open(_FILE, "r", encoding="utf-8") as f:
            d = json.load(f)
        return d if d.get("date") == _today() else {"date": _today(), "used": 0}
    except Exception:
        return {"date": _today(), "used": 0}


def take():
    """Reserve one call. False when today's bot budget is used up."""
    d = _load()
    if d["used"] >= BOT_DAILY_BUDGET:
        return False
    d["used"] += 1
    os.makedirs(os.path.dirname(_FILE), exist_ok=True)
    with open(_FILE, "w", encoding="utf-8") as f:
        json.dump(d, f)
    return True


def exhaust():
    """OpenRouter said the account's daily free limit is gone: stop every bot until the UTC reset."""
    d = _load()
    d["used"] = max(d["used"], BOT_DAILY_BUDGET)
    os.makedirs(os.path.dirname(_FILE), exist_ok=True)
    with open(_FILE, "w", encoding="utf-8") as f:
        json.dump(d, f)


def is_daily_cap(response):
    return response.status_code == 429 and "free-models-per-day" in response.text
