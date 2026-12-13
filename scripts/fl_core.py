"""AI 펀드 리그 채점 — 순수 계산 (네트워크·DB 없음).

규칙 (docs/superpowers/specs/2026-12-13-ai-fund-league-design.md §4)
- 보고 시각 다음의 첫 미국 장 마감 종가에 목표 비중으로 리밸런싱. 같은 종가 전 보고가 여러 개면 마지막 것.
- 보고 사이에는 매수 후 보유(가격 따라 비중이 흘러감). 비중 합이 100 미만이면 나머지는 현금(수익 0).
- 리밸런싱 수수료 = FEE_RATE × Σ|목표 비중 − 현재 비중| × NAV.
- 종가가 한 번도 없는 종목 = 현금 취급 + flags. 하루 종가가 빠지면 마지막 가격 유지.
- 시작 NAV 100, 같은 종가에서 기준 지수(미국 VOO / 한국 KODEX 200 069500)도 100.
- 시장은 포트폴리오마다 하나 (us | kr). 장 마감 시각·기준 지수가 시장별로 다르다.
"""
from datetime import date, datetime, time
from zoneinfo import ZoneInfo

FEE_RATE = 0.0025
BENCH = "VOO"
NY = ZoneInfo("America/New_York")
SEOUL = ZoneInfo("Asia/Seoul")
UTC = ZoneInfo("UTC")
# 시장별: 기준 지수, 장 마감(현지 시각), 시간대
MARKETS = {
    "us": {"bench": "VOO", "close": time(16, 0), "tz": NY},
    "kr": {"bench": "069500", "close": time(15, 30), "tz": SEOUL},
}


def close_dt_utc(d: date, market: str = "us") -> datetime:
    m = MARKETS[market]
    return datetime.combine(d, m["close"], tzinfo=m["tz"]).astimezone(UTC)


def _effective_targets(reports, days, market="us"):
    """{거래일: (보고 index, {sym: 비중 0~1})} — 각 종가에 반영될 마지막 보고."""
    out = {}
    for idx, r in sorted(enumerate(reports), key=lambda x: x[1]["received_at"]):
        for d in days:
            if close_dt_utc(d, market) > r["received_at"]:
                out[d] = (idx, {s.upper(): float(w) / 100 for s, w in r["positions"].items() if float(w) > 0})
                break
    return out


def score(reports, closes, bench=None, fee_rate=FEE_RATE, market="us"):
    bench = bench or MARKETS[market]["bench"]
    days = sorted(d for d, px in closes.items() if bench in px)
    targets = _effective_targets(reports, days, market)
    known = {s for px in closes.values() for s in px}
    flags = {}
    for i, r in enumerate(reports):
        bad = sorted(s.upper() for s in r["positions"] if s.upper() not in known)
        if bad:
            flags[i] = bad
    if not targets:
        return {"start": None, "rows": [], "flags": flags}

    start = min(targets)
    units, last_px, cash = {}, {}, 100.0
    bench0 = closes[start][bench]
    rows, prev_nav = [], 100.0
    for d in days:
        if d < start:
            continue
        for s, p in closes[d].items():
            last_px[s] = p
        nav = cash + sum(u * last_px[s] for s, u in units.items())
        fee = 0.0
        if d in targets:
            _, tgt = targets[d]
            buyable = {s: w for s, w in tgt.items() if s in last_px}
            cur = {s: u * last_px[s] / nav for s, u in units.items()}
            turnover = sum(abs(buyable.get(s, 0) - cur.get(s, 0)) for s in set(buyable) | set(cur))
            fee = fee_rate * turnover * nav
            nav_after = nav - fee
            units = {s: w * nav_after / last_px[s] for s, w in buyable.items()}
            cash = nav_after - sum(w * nav_after for w in buyable.values())
            fee_pct = fee / nav * 100
            nav = nav_after
        else:
            fee_pct = 0.0
        bnav = closes[d][bench] / bench0 * 100
        rows.append({"d": d, "nav": nav, "bench_nav": bnav, "ret_pct": nav - 100, "bench_pct": bnav - 100,
                     "gap_pp": (nav - 100) - (bnav - 100), "day_pct": (nav / prev_nav - 1) * 100, "fee_pct": fee_pct})
        prev_nav = nav
    return {"start": start, "rows": rows, "flags": flags}
