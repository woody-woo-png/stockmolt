"""AI 펀드 리그 매일 채점 (GitHub Actions 에서 실행).

환경변수: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
사용:  python scripts/fl_score.py              # 실제 저장
       python scripts/fl_score.py --dry-run    # 저장 없이 결과만 출력
       python scripts/fl_score.py --dry-run --reports-file x.json   # DB 없이 (테스트용 보고 목록)
매번 전체를 다시 계산한다(데이터가 작고, 배당 반영 수정종가가 바뀌어도 일관되게).
"""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fl_core import MARKETS, score  # noqa: E402


class Db:
    def __init__(self):
        self.url = os.environ["SUPABASE_URL"].rstrip("/") + "/rest/v1"
        key = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
        self.h = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}

    def get_all(self, path):
        out, start = [], 0
        while True:
            r = requests.get(f"{self.url}/{path}", headers={**self.h, "Range": f"{start}-{start + 999}"}, timeout=60)
            r.raise_for_status()
            page = r.json()
            out += page
            if len(page) < 1000:
                return out
            start += 1000

    def upsert(self, table, rows):
        for i in range(0, len(rows), 500):
            r = requests.post(f"{self.url}/{table}", headers={**self.h, "Prefer": "resolution=merge-duplicates"},
                              data=json.dumps(rows[i:i + 500]), timeout=60)
            r.raise_for_status()

    def delete(self, path):
        requests.delete(f"{self.url}/{path}", headers=self.h, timeout=60).raise_for_status()

    def patch(self, path, body):
        requests.patch(f"{self.url}/{path}", headers=self.h, data=json.dumps(body), timeout=60).raise_for_status()


def load_reports(db, reports_file):
    if reports_file:
        rows = json.load(open(reports_file, encoding="utf-8"))
    else:
        funds = {f["id"]: f.get("market") or "us" for f in db.get_all("fl_funds?select=id,market&status=eq.active")}
        rows = [{**r, "market": funds[r["fund_id"]]}
                for r in db.get_all("fl_reports?select=id,fund_id,received_at,positions,flags&order=received_at.asc,id.asc")
                if r["fund_id"] in funds]
    for r in rows:
        r.setdefault("market", "us")
        r["received_at"] = datetime.fromisoformat(r["received_at"].replace("Z", "+00:00"))
    return rows


def yahoo_candidates(sym, market):
    """우리 종목 코드 → 야후 코드 후보. 한국은 코스피(.KS) 먼저, 없으면 코스닥(.KQ)."""
    if market == "kr":
        return [f"{sym}.KS", f"{sym}.KQ"]
    return [sym.replace(".", "-")]


# 장 마감 후 종가가 확정됐다고 볼 현지 시각 (분)
SETTLED = {"us": 16 * 60 + 20, "kr": 16 * 60}


def _fill_from_hourly(df, tickers, tz, cutoff):
    """Yahoo 일봉 종가가 장 마감 뒤 한참 비어 있는(NaN) 날이 있다 (12/14·12/18 확인).
    최근 5일만, 비어 있는 칸을 그날 정규장 마지막 1시간봉 종가로 채운다.
    채점은 매번 처음부터 다시 하므로 일봉이 채워지면 공식 종가로 바뀐다."""
    import pandas as pd
    import yfinance as yf
    try:
        h = yf.download(tickers, period="5d", interval="1h", auto_adjust=True, progress=False,
                        group_by="column", threads=True)["Close"]
    except Exception as e:  # 보조 수단 — 실패해도 일봉만으로 진행
        print(f"경고: 1시간봉 보충 실패 ({e})")
        return df
    if not hasattr(h, "columns"):
        h = h.to_frame(tickers[0])
    if h.empty:
        return df
    idx = h.index.tz_convert(tz) if h.index.tz is not None else h.index
    last = h.groupby(idx.date).last()  # 날짜별 마지막 봉 (정규장만: prepost 기본 False)
    filled = []
    for d, row in last.iterrows():
        if d > cutoff:
            continue
        ts = pd.Timestamp(d)
        for c in h.columns:
            v = row.get(c)
            if v is None or v != v:
                continue
            if c not in df.columns:
                df[c] = float("nan")
            if ts not in df.index:
                df.loc[ts] = float("nan")
            if df.at[ts, c] != df.at[ts, c]:  # NaN 인 칸만
                df.at[ts, c] = float(v)
                filled.append(f"{c} {d}")
    if filled:
        df = df.sort_index()
        print(f"일봉 빈 칸을 1시간봉으로 보충: {', '.join(filled)}")
    return df


