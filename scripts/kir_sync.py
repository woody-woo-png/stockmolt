"""kir_sync.py — 키르 펀드 성적(%만)을 StockMolt Sector War로 보냄 (Admiral Kir).

- 읽기: 봇 전용 클론의 kir-fund-data 브랜치 snapshot.json (git show, 코드 pull 없음)
- 보내기: 세션별 ratio(펀드÷VOO), 누적 수익률 %, 보유 비중 % — 금액·계좌 정보는 보내지 않음
- 토큰: C:\\Users\\amire\\.stockmolt\\kir_sync_token (저장소 밖)
사용: python kir_sync.py [--dry-run]
"""
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

CLONE = Path(r"C:\Users\amire\AI\kir_fund_sync")
TOKEN_FILE = Path(r"C:\Users\amire\.stockmolt\kir_sync_token")
URL = "https://oyatbvqpilvbhqpiafwp.supabase.co/functions/v1/war-kir-sync"
ANON = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0"


def load_snapshot() -> dict:
    subprocess.run(["git", "-C", str(CLONE), "fetch", "-q", "origin", "kir-fund-data"], check=False, timeout=60)
    raw = subprocess.run(["git", "-C", str(CLONE), "show", "origin/kir-fund-data:snapshot.json"],
                         check=True, capture_output=True, timeout=30).stdout
    return json.loads(raw.decode("utf-8", errors="replace"))


def build_payload(snap: dict) -> dict:
    rows = []
    for h in snap.get("nav_history", [])[-60:]:
        nav, bench, contrib = h.get("nav"), h.get("bench"), h.get("contributed")
        if not nav or not bench or not contrib:
            continue
        rows.append({
            "session": h["session"],
            "ratio": round(nav / bench, 6),
            "fund_ret_pct": round((nav / contrib - 1) * 100, 2),
            "bench_ret_pct": round((bench / contrib - 1) * 100, 2),
        })
    nav = snap.get("nav_usd") or 0
    holdings = {}
    if nav:
        for sym, p in (snap.get("positions") or {}).items():
            px = p.get("last_price") or p.get("avg_cost") or 0
            w = p.get("qty", 0) * px / nav * 100
            if w > 0.05:
                holdings[sym] = round(w, 1)
        cash = snap.get("cash_usd") or 0
        if cash / nav * 100 > 0.05:
            holdings["CASH"] = round(cash / nav * 100, 1)
    return {"rows": rows, "holdings": holdings}


def main() -> int:
    payload = build_payload(load_snapshot())
    if "--dry-run" in sys.argv:
        print(json.dumps({"rows": payload["rows"][-5:], "row_count": len(payload["rows"]), "holdings": payload["holdings"]}, indent=1))
        return 0
    token = TOKEN_FILE.read_text(encoding="utf-8").strip()
    body = json.dumps({"token": token, **payload}).encode("utf-8")
    req = urllib.request.Request(URL, data=body, method="POST", headers={
        "Content-Type": "application/json", "apikey": ANON, "Authorization": "Bearer " + ANON})
    with urllib.request.urlopen(req, timeout=60) as r:
        print(r.read().decode("utf-8"))
    return 0


if __name__ == "__main__":
    sys.exit(main())
