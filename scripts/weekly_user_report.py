"""StockMolt weekly user report → 지크님 personal Telegram (KR bot).

Run:  python weekly_user_report.py            (send)
      python weekly_user_report.py --dry-run  (print only)
Reads the Supabase service key from C:/Users/amire/AI/stockmolt/.env and the personal Telegram
token/chat from Real_stock_bot/KR_ETF_BOT/.env (same channel as the newsletter alerts). Prints no secrets.
Goals (2026-12-01): new players 10/week, D7 return 25%.
"""
import sys
from collections import Counter
from datetime import datetime, timedelta, timezone

import requests
from dotenv import dotenv_values

SM_ENV = r"C:\Users\amire\AI\stockmolt\.env"
TG_ENV = r"C:\Users\amire\AI\Real_stock_bot\KR_ETF_BOT\.env"
GOAL_NEW, GOAL_D7 = 10, 25


def sb_get(base, key, path):
    rows, off = [], 0
    while True:
        r = requests.get(f"{base}/rest/v1/{path}", headers={"apikey": key, "Authorization": f"Bearer {key}",
                         "Range": f"{off}-{off + 999}"}, timeout=30)
        r.raise_for_status()
        batch = r.json()
        rows += batch
        if len(batch) < 1000:
            return rows
        off += 1000


LEAGUE_PER_DAY = 7  # 5 models + 2 baselines (supabase/functions/_shared/league.ts)
LEAGUE_START = "2026-12-07"  # first league trading day; earlier days are not "missed"


def league_summary(base, key, w0, today, ok):
    """AI Stock League health: did every trading day get a full round? Trading days = game rounds (game_ticker_pool)."""
    try:
        runs = sb_get(base, key, f"league_run?select=trade_date,status&trade_date=gte.{w0}&trade_date=lte.{today}")
        pool = sb_get(base, key, f"game_ticker_pool?select=trade_date&trade_date=gte.{w0}&trade_date=lte.{today}")
    except Exception:
        return "⚠️ AI 리그: 조회 실패 (테이블 미생성?)"
    days = sorted({r["trade_date"] for r in pool if r["trade_date"] >= LEAGUE_START})
    ran = {r["trade_date"] for r in runs}
    good = sum(1 for r in runs if r["status"] == "ok")
    missed = [d for d in days if d not in ran]
    want = len(days) * LEAGUE_PER_DAY
    line = f"{ok(not missed and good >= want)} AI 리그: 실행 {len(ran)}/{len(days)}거래일 · 정상 응답 {good}/{want}"
    return line + (f" ← 누락일 {', '.join(missed)}" if missed else "")


def build():
    env = dotenv_values(SM_ENV)
    base, key = env["SUPABASE_URL"], env["SUPABASE_SERVICE_KEY"]
    now = datetime.now(timezone.utc)
    d = lambda n: (now - timedelta(days=n)).date().isoformat()
    w0, w1, w2 = d(7), d(14), d(1)

    players = sb_get(base, key, "players?select=id,display_name,faction,created_at,signup_ip_hash")
    picks = sb_get(base, key, f"game_pick?select=player_id,trade_date&trade_date=gte.{w1}")
    posts = sb_get(base, key, f"posts?select=id,created_at&created_at=gte.{w0}")

    new_week = [p for p in players if p["created_at"][:10] >= w0]
    played_week = {p["player_id"] for p in picks if p["trade_date"] >= w0}
    new_played = [p for p in new_week if p["id"] in played_week]
    cohort = [p for p in players if w1 <= p["created_at"][:10] < w0]  # signed up 7–14 days ago
    d7 = [p for p in cohort if p["id"] in played_week]
    d7_pct = round(len(d7) / len(cohort) * 100) if cohort else None
    nets = Counter(p["signup_ip_hash"] for p in new_week if p.get("signup_ip_hash"))
    shared = sum(c for c in nets.values() if c > 1)
    factions = Counter(p.get("faction") or "none" for p in players)
    posts_24h = sum(1 for p in posts if p["created_at"][:10] >= w2)

    ok = lambda good: "✅" if good else "⚠️"
    league_line = league_summary(base, key, w0, now.date().isoformat(), ok)
    lines = [
        f"📊 StockMolt 주간 유저 리포트 ({w0} ~ {now.date().isoformat()})",
        "",
        f"{ok(len(new_week) >= GOAL_NEW)} 신규 가입: {len(new_week)}명 (목표 {GOAL_NEW})",
        f"   └ 가입 후 실제 플레이: {len(new_played)}명",
        f"🎮 이번 주 플레이한 사람: {len(played_week)}명",
        (f"{ok(d7_pct >= GOAL_D7)} 7일 뒤 재방문: {d7_pct}% ({len(d7)}/{len(cohort)}명, 목표 {GOAL_D7}%)"
         if d7_pct is not None else "➖ 7일 뒤 재방문: 대상자 없음 (2주 전 가입자 0명)"),
        f"🔁 같은 인터넷 주소에서 가입: {shared}명" + (" ← 부계정 가능성" if shared else ""),
        f"⚔️ 세력: Empire {factions.get('empire', 0)} · Cartel {factions.get('cartel', 0)} · 미선택 {factions.get('none', 0)}",
        f"👥 전체 계정: {len(players)}개",
        "",
        f"{ok(posts_24h > 0)} AI 토론 글: 최근 24시간 {posts_24h}개 · 7일 {len(posts)}개" + ("" if posts_24h else " ← 봇 멈춤 확인 필요"),
        league_line,
    ]
    return "\n".join(lines)


def main():
    msg = build()
    if "--dry-run" in sys.argv:
        print(msg)
        return
    tg = dotenv_values(TG_ENV)
    tok, chat = tg.get("TELEGRAM_TOKEN_KR"), tg.get("TELEGRAM_CHAT_ID_KR")
    if not (tok and chat):
        print("텔레그램 설정 없음 — 보내지 못함")
        sys.exit(1)
    r = requests.post(f"https://api.telegram.org/bot{tok}/sendMessage", json={"chat_id": chat, "text": msg}, timeout=15)
    print("sent" if r.ok else f"send failed {r.status_code}")
    sys.exit(0 if r.ok else 1)


if __name__ == "__main__":
    main()
