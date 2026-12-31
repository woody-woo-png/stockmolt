/* Text of one filing, shared by the browser (filings.js) and the page server (functions/). No DOM and no network here. */
(() => {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  const M = { kospi: "코스피", kosdaq: "코스닥", konex: "코넥스" }, WD = "일월화수목금토";
  const kst = s => new Date(Date.parse(s) + 324e5).toISOString(), hm = s => kst(s).slice(11, 16), md = s => { const k = kst(s); return `${+k.slice(5, 7)}/${+k.slice(8, 10)} ${k.slice(11, 16)}`; };
  const dl = d => { const x = new Date(d + "T00:00:00Z"); return `${x.getUTCMonth() + 1}월 ${x.getUTCDate()}일(${WD[x.getUTCDay()]})`; };
  /* "[기재정정]주요사항보고서(전환사채권발행결정)" reads better as "전환사채권발행결정" */
  const SPACE = [[/을수반하는/g, "을 수반하는 "], [/에대한/g, "에 대한 "], [/에따른/g, "에 따른 "], [/으로인한/g, "으로 인한 "], [/종속회사의주요경영사항/g, "종속회사의 주요 경영사항"], [/기타경영사항/g, "기타 경영사항"], [/주주총회소집/g, "주주총회 소집"], [/타법인주식및출자증권/g, "타법인 주식 및 출자증권 "], [/양수도계약/g, " 양수도 계약 "], [/담보제공계약/g, " 담보제공 계약 "], [/단일판매ㆍ공급계약/g, "단일판매ㆍ공급계약 "], [/(현금ㆍ현물|현금|주식)배당/g, "$1 배당 "], [/자기주식/g, "자기주식 "], [/자기전환사채/g, "자기 전환사채 "], [/사채권/g, "사채권 "], [/최대주주(?=변경)/g, "최대주주 "], [/대표이사(?=\(|변경)/g, "대표이사 "], [/매출액또는손익구조/g, "매출액 또는 손익구조 "], [/주권매매거래정지/g, "주권 매매거래 정지"], [/(\S)(결정|체결|결과보고서)(?=$|[\s(])/g, "$1 $2"], [/(\S)\((?=자율공시|종속회사|안내공시|상장)/g, "$1 ("], [/투자판단관련/g, "투자판단 관련 "], [/주요경영사항/g, "주요 경영사항"], [/소송등의제기/g, "소송 등의 제기"], [/풍문또는보도/g, "풍문 또는 보도"], [/정지(기간변경|해제)/g, "정지 $1"], [/영업실적등/g, "영업실적 등"], [/([가-힣])발생(?=$|\s)/g, "$1 발생"], [/\s+/g, " "], [/ \)/g, ")"]];
  const brief = t => { const s = t.replace(/^(\[[^\]]+\]\s*)+/, ""), m = s.match(/^주요사항보고서\s*\((.+)\)$/); return SPACE.reduce((a, [r, b]) => a.replace(r, b), m ? m[1] : s).trim(); };
  const st = x => x.state === "amended" ? '<span class="st">정정</span>' : x.state === "cancelled" ? '<span class="st">취소·철회</span>' : "";
  const url = no => `/ko/filing/${no}`, src = no => `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${no}`;
  const title = (x, k) => `${x.name} ${k.w ? k.n : brief(x.title)} 공시${x.facts?.sum ? `: ${x.facts.sum}` : ""} (${+x.day.slice(5, 7)}/${+x.day.slice(8)}) | 스톡몰트`;
  const desc = (x, k) => `${x.name} ${+x.day.slice(5, 7)}월 ${+x.day.slice(8)}일 공시, ${brief(x.title)}. ${x.facts ? x.facts.rows.slice(0, 4).map(r => `${r[0]} ${r[1]}`).join(", ") + ". " : ""}${k.line}`.slice(0, 200);
  /* only pages with this filing's own official figures go to search engines */
  const listed = x => !!x.facts && x.weight >= 2 && x.state !== "cancelled" && !/펀드/.test(x.name + x.title);
  const body = (x, k) => `<p class="mut">${M[x.market]} · ${md(x.filed_at)} 접수</p><h1>${esc(x.name)}: ${esc(brief(x.title))}</h1><p>${st(x)}${k.w ? `<a href="/ko/guide/${k.k}">${esc(k.n)}</a>` : esc(k.n)} 유형</p>
${x.state === "amended" ? "<p class=\"expl\">앞서 낸 공시를 고친 것이에요. 원문 앞부분의 정정 내용에서 무엇이 바뀌었는지 먼저 보세요.</p>" : x.state === "cancelled" ? "<p class=\"expl\">앞서 알린 내용을 취소하거나 철회한 공시예요. 아래 풀이는 원래 공시 유형에 대한 설명이에요.</p>" : ""}
${globalThis.SMFiling.fig(x)}${x.facts ? `<h2>이 공시의 숫자</h2><dl class="fig">${x.facts.rows.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl><p class="mut">금융감독원 OpenDART 자료예요. "약"은 반올림한 값이고, 정확한 조건은 원문을 기준으로 하세요.</p>` : ""}<h2>이런 공시예요</h2><p class="big1">${esc(k.line)}</p><h2>원문에서 확인할 것</h2><ul class="chk1">${k.check.map(c => `<li>${esc(c)}</li>`).join("")}</ul><h2>오해하기 쉬운 점</h2><p>${esc(k.note)}</p><div class="btns"><a class="btn" href="${src(x.no)}" target="_blank" rel="noopener" id="src">DART에서 원문 보기</a><button class="btn ghost" type="button" id="cp">주소 복사</button></div><p class="mut">풀이는 공시 유형에 대한 일반 설명이에요. ${x.facts ? "여기 없는 조건은" : "금액과 조건은"} 원문에 있어요.</p>`;
  globalThis.SMFiling = { fig: () => "", esc, M, kst, hm, md, dl, brief, st, url, src, title, desc, listed, body };
})();
