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
from fl_core import BENCH, NY, score  # noqa: E402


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
        funds = {f["id"] for f in db.get_all("fl_funds?select=id&status=eq.active")}
        rows = [r for r in db.get_all("fl_reports?select=id,fund_id,received_at,positions,flags&order=received_at.asc,id.asc")
                if r["fund_id"] in funds]
    for r in rows:
        r["received_at"] = datetime.fromisoformat(r["received_at"].replace("Z", "+00:00"))
    return rows


def yahoo(sym):
    return sym.replace(".", "-")


def load_closes(symbols, since):
    """{date: {sym: 수정종가}} — 오늘 장이 아직 안 끝났으면 오늘은 뺀다."""
    import yfinance as yf
    syms = sorted(set(symbols) | {BENCH})
    df = yf.download([yahoo(s) for s in syms], start=since.isoformat(), auto_adjust=True, progress=False,
                     group_by="column", threads=True)["Close"]
    now_ny = datetime.now(timezone.utc).astimezone(NY)
    cutoff = now_ny.date() if now_ny.hour * 60 + now_ny.minute >= 16 * 60 + 20 else now_ny.date() - timedelta(days=1)
    out = {}
    for ts, row in df.iterrows():
        d = ts.date()
        if d > cutoff:
            continue
        px = {}
        for s in syms:
            col = yahoo(s)
            v = row.get(col) if hasattr(row, "get") else None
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
        probe = load_closes(set(), date.today() - timedelta(days=14))
        if not probe:
            raise SystemExit("VOO 종가를 받지 못함 — yfinance 차단·장애 확인 필요")
        print(f"보고 없음 — 주가 점검만: VOO 종가 {len(probe)}일, 마지막 {max(probe)}")
        return
    by_fund = {}
    for r in reports:
        by_fund.setdefault(r["fund_id"], []).append(r)
    symbols = {p["symbol"] for r in reports for p in r["positions"]}
    since = min(r["received_at"] for r in reports).date() - timedelta(days=7)
    closes = load_closes(symbols, since)
    print(f"종가 {len(closes)}일 × 종목 {len(symbols) + 1}개, 펀드 {len(by_fund)}개")

    for fid, reps in by_fund.items():
        res = score([{"received_at": r["received_at"], "positions": {p["symbol"]: p["weight"] for p in r["positions"]}}
                     for r in reps], closes)
        rows = [{"fund_id": fid, "d": x["d"].isoformat(), **{k: round(x[k], 6) for k in
                 ("nav", "bench_nav", "ret_pct", "bench_pct", "gap_pp", "day_pct", "fee_pct")}} for x in res["rows"]]
        last = rows[-1] if rows else None
        print(f"  {fid}: 시작 {res['start']} · {len(rows)}일 · "
              + (f"펀드 {last['ret_pct']:+.2f}% VOO {last['bench_pct']:+.2f}% 격차 {last['gap_pp']:+.2f}%p" if last else "아직 반영 전")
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
