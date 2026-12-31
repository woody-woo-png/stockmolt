// One filing as a real page: its own title, preview and text, readable without JavaScript.
import { fill, kind, rows, V } from "../../_lib/filings.js";

export async function onRequestGet(ctx) {
  const no = ctx.params.no;
  let x = null;
  if (/^\d{14}$/.test(no)) {
    try { [x] = await rows(`no=eq.${no}`); } catch { return ctx.env.ASSETS.fetch(new URL("/ko/filing", ctx.request.url)); }   // the browser asks again by itself
  }
  if (!x) return fill(ctx, "/ko/filing", "#fd", { title: "없는 공시 | 스톡몰트", desc: "이 공시를 찾지 못했어요.", path: "/ko/filings", index: false, status: 404, html: '<h1>이 공시를 찾지 못했어요</h1><p>주소가 잘렸거나 아직 모으지 않은 날짜의 공시예요. <a href="/ko/filings">공시 목록에서 찾아보세요.</a></p>' });
  const k = kind(x.kind);
  return fill(ctx, "/ko/filing", "#fd", { title: V.title(x, k), desc: V.desc(x, k), path: V.url(no), index: V.listed(x), html: `${V.body(x, k)}<p><a class="more" href="/ko/day/${x.day}">${V.dl(x.day)} 공시 모두 보기</a></p>` });
}
