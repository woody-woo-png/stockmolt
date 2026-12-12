"""fl_core 채점 계산 테스트 — 손으로 계산한 정답과 비교."""
from datetime import date, datetime, timezone
import pytest

from fl_core import score, close_dt_utc, FEE_RATE

D1, D2, D3, D4 = date(2026, 12, 7), date(2026, 12, 8), date(2026, 12, 9), date(2026, 12, 10)


def at(d, hh, mm=0):
    """미국 동부시각(겨울, UTC-5) hh:mm → UTC aware datetime."""
    return datetime(d.year, d.month, d.day, hh + 5, mm, tzinfo=timezone.utc)


def closes(**by_sym):
    """closes(VOO=[100,101,...], AAA=[...]) → {date: {sym: price}} (None=종가 없음)."""
    days = [D1, D2, D3, D4]
    out = {d: {} for d in days}
    for sym, prices in by_sym.items():
        for d, p in zip(days, prices):
            if p is not None:
                out[d][sym] = p
    return out


def test_close_time_is_4pm_new_york():
    assert close_dt_utc(D1) == datetime(2026, 12, 7, 21, 0, tzinfo=timezone.utc)      # EST
    assert close_dt_utc(date(2026, 7, 1)) == datetime(2026, 7, 1, 20, 0, tzinfo=timezone.utc)  # EDT


def test_no_reports_no_rows():
    r = score([], closes(VOO=[100, 101, 102, 103]))
    assert r["rows"] == [] and r["start"] is None


def test_single_stock_full_weight():
    # D1 장중 보고 → D1 종가에 매수(수수료 0.25%) → D2 +10%
    c = closes(VOO=[100, 101, 101, 101], AAA=[50, 55, 55, 55])
    r = score([{"received_at": at(D1, 10), "positions": {"AAA": 100}}], c)
    assert r["start"] == D1
    first, second = r["rows"][0], r["rows"][1]
    assert first["d"] == D1 and first["nav"] == pytest.approx(100 * (1 - FEE_RATE))
    assert first["fee_pct"] == pytest.approx(FEE_RATE * 100)
    assert second["nav"] == pytest.approx(100 * (1 - FEE_RATE) * 1.1)
    assert second["bench_nav"] == pytest.approx(101)
    assert second["gap_pp"] == pytest.approx(second["ret_pct"] - 1.0)


def test_half_stock_half_cash():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 12, 12, 12])
    r = score([{"received_at": at(D1, 10), "positions": {"AAA": 50}}], c)
    nav0 = 100 - 100 * FEE_RATE * 0.5
    assert r["rows"][1]["nav"] == pytest.approx(nav0 * 0.5 * 1.2 + nav0 * 0.5)


def test_report_after_close_takes_next_close():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 20, 20, 20])
    r = score([{"received_at": at(D1, 16, 30), "positions": {"AAA": 100}}], c)
    assert r["start"] == D2                     # D1 장 마감 뒤 보고 → D2 종가에 매수 → D1→D2 상승 못 먹음
    assert r["rows"][0]["d"] == D2 and r["rows"][-1]["nav"] == pytest.approx(100 * (1 - FEE_RATE))


def test_last_report_before_same_close_wins():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 20, 20, 20], BBB=[10, 10, 10, 10])
    reps = [{"received_at": at(D1, 9, 40), "positions": {"AAA": 100}},
            {"received_at": at(D1, 15, 0), "positions": {"BBB": 100}}]
    r = score(reps, c)
    assert r["rows"][1]["nav"] == pytest.approx(100 * (1 - FEE_RATE))   # AAA 상승 무시, BBB 보합


def test_rebalance_fee_on_turnover_with_drift():
    # D1: AAA 100%. D2: AAA +10%. D2 장중 보고 AAA 50% → D2 종가에 절반 매도. 수수료 = 0.25% × 0.5 × NAV
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 11, 11, 11])
    reps = [{"received_at": at(D1, 10), "positions": {"AAA": 100}},
            {"received_at": at(D2, 10), "positions": {"AAA": 50}}]
    r = score(reps, c)
    nav_before = 100 * (1 - FEE_RATE) * 1.1
    assert r["rows"][1]["nav"] == pytest.approx(nav_before * (1 - FEE_RATE * 0.5))
    assert r["rows"][1]["fee_pct"] == pytest.approx(FEE_RATE * 0.5 * 100)


def test_unknown_symbol_is_cash_and_flagged():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 20, 20, 20])
    r = score([{"received_at": at(D1, 10), "positions": {"AAA": 50, "ZZZZ": 50}}], c)
    assert r["flags"] == {0: ["ZZZZ"]}
    nav0 = 100 * (1 - FEE_RATE * 0.5)
    assert r["rows"][1]["nav"] == pytest.approx(nav0 * 0.5 * 2 + nav0 * 0.5)


def test_missing_price_day_keeps_value_flat():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, None, 12, 12])
    r = score([{"received_at": at(D1, 10), "positions": {"AAA": 100}}], c)
    nav0 = 100 * (1 - FEE_RATE)
    assert r["rows"][1]["nav"] == pytest.approx(nav0)            # D2 거래정지 → 그대로
    assert r["rows"][2]["nav"] == pytest.approx(nav0 * 1.2)      # D3 는 마지막 가격 10 대비


def test_bench_starts_same_close():
    c = closes(VOO=[200, 210, 220, 230], AAA=[10, 10, 10, 10])
    r = score([{"received_at": at(D2, 10), "positions": {"AAA": 100}}], c)
    assert r["rows"][0]["bench_nav"] == pytest.approx(100)
    assert r["rows"][-1]["bench_pct"] == pytest.approx((230 / 210 - 1) * 100)


def test_report_in_future_not_yet_effective():
    c = closes(VOO=[100, 100, 100, 100], AAA=[10, 10, 10, 10])
    r = score([{"received_at": at(D4, 17), "positions": {"AAA": 100}}], c)
    assert r["rows"] == [] and r["start"] is None
