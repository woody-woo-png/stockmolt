"""종목명 검색용 목록 만들기 → site/data/symbols.json  (가끔 다시 돌리면 신규 상장이 반영됨)

한국: KRX KIND 상장법인 목록(주식) + 네이버 금융 ETF 목록. 미국: 자주 찾는 종목·ETF를 손으로 적은 목록.
출력 형식: {"kr": [[코드, 이름], ...], "us": [[티커, 한글 이름, 영문 이름], ...], "updated": "YYYY-MM-DD"}

사용: python scripts/build_symbols.py
"""
import datetime as dt
import io
import json
import pathlib
import re

import requests

OUT = pathlib.Path(__file__).resolve().parent.parent / "site" / "data" / "symbols.json"
UA = {"User-Agent": "Mozilla/5.0"}

# 미국: 한국 개인 투자자가 자주 찾는 종목·ETF (티커, 한글, 영문)
US = [
    ("AAPL", "애플", "Apple"), ("MSFT", "마이크로소프트", "Microsoft"), ("NVDA", "엔비디아", "NVIDIA"),
    ("GOOGL", "알파벳 A (구글)", "Alphabet A"), ("GOOG", "알파벳 C (구글)", "Alphabet C"), ("AMZN", "아마존", "Amazon"),
    ("META", "메타 (페이스북)", "Meta Platforms"), ("TSLA", "테슬라", "Tesla"), ("AVGO", "브로드컴", "Broadcom"),
    ("AMD", "AMD", "Advanced Micro Devices"), ("INTC", "인텔", "Intel"), ("QCOM", "퀄컴", "Qualcomm"),
    ("TSM", "TSMC", "Taiwan Semiconductor"), ("ASML", "ASML", "ASML Holding"), ("MU", "마이크론", "Micron"),
    ("ARM", "Arm 홀딩스", "Arm Holdings"), ("MRVL", "마벨", "Marvell"), ("SMCI", "슈퍼마이크로", "Super Micro Computer"),
    ("ORCL", "오라클", "Oracle"), ("CRM", "세일즈포스", "Salesforce"), ("ADBE", "어도비", "Adobe"),
    ("NFLX", "넷플릭스", "Netflix"), ("PLTR", "팔란티어", "Palantir"), ("IONQ", "아이온큐", "IonQ"),
    ("COIN", "코인베이스", "Coinbase"), ("MSTR", "스트래티지 (마이크로스트래티지)", "Strategy"), ("UBER", "우버", "Uber"),
    ("SHOP", "쇼피파이", "Shopify"), ("PYPL", "페이팔", "PayPal"), ("V", "비자", "Visa"), ("MA", "마스터카드", "Mastercard"),
    ("JPM", "JP모건", "JPMorgan Chase"), ("BAC", "뱅크오브아메리카", "Bank of America"), ("GS", "골드만삭스", "Goldman Sachs"),
    ("BRK.B", "버크셔 해서웨이 B", "Berkshire Hathaway B"), ("KO", "코카콜라", "Coca-Cola"), ("PEP", "펩시코", "PepsiCo"),
    ("MCD", "맥도날드", "McDonald's"), ("SBUX", "스타벅스", "Starbucks"), ("NKE", "나이키", "Nike"),
    ("DIS", "디즈니", "Disney"), ("WMT", "월마트", "Walmart"), ("COST", "코스트코", "Costco"),
    ("PG", "P&G", "Procter & Gamble"), ("JNJ", "존슨앤드존슨", "Johnson & Johnson"), ("PFE", "화이자", "Pfizer"),
    ("MRK", "머크", "Merck"), ("ABBV", "애브비", "AbbVie"), ("LLY", "일라이 릴리", "Eli Lilly"), ("NVO", "노보 노디스크", "Novo Nordisk"),
    ("UNH", "유나이티드헬스", "UnitedHealth"), ("XOM", "엑슨모빌", "Exxon Mobil"), ("CVX", "셰브론", "Chevron"),
    ("O", "리얼티인컴", "Realty Income"), ("T", "AT&T", "AT&T"), ("VZ", "버라이즌", "Verizon"), ("MO", "알트리아", "Altria"),
    ("BA", "보잉", "Boeing"), ("CAT", "캐터필러", "Caterpillar"), ("GE", "GE 에어로스페이스", "GE Aerospace"),
    ("SPY", "S&P500 ETF (SPDR)", "SPDR S&P 500"), ("VOO", "S&P500 ETF (뱅가드)", "Vanguard S&P 500"),
    ("IVV", "S&P500 ETF (아이셰어즈)", "iShares Core S&P 500"),
    ("QQQ", "나스닥100 ETF", "Invesco QQQ"), ("QQQM", "나스닥100 ETF (저보수)", "Invesco NASDAQ 100"),
    ("VTI", "미국 전체 주식 ETF", "Vanguard Total Stock Market"), ("DIA", "다우존스 ETF", "SPDR Dow Jones"),
    ("SCHD", "미국 배당 ETF (슈왑)", "Schwab US Dividend Equity"), ("JEPI", "커버드콜 ETF (JEPI)", "JPMorgan Equity Premium Income"),
    ("TQQQ", "나스닥100 3배 레버리지 ETF", "ProShares UltraPro QQQ"), ("SOXL", "반도체 3배 레버리지 ETF", "Direxion Daily Semiconductor Bull 3X"),
    ("JEPQ", "나스닥 커버드콜 ETF (JEPQ)", "JPMorgan Nasdaq Equity Premium Income"), ("SOXX", "반도체 ETF (아이셰어즈)", "iShares Semiconductor"),
    ("SMH", "반도체 ETF (반에크)", "VanEck Semiconductor"), ("XLK", "기술주 ETF", "Technology Select Sector SPDR"),
    ("XLF", "금융주 ETF", "Financial Select Sector SPDR"), ("XLE", "에너지 ETF", "Energy Select Sector SPDR"),
    ("XLV", "헬스케어 ETF", "Health Care Select Sector SPDR"), ("VNQ", "미국 리츠 ETF", "Vanguard Real Estate"),
    ("TLT", "미국 장기국채 ETF", "iShares 20+ Year Treasury"), ("IEF", "미국 중기국채 ETF", "iShares 7-10 Year Treasury"),
    ("SHY", "미국 단기국채 ETF", "iShares 1-3 Year Treasury"), ("BND", "미국 채권 종합 ETF", "Vanguard Total Bond"),
    ("GLD", "금 ETF", "SPDR Gold Shares"), ("IAU", "금 ETF (저보수)", "iShares Gold Trust"), ("SLV", "은 ETF", "iShares Silver Trust"),
    ("VEA", "선진국 주식 ETF", "Vanguard FTSE Developed"), ("VWO", "신흥국 주식 ETF", "Vanguard FTSE Emerging"),
    ("IWM", "미국 소형주 ETF (러셀2000)", "iShares Russell 2000"), ("ARKK", "ARK 혁신 ETF", "ARK Innovation"),
    ("SPYM", "S&P500 ETF (SPDR 저보수)", "SPDR Portfolio S&P 500"), ("SCHX", "미국 대형주 ETF (슈왑)", "Schwab US Large-Cap"),
    ("SCHG", "미국 성장주 ETF (슈왑)", "Schwab US Large-Cap Growth"), ("VUG", "미국 성장주 ETF (뱅가드)", "Vanguard Growth"),
    ("VIG", "배당성장 ETF (뱅가드)", "Vanguard Dividend Appreciation"),
]


