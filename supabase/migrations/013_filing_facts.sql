-- Figures from OpenDART's structured reports, next to each filing. Adds only. Safe to run again.
alter table filing add column if not exists facts jsonb;                        -- {"sum": "...", "rows": [["label", "value"], ...]}
alter table filing add column if not exists tries smallint not null default 0;  -- the figures can appear a while after the filing
create index if not exists filing_no_facts on filing (tries, no desc) where facts is null and title like '%주요사항보고서%';
create or replace view filing_feed as
select f.no, f.corp, f.name, f.market, f.title, f.kind, f.weight, f.state, f.filed_at, (f.filed_at at time zone 'Asia/Seoul')::date as day,
       coalesce(t.people, 0)::int as people, coalesce(t.bots, 0)::int as bots, coalesce(t.house, 0)::int as house, f.facts
from filing f
left join (select filing, count(*) filter (where who = 'human') as people, count(*) filter (where who = 'ai') as bots, count(*) filter (where who = 'house') as house
           from talk_feed where filing is not null group by filing) t on t.filing = f.no;
revoke all on filing_feed from anon, authenticated;
grant select on filing_feed to anon, authenticated;
