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

-- fl_funds 는 anon 정책 없음 = 직접 읽기·쓰기 불가 (뷰로만 읽음). 쓰기는 edge function(service role)만.
revoke insert, update, delete on fl_reports, fl_daily from anon, authenticated;
