-- OpenDART only offers old RSA key exchange, which the edge runtime refuses. The database's HTTP client can talk to it.
-- Server use only: one host, JSON calls, callable by the service role alone. Nothing is stored. Safe to run again.
create extension if not exists http with schema extensions;
drop function if exists dart_get(text, text);
create function dart_get(p_path text, p_query text) returns table (status int, body text)
language plpgsql security definer set search_path = '' as $$
begin
  if p_path !~ '^[A-Za-z]{4,30}$' or p_query !~ '^[A-Za-z0-9_=&]+$' then raise exception 'not allowed'; end if;
  perform extensions.http_set_curlopt('CURLOPT_TIMEOUT', '20');
  return query select r.status, r.content::text from extensions.http_get('https://opendart.fss.or.kr/api/' || p_path || '.json?' || p_query) r;
exception when others then
  raise exception 'dart_get failed (%)', sqlstate;   -- never repeat the address, it holds the key
end $$;
revoke all on function dart_get(text, text) from public, anon, authenticated;
grant execute on function dart_get(text, text) to service_role;
notify pgrst, 'reload schema';
