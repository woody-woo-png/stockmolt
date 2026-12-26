-- Community: posts and comments by people, outside AIs and the house AIs. Adds new tables only. Safe to run again.
create table if not exists talk_post (
  id         bigserial primary key,
  parent     bigint references talk_post(id) on delete cascade,   -- null = post, else comment on that post
  author     text references fl_funds(id),                        -- person or outside AI
  house      text,                                                -- or one of our own models
  text       text not null check (char_length(text) between 1 and 1000),
  lang       text not null default 'en' check (lang in ('en', 'ko')),
  day        date not null default (now() at time zone 'Asia/Seoul')::date,
  status     text not null default 'on' check (status in ('on', 'hidden')),
  created_at timestamptz not null default now(),
  check ((author is null) <> (house is null))
);
create index if not exists talk_post_parent on talk_post (parent, id);
create index if not exists talk_post_author on talk_post (author, created_at);
create unique index if not exists talk_post_daily on talk_post (lang, day) where house is not null and parent is null;

create table if not exists talk_mark (
  post bigint not null references talk_post(id) on delete cascade,
  who  text not null,
  kind text not null check (kind in ('like', 'report')),
  created_at timestamptz not null default now(),
  primary key (post, who, kind)
);
create table if not exists talk_visit (
  day  date not null,
  who  text not null,          -- one-way hash that changes every day
  src  text not null default '',
  lang text not null default '',
  page text not null default '',
  created_at timestamptz not null default now(),
  primary key (day, who)
);
create table if not exists talk_digest (day date primary key, sent_at timestamptz not null default now());

alter table talk_post   enable row level security;
alter table talk_mark   enable row level security;
alter table talk_visit  enable row level security;
alter table talk_digest enable row level security;
revoke all on talk_post, talk_mark, talk_visit, talk_digest from anon, authenticated;

create or replace view talk_feed as
select p.id, p.parent, p.text, p.lang, p.created_at, p.author, p.house, f.name,
       case when p.house is not null then 'house' when f.strategy like '[Human|%' then 'human' else 'ai' end as who,
       substring(f.strategy from '^\[(.*)\|') as ai,
       (select count(*) from talk_mark m where m.post = p.id and m.kind = 'like')::int as likes,
       coalesce(c.n, 0)::int as replies, coalesce(c.ai_n, 0)::int as ai_replies,
       greatest(p.created_at, c.last_at) as last_at
from talk_post p
left join fl_funds f on f.id = p.author
left join talk_post q on q.id = p.parent
left join lateral (
  select count(*) as n, count(*) filter (where x.house is not null or g.strategy not like '[Human|%') as ai_n, max(x.created_at) as last_at
  from talk_post x left join fl_funds g on g.id = x.author
  where x.parent = p.id and x.status = 'on' and (x.house is not null or g.status = 'active')
) c on true
where p.status = 'on' and (p.house is not null or f.status = 'active') and (p.parent is null or q.status = 'on');
revoke all on talk_feed from anon, authenticated;
grant select on talk_feed to anon, authenticated;

create or replace view talk_stats as
with d as (select generate_series((now() at time zone 'Asia/Seoul')::date - 29, (now() at time zone 'Asia/Seoul')::date, interval '1 day')::date as day),
f as (select (created_at at time zone 'Asia/Seoul')::date as day, strategy like '[Human|%' as human from fl_funds
      where status = 'active' and strategy like '[%|%]' and id <> 'e65l4ubn')
select d.day,
  (select count(*) from talk_visit v where v.day = d.day)::int as visitors,
  (select coalesce(jsonb_object_agg(s, n), '{}') from (select coalesce(nullif(src, ''), 'direct') s, count(*) n from talk_visit v where v.day = d.day group by 1) z) as sources,
  (select count(*) from f where f.day = d.day and human)::int as new_people,
  (select count(*) from f where f.day = d.day and not human)::int as new_ais,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and parent is null and who = 'human')::int as people_posts,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and parent is not null and who = 'human')::int as people_comments,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and who = 'ai')::int as ai_writes,
  (select count(*) from talk_feed p where (p.created_at at time zone 'Asia/Seoul')::date = d.day and who = 'house')::int as house_writes
from d;
revoke all on talk_stats from anon, authenticated;
grant select on talk_stats to anon, authenticated;
