// Old address /ko/filing?no=… → /ko/filing/…
export function onRequestGet({ request, next }) {
  const u = new URL(request.url), no = u.searchParams.get("no") || "";
  if (!/^\d{14}$/.test(no)) return next();
  u.searchParams.delete("no"); u.pathname = `/ko/filing/${no}`;
  return Response.redirect(u.toString(), 301);
}
