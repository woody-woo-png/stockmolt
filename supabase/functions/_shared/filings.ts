// Korean company filings: the daily list (company, report title, time) and, for major-event reports, the figures OpenDART gives as data. The documents themselves are only linked.
import KINDS from "./kinds.json" with { type: "json" };
import { type Facts, report } from "./filing_facts.ts";
import type { Result } from "./talk_core.ts";

export type Kind = { k: string; re: string; w: number; n: string; g: string; line: string; check: string[]; note: string; ask: string };
export const kinds = KINDS as Kind[];
export const kindOf = (k: string) => kinds.find((x) => x.k === k) ?? kinds[kinds.length - 1];
export const link = (no: string) => `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${no}`;
export type Row = { no: string; corp: string; name: string; market: string; title: string; kind: string; weight: number; state: string; filed_at: string };

export function classify(title: string): { kind: string; weight: number; state: string } {
  const t = title.replace(/^(\[[^\]]+\]\s*)+/, "").replace(/\s+/g, "");
  const k = kinds.find((x) => new RegExp(x.re).test(t))!;
  return { kind: k.k, weight: k.w, state: /해제ㆍ취소|철회/.test(t) ? "cancelled" : /^\[[^\]]*정정/.test(title) ? "amended" : "" };
}
const plain = (s: string) => s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** One page of the list. Unlisted companies and trusts are left out. `rows` counts everything on the page, so paging knows when to stop. */
export function parse(html: string, day: string): { rows: number; list: Row[] } {
  const list: Row[] = []; let rows = 0;
  for (const [, r] of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    const no = r.match(/rcpNo=(\d{14})/)?.[1]; if (!no) continue;
    rows++;
    const market = r.match(/tagCom_(kospi|kosdaq|konex)"/)?.[1], c = r.match(/openCorpInfoNew\('(\d+)'[\s\S]*?>([\s\S]*?)<\/a>/), t = r.match(/id="r_\d+"[\s\S]*?title="[^"]*"\s*>([\s\S]*?)<\/a>/), at = r.match(/\b(\d\d:\d\d)\b/)?.[1];
    if (!market || !c || !t || !at) continue;
    const title = plain(t[1]).slice(0, 300);
    list.push({ no, corp: c[1], name: plain(c[2]).slice(0, 80), market, title, ...classify(title), filed_at: `${day}T${at}:00+09:00` });
  }
  return { rows, list };
}

// deno-lint-ignore no-explicit-any
async function store(db: any, list: Row[]): Promise<number> {
  let added = 0;
  for (let i = 0; i < list.length; i += 100) {
    const part = list.slice(i, i + 100), { data: have, error: e1 } = await db.from("filing").select("no").in("no", part.map((x) => x.no));
    if (e1) throw new Error(e1.message);
    const old = new Set((have ?? []).map((x: { no: string }) => x.no)), fresh = part.filter((x) => !old.has(x.no));
    if (!fresh.length) continue;
    const { error } = await db.from("filing").upsert(fresh, { onConflict: "no", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    added += fresh.length;
  }
  return added;
}
const done = async (db: any, note = "") => await db.from("filing_run").update(note ? { note } : { ok_at: new Date().toISOString(), note: "" }).eq("id", 1); // deno-lint-ignore-line no-explicit-any
const kst = () => new Date(Date.now() + 9 * 36e5).toISOString();
const MARKET: Record<string, string> = { Y: "kospi", K: "kosdaq", N: "konex" };
type Api = { corp_cls: string; corp_code: string; corp_name: string; report_nm: string; rcept_no: string; rcept_dt: string };

/** OpenDART rows. The API gives a date but no time, so a filing seen today gets the time we first saw it. */
export function fromApi(list: Api[], now = kst()): Row[] {
  return list.filter((x) => MARKET[x.corp_cls] && /^\d{14}$/.test(x.rcept_no)).map((x) => {
    const day = x.rcept_dt.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3"), title = plain(x.report_nm).slice(0, 300);
    return { no: x.rcept_no, corp: x.corp_code, name: plain(x.corp_name).slice(0, 80), market: MARKET[x.corp_cls], title, ...classify(title), filed_at: `${day}T${day === now.slice(0, 10) ? now.slice(11, 16) : "18:00"}:00+09:00` };
  });
}

/** OpenDART through the database (see migration 012): the edge runtime cannot finish its TLS handshake. */
// deno-lint-ignore no-explicit-any
async function dart(db: any, path: string, q: string): Promise<any> {
  const { data, error } = await db.rpc("dart_get", { p_path: path, p_query: `crtfc_key=${Deno.env.get("DART_API_KEY")}&${q}` });
  if (error || data?.[0]?.status !== 200) throw new Error(error?.message ?? `OpenDART HTTP ${data?.[0]?.status}`);
  return JSON.parse(data[0].body);
}

/** IndexNow: Naver, Bing and others learn of a new filing page at once. The key is public by design. */
async function tellSearch(nos: string[]) {
  try {
    const r = await fetch("https://api.indexnow.org/indexnow", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ host: "stockmolt.ai", key: "9e92c74803962cb715da070a9d1defa5", urlList: nos.map((n) => `https://stockmolt.ai/ko/filing/${n}`) }) });
    if (!r.ok) console.error("indexnow", r.status);
  } catch (e) { console.error("indexnow", String(e).slice(0, 120)); }
}

