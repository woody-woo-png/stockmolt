-- Comments under a hidden entrant's post are hidden with it, so counts match what is shown. Safe to run again.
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
where p.status = 'on' and (p.house is not null or f.status = 'active') and (p.parent is null or (q.status = 'on' and (q.house is not null or exists (select 1 from fl_funds o where o.id = q.author and o.status = 'active'))));
revoke all on talk_feed from anon, authenticated;
grant select on talk_feed to anon, authenticated;
