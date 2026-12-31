// Shared by the page functions: read public filing rows, fill the page built by scripts/build_site.py.
import "../../site/js/filing-view.js";
import "../../site/js/filing-chart.js";
import KINDS from "../../supabase/functions/_shared/kinds.json";

export const V = globalThis.SMFiling, SITE = "https://stockmolt.ai";
export const kind = (k) => KINDS.find((x) => x.k === k) ?? KINDS[KINDS.length - 1];
export { KINDS };
const API = "https://oyatbvqpilvbhqpiafwp.supabase.co/rest/v1/", KEY = "sb_publishable_8-tR6LbXU-l0qdgFmYnH-A_WxSuuBi0";
const COLS = "no,corp,name,market,title,kind,weight,state,filed_at,day,facts";

/** Public rows, 1,000 at most per call. Cached at the edge so crawlers do not reach the database each time. */
export async function rows(q, ttl = 300) {
  const r = await fetch(`${API}filing_feed?select=${COLS}&${q}`, { headers: { apikey: KEY }, cf: { cacheTtl: ttl, cacheEverything: true } });
  if (!r.ok) throw new Error(`rows ${r.status}`);
  return r.json();
}

/** The built page `shell` with its head and the element `slot` replaced. */
export async function fill(ctx, shell, slot, { title, desc, path, html, index, status = 200 }) {
  const page = await ctx.env.ASSETS.fetch(new URL(shell, ctx.request.url));
  const set = (name, v) => ({ element: (e) => { e.setAttribute(name, v); } }), url = SITE + path;
  const out = new HTMLRewriter()
    .on("title", { element: (e) => { e.setInnerContent(title); } })
    .on('meta[name="description"]', set("content", desc)).on('meta[property="og:title"]', set("content", title)).on('meta[property="og:description"]', set("content", desc)).on('meta[property="og:url"]', set("content", url))
    .on('meta[name="robots"]', { element: (e) => { index ? e.remove() : e.setAttribute("content", "noindex"); } })
    .on("head", { element: (e) => { if (index) e.append(`<link rel="canonical" href="${url}">`, { html: true }); } })
    .on(slot, { element: (e) => { e.setInnerContent(html, { html: true }); } })
    .transform(page);
  return new Response(out.body, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": status === 200 ? "public, max-age=60" : "no-store" } });
}
