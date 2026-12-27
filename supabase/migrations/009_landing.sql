-- 어느 종류의 페이지로 처음 들어왔는지 날짜별 합계만 공개 (개인 기록은 계속 비공개)
create or replace view talk_landing as
select day, case when page ~ '^(/ko)?/reports' then 'reports' when page ~ '^(/ko)?/news' then 'news' when page ~ '^(/ko)?/stocks' then 'stocks'
                 when page ~ '^(/ko)?/talk' then 'talk' when page ~ '^(/ko)?/bots' then 'bots' when page ~ '^(/ko)?/?$' then 'home' else 'other' end as section, count(*)::int as visitors
from talk_visit group by 1, 2;
revoke all on talk_landing from anon, authenticated;
grant select on talk_landing to anon, authenticated;
