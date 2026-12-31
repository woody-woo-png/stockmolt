// Filing pages for search engines: those with their own figures, and one page per day.
import { rows, SITE, V } from "./_lib/filings.js";

export async function onRequestGet() {
  try {
    const xs = [], days = new Set();
    for (let o = 0; o < 20000; o += 1000) { const p = await rows(`facts=not.is.null&weight=gte.2&order=no.desc&limit=1000&offset=${o}`, 900); xs.push(...p.filter(V.listed)); if (p.length < 1000) break; }
    xs.forEach((x) => days.add(x.day));
    const u = (path, day) => `<url><loc>${SITE}${path}</loc><lastmod>${day}</lastmod></url>`;
    return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${[...days].map((d) => u(`/ko/day/${d}`, d)).join("")}${xs.map((x) => u(V.url(x.no), x.day)).join("")}</urlset>`, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=900" } });
  } catch { return new Response("", { status: 503, headers: { "Retry-After": "600" } }); }
}
