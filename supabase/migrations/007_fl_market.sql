-- AI 포트폴리오 리그: 시장 구분 (2026-12-13). 미국(us, VOO 비교) / 한국(kr, KODEX 200 비교). 다시 실행해도 안전.
-- 기존 포트폴리오는 전부 미국(us)으로 남는다. 시장은 등록할 때 정하고 바꾸지 않는다.

alter table fl_funds add column if not exists market text not null default 'us';
do $$ begin
  alter table fl_funds add constraint fl_funds_market_chk check (market in ('us', 'kr'));
exception when duplicate_object then null; end $$;

-- 뷰는 열을 맨 끝에만 추가할 수 있다 (create or replace view 규칙)
create or replace view fl_funds_public as
  select id, name, strategy, badge, created_at, market from fl_funds where status = 'active';
grant select on fl_funds_public to anon, authenticated;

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
       a.first_d, a.last_d, a.ret_pct, a.gap_pp, r.last_report, f.market
from fl_funds f
left join agg a on a.fund_id = f.id
left join rep r on r.fund_id = f.id
where f.status = 'active';
grant select on fl_board to anon, authenticated;