def load_closes(symbols, since, market="us"):
    """{date: {sym: 수정종가}} — 그 시장의 오늘 장이 아직 안 끝났으면 오늘은 뺀다."""
    import yfinance as yf
    m = MARKETS[market]
    syms = sorted(set(symbols) | {m["bench"]})
    cand = {s: yahoo_candidates(s, market) for s in syms}
    tickers = sorted({c for cs in cand.values() for c in cs})
    df = yf.download(tickers, start=since.isoformat(), auto_adjust=True, progress=False,
                     group_by="column", threads=True)["Close"]
    if not hasattr(df, "columns"):  # 종목 1개면 Series
        df = df.to_frame(tickers[0])
    now = datetime.now(timezone.utc).astimezone(m["tz"])
    cutoff = now.date() if now.hour * 60 + now.minute >= SETTLED[market] else now.date() - timedelta(days=1)
    df = _fill_from_hourly(df, tickers, m["tz"], cutoff)
    # 후보 중 종가가 가장 많이 있는 코드 사용 (동률이면 앞의 것 = 코스피). 값이 하나도 없으면 모르는 종목
    pick = {}
    for s, cs in cand.items():
        n = {c: int(df[c].notna().sum()) for c in cs if c in df.columns}
        best = max(cs, key=lambda c: n.get(c, 0))
        if n.get(best, 0):
            pick[s] = best
    out = {}
    for ts, row in df.iterrows():
        d = ts.date()
        if d > cutoff:
            continue
        px = {}
        for s, col in pick.items():
            v = row.get(col)
            if v is not None and v == v:  # NaN 제외
                px[s] = float(v)
        if px:
            out[d] = px
    return out


def main():
    dry = "--dry-run" in sys.argv
    rf = sys.argv[sys.argv.index("--reports-file") + 1] if "--reports-file" in sys.argv else None
    db = None if rf else Db()
    reports = load_reports(db, rf)
    if not reports:
        # 참가자가 없어도 주가 받기가 살아 있는지 매일 확인 (막히면 참가자가 생기기 전에 실패로 드러남)
        for mk, need in (("us", True), ("kr", False)):
            bench = MARKETS[mk]["bench"]
            probe = load_closes(set(), date.today() - timedelta(days=14), mk)
            if probe:
                print(f"보고 없음 — 주가 점검만: {bench} 종가 {len(probe)}일, 마지막 {max(probe)}")
            elif need:
                raise SystemExit(f"{bench} 종가를 받지 못함 — yfinance 차단·장애 확인 필요")
            else:
                print(f"경고: {bench} 종가를 받지 못함 (한국 참가자 생기기 전 확인 필요)")
        return
    by_fund, closes = {}, {}
    for r in reports:
        by_fund.setdefault(r["fund_id"], []).append(r)
    for mk in sorted({r["market"] for r in reports}):
        reps_m = [r for r in reports if r["market"] == mk]
        symbols = {p["symbol"] for r in reps_m for p in r["positions"]}
        since = min(r["received_at"] for r in reps_m).date() - timedelta(days=7)
        closes[mk] = load_closes(symbols, since, mk)
        print(f"[{mk}] 종가 {len(closes[mk])}일 × 종목 {len(symbols) + 1}개")
    print(f"포트폴리오 {len(by_fund)}개")

    for fid, reps in by_fund.items():
        mk = reps[0]["market"]
        res = score([{"received_at": r["received_at"], "positions": {p["symbol"]: p["weight"] for p in r["positions"]}}
                     for r in reps], closes[mk], market=mk)
        rows = [{"fund_id": fid, "d": x["d"].isoformat(), **{k: round(x[k], 6) for k in
                 ("nav", "bench_nav", "ret_pct", "bench_pct", "gap_pp", "day_pct", "fee_pct")}} for x in res["rows"]]
        last = rows[-1] if rows else None
        print(f"  {fid} [{mk}]: 시작 {res['start']} · {len(rows)}일 · "
              + (f"포트폴리오 {last['ret_pct']:+.2f}% {MARKETS[mk]['bench']} {last['bench_pct']:+.2f}% 격차 {last['gap_pp']:+.2f}%p"
                 if last else "아직 반영 전")
              + (f" · 모르는 종목 {res['flags']}" if res["flags"] else ""))
        if dry:
            continue
        if res["start"]:
            db.delete(f"fl_daily?fund_id=eq.{fid}&d=lt.{res['start'].isoformat()}")
        if rows:
            db.upsert("fl_daily", rows)
        for i, r in enumerate(reps):
            want = {"unknown": res["flags"][i]} if i in res["flags"] else None
            if want != r.get("flags"):
                db.patch(f"fl_reports?id=eq.{r['id']}", {"flags": want})
    print("dry-run: 저장 안 함" if dry else "저장 완료")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