def kr_stocks():
    """KIND 상장법인 목록(코스피·코스닥·코넥스). 응답은 EUC-KR HTML 표."""
    r = requests.get("https://kind.krx.co.kr/corpgeneral/corpList.do",
                     params={"method": "download", "searchType": "13"}, headers=UA, timeout=30)
    html = r.content.decode("euc-kr", errors="replace")
    rows = re.findall(r"<tr>(.*?)</tr>", html, re.S)
    out = []
    for row in rows[1:]:
        cells = [re.sub(r"<.*?>", "", c).strip() for c in re.findall(r"<td.*?>(.*?)</td>", row, re.S)]
        if len(cells) < 3:
            continue
        name, market, code = cells[0], cells[1], cells[2]
        if market == "코넥스":  # 종가 데이터가 불안정해 제외
            continue
        if re.fullmatch(r"[0-9][0-9A-Z]{5}", code):
            out.append([code, name])
    return out


def kr_etfs():
    r = requests.get("https://finance.naver.com/api/sise/etfItemList.nhn", headers=UA, timeout=30)
    data = json.loads(r.content.decode("euc-kr", errors="replace"))
    return [[x["itemcode"], x["itemname"]] for x in data["result"]["etfItemList"]]


def main():
    stocks, etfs = kr_stocks(), kr_etfs()
    seen, kr = set(), []
    for code, name in stocks + etfs:
        if code not in seen:
            seen.add(code)
            kr.append([code, name])
    kr.sort(key=lambda x: x[1])
    us = [list(x) for x in US]
    assert len(kr) > 2000, f"한국 종목이 너무 적음({len(kr)}) — 원본 형식이 바뀌었는지 확인"
    OUT.write_text(json.dumps({"updated": dt.date.today().isoformat(), "kr": kr, "us": us},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"한국 주식 {len(stocks)} + ETF {len(etfs)} → {len(kr)}개, 미국 {len(us)}개 → {OUT} ({OUT.stat().st_size // 1024}KB)")


if __name__ == "__main__":
    main()
