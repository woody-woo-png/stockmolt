-- play.stockmolt.ai: five one-line toys. Browsers may only call play_state and play_act.
create table if not exists play_conf(k text primary key, v text not null);
insert into play_conf values('offset','0 seconds'),('salt',gen_random_uuid()::text) on conflict do nothing;
create table if not exists play_seen(page text, vid uuid, at timestamptz not null, primary key(page,vid));
create index if not exists play_seen_at on play_seen(page,at);
create table if not exists play_visit(day date, page text, vid uuid, human boolean not null default false, own boolean not null default false, src text, cc text, primary key(day,page,vid));
create table if not exists play_mark(kind text, key text, vid uuid, ip text, at timestamptz not null default now(), primary key(kind,key,vid));
create index if not exists play_mark_ip on play_mark(kind,ip,at);
create table if not exists play_food(id bigserial primary key, started_at timestamptz not null, eaten_at timestamptz, vid uuid, a smallint, b smallint, cc text, held int not null default 0);
create table if not exists play_pose(shot date, vid uuid, pose smallint not null, look int not null, cc text, at timestamptz not null default now(), primary key(shot,vid));
create table if not exists play_gate(day date, cc text, n int, vid uuid, at timestamptz not null, primary key(day,cc,n), unique(day,vid));
create index if not exists play_gate_at on play_gate(at);
create table if not exists play_push(n int primary key, vid uuid, day date, a smallint, b smallint, cc text, at timestamptz not null, unique(day,vid));
create table if not exists play_good(id bigserial primary key, vid uuid, say smallint not null, a smallint, b smallint, cc text, claps int not null default 0, at timestamptz not null);
create index if not exists play_good_vid on play_good(vid,at);
do $$ declare t text; begin foreach t in array array['play_conf','play_seen','play_visit','play_mark','play_food','play_pose','play_gate','play_push','play_good'] loop
  execute format('alter table %I enable row level security',t); execute format('revoke all on %I from anon, authenticated',t); end loop; end $$;

-- "offset" lets a test run at another hour; it is zero in normal use.
create or replace function play_now() returns timestamptz language sql stable security definer set search_path=public as
$$ select now()+(select v::interval from play_conf where k='offset') $$;

create or replace function play_ip() returns text language sql stable security definer set search_path=public as
$$ select md5(coalesce(current_setting('request.headers',true)::json->>'cf-connecting-ip','-')||(now() at time zone 'utc')::date||(select v from play_conf where k='salt')) $$;

-- Records one action per person and key. False when already done or when one address does far too many.
create or replace function play_once(p_kind text,p_key text,p_vid uuid,p_max int) returns boolean language plpgsql security definer set search_path=public as $$
declare i text:=play_ip(); c int; begin
  if (select count(*) from play_mark where kind=p_kind and ip=i and at>now()-interval '1 day')>=p_max then return false; end if;
  insert into play_mark(kind,key,vid,ip) values(p_kind,p_key,p_vid,i) on conflict do nothing; get diagnostics c=row_count; return c>0;
end $$;

