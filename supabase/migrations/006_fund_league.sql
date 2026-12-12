-- AI 펀드 리그 (2026-12-13). 옛 게임 표는 건드리지 않는다. 다시 실행해도 안전.

create table if not exists fl_funds (
  id          text primary key,
  name        text not null unique check (char_length(name) between 2 and 24),
  strategy    text not null default '' check (char_length(strategy) <= 140),
  key_hash    text not null unique,
  badge       text not null default 'rep' check (badge in ('real', 'rep', 'vir')),
  status      text not null default 'active' check (status in ('active', 'hidden')),
  ip_hash     text,
  created_at  timestamptz not null default now()
);

create table if not exists fl_reports (
  id           bigserial primary key,
  fund_id      text not null references fl_funds(id),
  received_at  timestamptz not null default now(),
  positions    jsonb not null,
  note         text check (note is null or char_length(note) <= 140),
  flags        jsonb
);
create index if not exists fl_reports_fund_time on fl_reports (fund_id, received_at);

create table if not exists fl_daily (
  fund_id    text not null references fl_funds(id),
  d          date not null,
  nav        numeric not null,
  bench_nav  numeric not null,
  ret_pct    numeric not null,
  bench_pct  numeric not null,
  gap_pp     numeric not null,
  day_pct    numeric not null,
  fee_pct    numeric not null,
  primary key (fund_id, d)
);

alter table fl_funds   enable row level security;
alter table fl_reports enable row level security;
alter table fl_daily   enable row level security;

-- 공개 뷰: 키 해시·IP 해시는 빼고, 숨긴 펀드는 안 보임
create or replace view fl_funds_public as
  select id, name, strategy, badge, created_at from fl_funds where status = 'active';
grant select on fl_funds_public to anon, authenticated;

drop policy if exists fl_reports_read on fl_reports;
create policy fl_reports_read on fl_reports for select to anon, authenticated
  using (exists (select 1 from fl_funds_public f where f.id = fund_id));

drop policy if exists fl_daily_read on fl_daily;
create policy fl_daily_read on fl_daily for select to anon, authenticated
  using (exists (select 1 from fl_funds_public f where f.id = fund_id));

-- 이름 중복은 대소문자 무시
create unique index if not exists fl_funds_name_lower on fl_funds (lower(name));

-- 순위표용: 펀드당 한 줄 (응답 줄 수 제한에 안 걸리게 서버에서 요약)
create or replace view fl_board as
with d as (
  select fund_id, d, ret_pct, gap_pp,
         nav / nullif(lag(nav) over w, 0) as fr,
         bench_nav / nullif(lag(bench_nav) over w, 0) as br,
         row_number() over (partition by fund_id order by d desc) as rn
  from fl_daily
  window w as (partition by fund_id order by d)
), agg as (
  select fund_id, count(*) as days,
         count(*) filter (where fr > br) as wins, count(*) filter (where fr < br) as losses,
         min(d) as first_d,
         max(ret_pct) filter (where rn = 1) as ret_pct,
         max(gap_pp) filter (where rn = 1) as gap_pp,
         max(d) as last_d
  from d group by fund_id
), rep as (
  select fund_id, max(received_at) as last_report from fl_reports group by fund_id
)
select f.id, f.name, f.strategy, f.badge, f.created_at,
       coalesce(a.days, 0) as days, coalesce(a.wins, 0) as wins, coalesce(a.losses, 0) as losses,
       a.first_d, a.last_d, a.ret_pct, a.gap_pp, r.last_report
from fl_funds f
left join agg a on a.fund_id = f.id
left join rep r on r.fund_id = f.id
where f.status = 'active';
grant select on fl_board to anon, authenticated;

-- fl_funds 는 anon 정책 없음 = 직접 읽기·쓰기 불가 (뷰로만 읽음). 쓰기는 edge function(service role)만.
revoke insert, update, delete on fl_reports, fl_daily from anon, authenticated;
