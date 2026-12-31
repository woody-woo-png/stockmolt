// Every important filing of one day on one page, grouped by type. Figures first.
import { fill, KINDS, rows, V } from "../../_lib/filings.js";

export async function onRequestGet(ctx) {
  const day = ctx.params.day, none = (t) => fill(ctx, "/ko/day", "#dd", { title: "공시 정리 | 스톡몰트", desc: t, path: "/ko/filings", index: false, status: 404, html: `<h1>${t}</h1><p><a href="/ko/">최근 공시 보기</a></p>` });
  if (!/^20\d\d-\d\d-\d\d$/.test(day)) return none("날짜를 확인해 주세요");
  let xs, prev, next;
  try { [xs, [prev], [next]] = await Promise.all([rows(`day=eq.${day}&weight=gte.2&order=filed_at.desc,no.desc&limit=1000`), rows(`day=lt.${day}&weight=gte.2&order=filed_at.desc&limit=1`), rows(`day=gt.${day}&weight=gte.2&order=filed_at.asc&limit=1`)]); }
  catch { return new Response("잠시 후 다시 열어 주세요", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60" } }); }
  xs = xs.filter((x) => !/펀드/.test(x.name + x.title));
  if (!xs.length) return none("이날은 모아 둔 주요 공시가 없어요");
  const g = KINDS.filter((k) => k.w >= 2).map((k) => [k, xs.filter((x) => x.kind === k.k).sort((a, b) => !!b.facts - !!a.facts)]).filter(([, v]) => v.length), figs = (v) => v.filter((x) => x.facts).length;
  g.sort((a, b) => !!figs(b[1]) - !!figs(a[1]) || b[0].w - a[0].w || b[1].length - a[1].length);
  const top = g.slice(0, 3).map(([k, v]) => `${k.n} ${v.length}건`).join(", "), co = new Set(xs.map((x) => x.corp)).size, link = (x, t) => x ? `<a class="more" href="/ko/day/${x.day}">${t} ${V.dl(x.day)}</a> ` : "";
  const li = (x) => `<li><a class="fr" href="${V.url(x.no)}"><time>${V.hm(x.filed_at)}</time><b>${V.esc(x.name)}</b><span class="t">${V.st(x)}${V.esc(V.brief(x.title))}${x.facts?.sum ? `<em>${V.esc(x.facts.sum)}</em>${V.mini(x)}` : ""}</span></a></li>`;
  const html = `<h1>${V.dl(day)} 공시 정리</h1><p>코스피·코스닥·코넥스 ${co}개 회사의 주요 공시 ${xs.length}건을 유형별로 모았어요. 금액과 비율은 금융감독원 OpenDART 자료가 있는 공시에만 적었어요.</p><p>${link(prev, "이전")}${link(next, "다음")}</p><div class="board0">${V.board(xs, Object.fromEntries(KINDS.map((k) => [k.k, k])))}</div>${g.map(([k, v]) => `<section class="grp"><div class="gh"><h2>${k.n}</h2><span class="mut">${v.length}건</span><a class="more" href="/ko/guide/${k.k}">유형 해설</a></div><p>${k.line}</p><ul class="flist">${v.slice(0, 15).map(li).join("")}</ul>${v.length > 15 ? `<p><a class="more" href="/ko/filings?type=${k.k}">목록에서 더 보기</a></p>` : ""}</section>`).join("")}`;
  return fill(ctx, "/ko/day", "#dd", { title: `${V.dl(day)} 공시 정리: ${top} | 스톡몰트`, desc: `${V.dl(day)} 상장사 주요 공시 ${xs.length}건. ${top} 등을 유형별로 쉽게 풀었어요.`, path: `/ko/day/${day}`, index: true, html });
}