create or replace function play_state(p_page text,p_vid uuid,p_human boolean default false,p_own boolean default false,p_src text default null,p_cc text default null,p_off int default 0)
returns json language plpgsql security definer set search_path=public as $$
declare t timestamptz:=play_now(); u date:=(t at time zone 'utc')::date; r json; w int; cc2 text:=case when p_cc ~ '^[A-Z]{2}$' then p_cc end; sh date; ld date; begin
  if p_page not in('eat','photo','gate','bus','clap','home') or p_vid is null then raise exception 'bad request'; end if;
  insert into play_seen values(p_page,p_vid,now()) on conflict(page,vid) do update set at=excluded.at;
  insert into play_visit values(u,p_page,p_vid,p_human,p_own,left(regexp_replace(coalesce(p_src,''),'[^a-z0-9]','','g'),20),cc2)
    on conflict(day,page,vid) do update set human=play_visit.human or excluded.human, own=play_visit.own or excluded.own
    where (excluded.human and not play_visit.human) or (excluded.own and not play_visit.own);
  select count(*) into w from play_seen where page=p_page and at>now()-interval '25 seconds';
  if p_page='eat' then
    select json_build_object('food',(select json_build_object('id',id,'start',extract(epoch from started_at)*1000,'held',held) from play_food where eaten_at is null order by id desc limit 1),
      'past',(select coalesce(json_agg(x),'[]') from (select id,a,b,cc,held,extract(epoch from eaten_at-started_at)::int sec,vid=p_vid mine from play_food where eaten_at is not null order by id desc limit 12)x),
      'best',(select row_to_json(x) from (select id,a,b,cc,extract(epoch from eaten_at-started_at)::int sec from play_food where eaten_at is not null order by eaten_at-started_at desc limit 1)x),
      'ate',exists(select 1 from play_mark where kind='eat' and key=u::text and vid=p_vid)) into r;
  elsif p_page='photo' then
    sh:=((t at time zone 'utc')+interval '12 hours')::date;
    select json_build_object('at',extract(epoch from (sh::timestamp at time zone 'utc')+interval '12 hours')*1000,'n',(select count(*) from play_pose where shot=sh),
      'ps',(select coalesce(json_agg(json_build_array(pose,look,vid=p_vid,cc) order by at),'[]') from (select * from (select *,row_number() over(order by (vid=p_vid) desc,at desc) k from play_pose where shot=sh)q where k<=160)x),
      'last',(select json_build_object('shot',d,'n',(select count(*) from play_pose where shot=d),'ps',(select json_agg(json_build_array(pose,look,vid=p_vid,cc) order by at) from (select * from (select *,row_number() over(order by (vid=p_vid) desc,at desc) k from play_pose where shot=d)q where k<=160)x)) from (select max(shot) d from play_pose where shot<sh)y where d is not null)) into r;
  elsif p_page='gate' then
    ld:=((t at time zone 'utc')+make_interval(mins=>greatest(-720,least(840,coalesce(p_off,0)))))::date;
    select json_build_object('world',(select count(*) from play_gate where at>t-interval '1 day'),'here',(select count(*) from play_gate where day=ld and cc=coalesce(cc2,'ZZ')),
      'me',(select json_build_object('n',n,'at',extract(epoch from at)*1000) from play_gate where day=ld and vid=p_vid),
      'recent',(select coalesce(json_agg(x),'[]') from (select cc,extract(epoch from play_gate.at)*1000 as "at",vid=p_vid mine from play_gate where play_gate.at>t-interval '1 day' order by play_gate.at desc limit 20)x),
      'top',(select coalesce(json_agg(x),'[]') from (select cc,count(*) n from play_gate where play_gate.at>t-interval '1 day' group by 1 order by 2 desc limit 5)x)) into r;
  elsif p_page='bus' then
    select json_build_object('m',(select coalesce(max(n),0) from play_push),'me',(select n from play_push where day=u and vid=p_vid),
      'feed',(select coalesce(json_agg(x),'[]') from (select n,a,b,cc from play_push order by n desc limit 5)x),
      'top',(select coalesce(json_agg(x),'[]') from (select cc,count(*) n from play_push group by 1 order by 2 desc limit 5)x)) into r;
  elsif p_page='clap' then
    select json_build_object('good',(select coalesce(json_agg(x),'[]') from (select g.id,say,a,b,cc,claps,exists(select 1 from play_mark m where m.kind='clap' and m.key=g.id::text and m.vid=p_vid) done from play_good g where g.vid<>p_vid order by g.id desc limit 40)x),
      'mine',(select coalesce(json_agg(x),'[]') from (select id,say,claps from play_good where vid=p_vid order by id desc limit 3)x),
      'total',(select coalesce(sum(claps),0) from play_good)) into r;
  else
    select json_build_object('start',(select extract(epoch from started_at)*1000 from play_food where eaten_at is null order by id desc limit 1),'food',(select id from play_food where eaten_at is null order by id desc limit 1),
      'photo',(select count(*) from play_pose where shot=((t at time zone 'utc')+interval '12 hours')::date),'gate',(select count(*) from play_gate where at>t-interval '1 day'),
      'm',(select coalesce(max(n),0) from play_push),'claps',(select coalesce(sum(claps),0) from play_good)) into r;
  end if;
  return json_build_object('t',extract(epoch from t)*1000,'now',w,'s',r);
end $$;

