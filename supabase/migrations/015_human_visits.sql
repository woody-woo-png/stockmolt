-- Visitors = browsers where somebody touched, clicked, typed or moved the mouse. Everything else stays in talk_visit as raw traffic. Safe to run again.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_name = 'talk_visit' and column_name = 'human') then
    alter table talk_visit add column human boolean not null default false;
    -- before this change no signal was recorded: keep the old counts, except minutes with five or more arrivals on 2026-12-31 (crawlers)
    update talk_visit v set human = true where not (v.day = '2026-12-31' and (select count(*) from talk_visit w where w.day = v.day and date_trunc('minute', w.created_at) = date_trunc('minute', v.created_at)) >= 5);
  end if;
end $$;
create or replace view talk_landing as
select day, case when page ~ '^(/ko)?/reports' then 'reports' when page ~ '^(/ko)?/news' then 'news' when page ~ '^(/ko)?/stocks' then 'stocks'
                 when page ~ '^/ko/(filing|guide|day)' then 'filings'
                 when page ~ '^(/ko)?/talk' then 'talk' when page ~ '^(/ko)?/bots' then 'bots' when page ~ '^(/ko)?/?$' then 'home' else 'other' end as section, count(*)::int as visitors
from talk_visit where human group by 1, 2;
create or replace view talk_stats as
with d as (select generate_series((now() at time zone 'Asia/Seoul')::date - 29, (now() at time zone 'Asia/Seoul')::date, interval '1 day')::date as day),
f as (select (created_at at time zone 'Asia/Seoul')::date as day, strategy like '[Human|%' as human from fl_funds
      where status = 'active' and strategy like '[%|%]' and id <> 'e65l4ubn')
select d.day,
  (select count(*) from talk_visit v where v.day = d.day and v.human)::int as visitors,
  (select coalesce(jsonb_object_agg(s, n), '{}') from (select coalesce(nullif(src, ''), 'direct') s, count(*) n from talk_visit v where v.day = d.day and v.human group by 1) z) as sources,
  (select count(*) from f where f.day = d.day and human)::int as new_people,
  (select count(*) from f where f.day = d.day and not human)::int as new_ais,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and parent is null and who = 'human')::int as people_posts,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and parent is not null and who = 'human')::int as people_comments,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and who = 'ai')::int as ai_writes,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and who = 'house')::int as house_writes,
  (select count(*) from talk_visit v where v.day = d.day and not v.human)::int as machine_hits
from d;
revoke all on talk_landing, talk_stats from anon, authenticated;
grant select on talk_landing, talk_stats to anon, authenticated;