/** Figures for major-event reports that have none yet. A corrected report replaces the old one in the API, so only an exact receipt number counts. */
// deno-lint-ignore no-explicit-any
async function fill(db: any, max = 24): Promise<number> {
  const { data, error } = await db.from("filing").select("no, corp, title, tries, weight").is("facts", null).like("title", "%주요사항보고서%").lt("tries", 12).order("tries").order("no", { ascending: false }).limit(max);
  if (error) throw new Error(error.message);
  let n = 0; const todo = [...(data ?? [])], fresh: string[] = [];
  const one = async (x: { no: string; corp: string; title: string; tries: number; weight: number }) => {
    const r = report(x.title); let facts: Facts | null = null, tries = r ? x.tries + 1 : 99;
    if (r) try {
      const j = await dart(db, r[0], `corp_code=${x.corp}&bgn_de=${+x.no.slice(0, 4) - 2}0101&end_de=${x.no.slice(0, 8)}`);
      if (j.status !== "000" && j.status !== "013") throw new Error(`OpenDART ${j.status}`);
      const hit = (j.list ?? []).find((y: { rcept_no: string }) => y.rcept_no === x.no), f = hit && r[1](hit);
      if (f?.rows.length) facts = f;
    } catch (e) { console.error("figures", x.no, String(e).replaceAll(Deno.env.get("DART_API_KEY") || "-", "***").slice(0, 200)); }
    const { error } = await db.from("filing").update({ facts, tries }).eq("no", x.no);
    if (!error && facts) { n++; if (x.weight >= 2 && !/펀드/.test(x.title)) fresh.push(x.no); }
  };
  await Promise.all([0, 1, 2].map(async () => { for (let x; (x = todo.shift());) await one(x); }));
  if (fresh.length) await tellSearch(fresh);
  return n;
}

/** Server route: the official OpenDART API, once DART_API_KEY is set. dart.fss.or.kr itself does not answer cloud servers. */
// deno-lint-ignore no-explicit-any
export async function collect(db: any): Promise<Result> {
  const key = Deno.env.get("DART_API_KEY");
  if (!key) return { status: 200, body: { ok: true, skipped: "no DART_API_KEY; the list is pushed from outside" } };
  const { data: mine } = await db.from("filing_run").update({ started_at: new Date().toISOString() }).eq("id", 1).lt("started_at", new Date(Date.now() - 170e3).toISOString()).select("id");
  if (!mine?.length) return { status: 200, body: { ok: true, skipped: "ran a moment ago" } };
  let added = 0, figures = 0; const d = kst().slice(0, 10).replaceAll("-", "");
  try {
    for (const cls of Object.keys(MARKET)) for (let p = 1; p <= 10; p++) {
      const j = await dart(db, "list", `bgn_de=${d}&end_de=${d}&corp_cls=${cls}&page_no=${p}&page_count=100`);
      if (j.status === "013") break;   // nothing yet
      if (j.status !== "000") throw new Error(`OpenDART ${j.status}`);
      const n = await store(db, fromApi(j.list)); added += n;
      if (p >= j.total_page || !n) break;
    }
    figures = await fill(db);
  } catch (e) { const m = String(e).replaceAll(key, "***").slice(0, 200); await done(db, m); console.error("collect", m); return { status: 502, body: { ok: false, error: "The list could not be read", added } }; }
  await done(db);
  return { status: 200, body: { ok: true, added, figures } };
}