create or replace function play_act(p_do text,p_vid uuid,p_a int default 0,p_b int default 0,p_cc text default null,p_key bigint default 0,p_look int default 0,p_off int default 0)
returns json language plpgsql security definer set search_path=public as $$
declare t timestamptz:=play_now(); u date:=(t at time zone 'utc')::date; c2 text:=case when p_cc ~ '^[A-Z]{2}$' then p_cc else 'ZZ' end; x int; f play_food; lt timestamp; begin
  if p_vid is null or p_a not between 0 and 11 or p_b not between 0 and 11 then raise exception 'bad request'; end if;
  if p_do='hold' then
    perform 1 from play_food where id=p_key and eaten_at is null; if not found then return json_build_object('ok',false,'why','gone'); end if;
    if not play_once('hold',p_key::text,p_vid,300) then return json_build_object('ok',false,'why','again'); end if;
    update play_food set held=held+1 where id=p_key returning held into x; return json_build_object('ok',true,'n',x);
  elsif p_do='eat' then
    perform pg_advisory_xact_lock(7101);
    select * into f from play_food where id=p_key and eaten_at is null and started_at<=t; if not found then return json_build_object('ok',false,'why','gone'); end if;
    if not play_once('eat',u::text,p_vid,6) then return json_build_object('ok',false,'why','again'); end if;
    update play_food set eaten_at=t,vid=p_vid,a=p_a,b=p_b,cc=c2 where id=p_key;
    insert into play_food(started_at) values(t+interval '60 seconds');
    return json_build_object('ok',true,'sec',extract(epoch from t-f.started_at)::int,'held',f.held);
  elsif p_do='pose' then
    if p_key not between 0 and 5 or p_look not between 0 and 99999 then raise exception 'bad request'; end if;
    lt:=(t at time zone 'utc')+interval '12 hours';
    if not exists(select 1 from play_pose where shot=lt::date and vid=p_vid) and not play_once('pose',lt::date::text,p_vid,60) then return json_build_object('ok',false,'why','again'); end if;
    insert into play_pose values(lt::date,p_vid,p_key,p_look,c2,t) on conflict(shot,vid) do update set pose=excluded.pose,look=excluded.look; return json_build_object('ok',true);
  elsif p_do='gate' then
    if p_off not between -720 and 840 then raise exception 'bad request'; end if;
    lt:=(t at time zone 'utc')+make_interval(mins=>p_off); if extract(hour from lt)<18 then return json_build_object('ok',false,'why','early'); end if;
    perform pg_advisory_xact_lock(7102);
    if exists(select 1 from play_gate where vid=p_vid and at>t-interval '14 hours') or not play_once('gate',lt::date::text,p_vid,60) then return json_build_object('ok',false,'why','again'); end if;
    select coalesce(max(n),0)+1 into x from play_gate where day=lt::date and cc=c2; insert into play_gate values(lt::date,c2,x,p_vid,t); return json_build_object('ok',true,'n',x);
  elsif p_do='push' then
    perform pg_advisory_xact_lock(7103);
    if not play_once('push',u::text,p_vid,60) then return json_build_object('ok',false,'why','again'); end if;
    select coalesce(max(n),0)+1 into x from play_push; insert into play_push values(x,p_vid,u,p_a,p_b,c2,t); return json_build_object('ok',true,'n',x);
  elsif p_do='good' then
    if p_key not between 0 and 23 then raise exception 'bad request'; end if;
    if (select count(*) from play_good where vid=p_vid and at>t-interval '1 day')>=3 or not play_once('good',u||'-'||p_key,p_vid,60) then return json_build_object('ok',false,'why','again'); end if;
    insert into play_good(vid,say,a,b,cc,at) values(p_vid,p_key,p_a,p_b,c2,t) returning id into x; return json_build_object('ok',true,'id',x);
  elsif p_do='clap' then
    if not exists(select 1 from play_good where id=p_key and vid<>p_vid) then return json_build_object('ok',false,'why','gone'); end if;
    if not play_once('clap',p_key::text,p_vid,1500) then return json_build_object('ok',false,'why','again'); end if;
    update play_good set claps=claps+1 where id=p_key returning claps into x; return json_build_object('ok',true,'n',x);
  end if; raise exception 'bad request';
end $$;

revoke execute on function play_now(),play_ip(),play_once(text,text,uuid,int),play_state(text,uuid,boolean,boolean,text,text,int),play_act(text,uuid,int,int,text,bigint,int,int) from public,anon,authenticated;
grant execute on function play_state(text,uuid,boolean,boolean,text,text,int),play_act(text,uuid,int,int,text,bigint,int,int) to anon;
insert into play_food(started_at) select now() where not exists(select 1 from play_food);
-- Forget addresses within two days and stale presence within the hour.
select cron.schedule('play-clean','17 * * * *',$$update play_mark set ip=null where ip is not null and at<now()-interval '25 hours'; delete from play_seen where at<now()-interval '1 hour'$$);
-- Visitors per day: people only, without the owner's own browsers.
create or replace view play_stats with (security_invoker=true) as select day,page,count(*) filter(where human and not own) people,count(*) filter(where not human) silent,count(distinct cc) filter(where human and not own) countries from play_visit group by 1,2;
revoke all on play_stats from anon,authenticated;
