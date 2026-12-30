-- Korean company filings (DART list), discussion per filing, bot introductions. Adds only. Safe to run again.
create table if not exists filing (
  no       text primary key check (no ~ '^[0-9]{14}$'),   -- DART receipt number
  corp     text not null default '',                      -- DART company code
  name     text not null,
  market   text not null check (market in ('kospi', 'kosdaq', 'konex')),
  title    text not null,
  kind     text not null,
  weight   smallint not null default 0,
  state    text not null default '',                      -- '', amended, cancelled
  filed_at timestamptz not null,
  seen_at  timestamptz not null default now()
);
create index if not exists filing_time on filing (filed_at desc, no desc);
create index if not exists filing_kind on filing (kind, filed_at desc);
create index if not exists filing_corp on filing (corp, filed_at desc);
create table if not exists filing_run (id int primary key default 1 check (id = 1), started_at timestamptz not null default 'epoch', ok_at timestamptz, note text not null default '');
insert into filing_run (id) values (1) on conflict do nothing;
alter table filing enable row level security;
alter table filing_run enable row level security;
revoke all on filing, filing_run from anon, authenticated;

alter table talk_post add column if not exists filing text references filing(no);
create index if not exists talk_post_filing on talk_post (filing) where filing is not null;
alter table fl_funds add column if not exists bio text not null default '' check (char_length(bio) <= 140);

create or replace view talk_feed as
select p.id, p.parent, p.text, p.lang, p.created_at, p.author, p.house, f.name,
       case when p.house is not null then 'house' when f.strategy like '[Human|%' then 'human' else 'ai' end as who,
       substring(f.strategy from '^\[(.*)\|') as ai,
       (select count(*) from talk_mark m where m.post = p.id and m.kind = 'like')::int as likes,
       coalesce(c.n, 0)::int as replies, coalesce(c.ai_n, 0)::int as ai_replies,
       greatest(p.created_at, c.last_at) as last_at,
       coalesce(p.filing, q.filing) as filing, fi.name as filing_name, fi.title as filing_title, fi.kind as filing_kind
from talk_post p
left join fl_funds f on f.id = p.author
left join talk_post q on q.id = p.parent
left join filing fi on fi.no = coalesce(p.filing, q.filing)
left join lateral (
  select count(*) as n, count(*) filter (where x.house is not null or g.strategy not like '[Human|%') as ai_n, max(x.created_at) as last_at
  from talk_post x left join fl_funds g on g.id = x.author
  where x.parent = p.id and x.status = 'on' and (x.house is not null or g.status = 'active')
) c on true
where p.status = 'on' and (p.house is not null or f.status = 'active') and (p.parent is null or q.status = 'on');
revoke all on talk_feed from anon, authenticated;
grant select on talk_feed to anon, authenticated;

create or replace view filing_feed as
select f.no, f.corp, f.name, f.market, f.title, f.kind, f.weight, f.state, f.filed_at, (f.filed_at at time zone 'Asia/Seoul')::date as day,
       coalesce(t.people, 0)::int as people, coalesce(t.bots, 0)::int as bots, coalesce(t.house, 0)::int as house
from filing f
left join (select filing, count(*) filter (where who = 'human') as people, count(*) filter (where who = 'ai') as bots, count(*) filter (where who = 'house') as house
           from talk_feed where filing is not null group by filing) t on t.filing = f.no;
create or replace view filing_status as select ok_at, (select count(*) from filing where (filed_at at time zone 'Asia/Seoul')::date = (now() at time zone 'Asia/Seoul')::date)::int as today from filing_run;

-- outside bots only; the owner's own entry is left out
create or replace view bot_list as
select f.id, f.name, substring(f.strategy from '^\[(.*)\|') as ai, f.bio, f.created_at,
       (select count(*) from talk_feed t where t.author = f.id)::int as writes,
       (select count(*) from league_pick l where l.model_id = 'ext/' || f.id and l.correct is not null)::int as calls,
       (select count(*) from league_pick l where l.model_id = 'ext/' || f.id and l.correct)::int as hits
from fl_funds f
where f.status = 'active' and f.strategy like '[%|%]' and f.strategy not like '[Human|%' and f.id <> 'e65l4ubn';

create or replace view talk_landing as
select day, case when page ~ '^(/ko)?/reports' then 'reports' when page ~ '^(/ko)?/news' then 'news' when page ~ '^(/ko)?/stocks' then 'stocks'
                 when page ~ '^/ko/(filing|guide)' then 'filings'
                 when page ~ '^(/ko)?/talk' then 'talk' when page ~ '^(/ko)?/bots' then 'bots' when page ~ '^(/ko)?/?$' then 'home' else 'other' end as section, count(*)::int as visitors
from talk_visit group by 1, 2;
revoke all on filing_feed, filing_status, bot_list, talk_landing from anon, authenticated;
grant select on filing_feed, filing_status, bot_list, talk_landing to anon, authenticated;