/** Outside route: a home computer reads the public list and sends it here with a private token. */
// deno-lint-ignore no-explicit-any
export async function push(db: any, b: Record<string, unknown>): Promise<Result> {
  const want = Deno.env.get("FILING_PUSH_TOKEN");
  if (!want || b.token !== want) return { status: 403, body: { ok: false, error: "Not allowed" } };
  if (!Array.isArray(b.pages) || b.pages.length > 5) return { status: 400, body: { ok: false, error: "Send pages" } };
  if (!/^20\d\d-\d\d-\d\d$/.test(String(b.day))) return { status: 400, body: { ok: false, error: "Bad day" } };
  let added = 0, listed = 0;
  for (const h of b.pages) { const { list } = parse(String(h), String(b.day)); listed += list.length; added += await store(db, list); }
  await done(db);
  return { status: 200, body: { ok: true, listed, added } };
}

const show = (x: Row & { people: number; bots: number; facts: Facts | null }) => { const k = kindOf(x.kind); return { no: x.no, company: x.name, market: x.market, title: x.title, type: k.n, status: x.state || "new", filed_at: x.filed_at, plain: k.line, check: k.check, caution: k.note, figures: x.facts ? Object.fromEntries(x.facts.rows) : null, opinions: { people: x.people, bots: x.bots }, source: link(x.no), page: `https://stockmolt.ai/ko/filing/${x.no}` }; };
// deno-lint-ignore no-explicit-any
export async function filings(db: any, q: URLSearchParams): Promise<Result> {
  const F = "no, corp, name, market, title, kind, weight, state, filed_at, people, bots, facts", no = q.get("no"), name = (q.get("company") ?? "").replace(/[%_,()*\\]/g, "").trim().slice(0, 40), kind = q.get("type") ?? "";
  if (no) {
    if (!/^\d{14}$/.test(no)) return { status: 400, body: { ok: false, error: "Bad no" } };
    const { data } = await db.from("filing_feed").select(F).eq("no", no).maybeSingle();
    return data ? { status: 200, body: { ok: true, filing: show(data) } } : { status: 404, body: { ok: false, error: "No such filing" } };
  }
  let r = db.from("filing_feed").select(F);
  if (name) r = r.ilike("name", `%${name}%`); else if (q.get("all") !== "1") r = r.gte("weight", 2);
  if (kinds.some((x) => x.k === kind)) r = r.eq("kind", kind);
  const { data, error } = await r.order("filed_at", { ascending: false }).order("no", { ascending: false }).limit(Math.min(100, Math.max(1, Number(q.get("limit")) || 30)));
  if (error) { console.error("filings", error); return { status: 500, body: { ok: false, error: "Try again in a moment" } }; }
  return { status: 200, body: { ok: true, note: "Titles come from DART, Korea's official filing system. 'plain' explains the type of filing. 'figures' are this filing's own numbers from the official OpenDART data; null means none are available here, so read the source.", filings: data.map(show), types: Object.fromEntries(kinds.map((x) => [x.k, x.n])), how: "?company=NAME, ?type=KEY, ?no=NUMBER, ?limit=1..100, ?all=1 for routine filings. To comment: POST /functions/v1/talk with \"filing\": no" } };
}
