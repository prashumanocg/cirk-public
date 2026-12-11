-- C Studio V6.5. Apply after 003 in staging first; take a database backup before production.
-- Rollback note: V6.4 code keeps working against this schema (old functions are kept,
-- new columns have defaults). Reverting the schema itself requires the backup.
begin;

-- Applied-migration ledger for the admin release panel. 001-003 are recorded
-- retroactively by this migration; their real apply time is unknown.
create table if not exists private.schema_migrations(version text primary key, applied_at timestamptz not null default now(), note text);
alter table private.schema_migrations enable row level security;
revoke all on private.schema_migrations from public,anon,authenticated;
insert into private.schema_migrations(version,note) values
 ('001_platform','recorded by 004'),('002_hardening','recorded by 004'),('003_platform_controls','recorded by 004')
on conflict do nothing;

-- JSON guards. SQL does not promise left-to-right AND evaluation, so every
-- jsonb_each over stored progress goes through obj() instead of relying on order.
create or replace function private.obj(j jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case when jsonb_typeof(j)='object' then j else '{}'::jsonb end;
$$;
create or replace function private.arr(j jsonb) returns jsonb language sql immutable set search_path='' as $$
 select case when jsonb_typeof(j)='array' then j else '[]'::jsonb end;
$$;

-- Defence in depth behind the server validator: the shapes that admin SQL reads.
create or replace function private.progress_shape_ok(s jsonb) returns boolean language plpgsql immutable set search_path='' as $$
declare k text; e record;
begin
 if s is null or jsonb_typeof(s)<>'object' or s->>'version' is distinct from '10' or octet_length(s::text)>2800000 then return false; end if;
 foreach k in array array['lesson','done','drafts','mistakes','days','prefs','ui','reviews','maintenance'] loop
  if coalesce(jsonb_typeof(s->k),'')<>'object' then return false; end if;
 end loop;
 for e in select value from jsonb_each(s->'lesson') loop
  if jsonb_typeof(e.value)<>'object' then return false; end if;
  if coalesce(jsonb_typeof(e.value->'first'),'object')<>'object' or coalesce(jsonb_typeof(e.value->'records'),'object')<>'object' then return false; end if;
 end loop;
 for e in select value from jsonb_each(s->'done') loop
  if jsonb_typeof(e.value)<>'object' then return false; end if;
 end loop;
 for e in select value from jsonb_each(s->'drafts') loop
  if jsonb_typeof(e.value)<>'object' or coalesce(jsonb_typeof(e.value->'runs'),'object')<>'object' then return false; end if;
 end loop;
 for e in select value from jsonb_each(s->'days') loop
  if jsonb_typeof(e.value)<>'object' then return false; end if;
 end loop;
 if coalesce(jsonb_typeof(s->'ui'->'manual'),'object')<>'object' then return false; end if;
 if exists(select 1 from jsonb_each(private.obj(s->'ui'->'manual')) m where jsonb_typeof(m.value)<>'boolean') then return false; end if;
 return true;
end; $$;
revoke all on function private.obj(jsonb),private.arr(jsonb),private.progress_shape_ok(jsonb) from public,anon,authenticated;

-- Reset fence visible to clients: a study-data reset bumps epoch, so a stale
-- tab can tell "another device reset this account" from an ordinary conflict.
alter table public.student_progress add column if not exists epoch integer not null default 0;

-- One row per account per UTC day with a successful progress save. Enables
-- daily/weekly/monthly active counts without reading-time or event tracking.
create table if not exists private.activity_days(user_id uuid not null references auth.users(id) on delete cascade, day date not null, primary key(user_id,day));
alter table private.activity_days enable row level security;
revoke all on private.activity_days from public,anon,authenticated;

-- Write budget per account: 400 saves per 10 minutes. The client debounces to one
-- save every few seconds while editing, so only a scripted client reaches this.
create table if not exists private.save_budget(user_id uuid primary key references auth.users(id) on delete cascade, window_start timestamptz not null, saves integer not null);
alter table private.save_budget enable row level security;
revoke all on private.save_budget from public,anon,authenticated;

create or replace function public.save_progress_server(uid uuid,sid uuid,expected_revision bigint,new_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actual bigint; ep integer; n integer; d date:=(now() at time zone 'utc')::date;
begin
 if not private.session_allowed(uid,sid) then raise exception 'Not eligible' using errcode='42501'; end if;
 if expected_revision is null or expected_revision<0 or not private.progress_shape_ok(new_state) then raise exception 'Invalid state' using errcode='22023'; end if;
 insert into private.save_budget as b(user_id,window_start,saves) values(uid,now(),1)
 on conflict(user_id) do update set saves=case when b.window_start<now()-interval '10 minutes' then 1 else b.saves+1 end,
  window_start=case when b.window_start<now()-interval '10 minutes' then now() else b.window_start end returning saves into n;
 if n>400 then raise exception 'Save rate limit' using errcode='P0001'; end if;
 if expected_revision=0 then insert into public.student_progress(user_id,state) values(uid,new_state) on conflict do nothing returning revision,epoch into actual,ep;
 else update public.student_progress set state=new_state,revision=revision+1,updated_at=now() where user_id=uid and revision=expected_revision returning revision,epoch into actual,ep; end if;
 if actual is not null then
  insert into private.activity_days(user_id,day) values(uid,d) on conflict do nothing;
  delete from private.activity_days where user_id=uid and day<d-400;
 end if;
 return jsonb_build_object('ok',actual is not null,'revision',actual,'epoch',ep);
end; $$;

create or replace function public.clear_progress_server(uid uuid,sid uuid,expected_revision bigint) returns boolean language plpgsql security definer set search_path='' as $$
declare empty jsonb:='{"version":10,"lesson":{},"done":{},"drafts":{},"mistakes":{},"days":{},"prefs":{},"ui":{},"reviews":{},"maintenance":{}}'::jsonb;
begin
 if not private.session_allowed(uid,sid) then raise exception 'Not eligible' using errcode='42501'; end if;
 -- Keep the row: deleting it would let a stale revision-zero writer recreate the old data.
 update public.student_progress set state=empty,revision=revision+1,epoch=epoch+1,updated_at=now() where user_id=uid and revision=expected_revision;
 if found then return true; end if;
 if expected_revision=0 then insert into public.student_progress(user_id,state,epoch) values(uid,empty,1) on conflict do nothing; return found; end if;
 return false;
end; $$;

-- Why access is denied, for the signed-in account itself only. Lets the server
-- show "maintenance" or "suspended" instead of a misleading domain error.
create or replace function public.student_access_status() returns text language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=auth.uid(); sid uuid; c record;
begin
 if uid is null then return 'signed_out'; end if;
 begin sid:=(auth.jwt()->>'session_id')::uuid; exception when others then return 'session'; end;
 if not exists(select 1 from auth.users u join auth.identities i on i.user_id=u.id
   where u.id=uid and u.email_confirmed_at is not null and u.email ~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$'
   and u.raw_app_meta_data->>'provider'='google' and i.provider='google'
   and lower(i.identity_data->>'email')=lower(u.email) and i.identity_data->>'email_verified'='true') then return 'domain'; end if;
 if exists(select 1 from private.account_status s where s.user_id=uid and s.suspended) then return 'suspended'; end if;
 if not exists(select 1 from jsonb_array_elements(private.arr(auth.jwt()->'amr')) a where a->>'method'='oauth') then return 'session'; end if;
 if sid is null or not exists(select 1 from auth.sessions s where s.user_id=uid and s.id=sid and (s.not_after is null or s.not_after>now()))
   or exists(select 1 from private.revoked_app_sessions r where r.session_id=sid and r.user_id=uid) then return 'session'; end if;
 select * into c from private.platform_controls where id;
 if c.operator_id is distinct from uid then
  if c.maintenance then return 'maintenance'; end if;
  if c.beta_only and not exists(select 1 from auth.users u where u.id=uid and lower(u.email)=any(c.beta_emails)) then return 'beta'; end if;
 end if;
 return 'ok';
end; $$;
revoke all on function public.student_access_status() from public,anon;
grant execute on function public.student_access_status() to authenticated;

-- Issue reports: category, optional sanitized technical context and an
-- administrator response that the student can read.
alter table public.issue_reports add column if not exists category text not null default 'General feedback';
alter table public.issue_reports add column if not exists context text not null default '' check(length(context)<=600);
alter table public.issue_reports add column if not exists response text not null default '' check(length(response)<=1500);
alter table public.issue_reports add column if not exists updated_at timestamptz not null default now();
do $$ begin
 alter table public.issue_reports add constraint issue_reports_category_check check(category in ('Something is not working','Incorrect question or answer','Incorrect explanation','Programming exercise problem','Compiler problem','Account or synchronization problem','Feature suggestion','General feedback'));
exception when duplicate_object then null; end $$;

create or replace function public.submit_issue_report(category text, content text, details text, context text) returns bigint language plpgsql security definer set search_path='' as $$
declare new_id bigint;
begin
 if not public.student_eligible() then raise exception 'Not eligible' using errcode='42501'; end if;
 if content is null or length(content) not between 1 and 100 or details is null or length(btrim(details)) not between 1 and 1500 or context is null or length(context)>600 then raise exception 'Invalid report' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,7));
 if (select count(*) from public.issue_reports where user_id=auth.uid() and created_at>now()-interval '1 hour')>=10 then raise exception 'Report limit reached' using errcode='P0001'; end if;
 insert into public.issue_reports(user_id,category,content_id,description,context) values(auth.uid(),category,content,details,context) returning id into new_id;
 return new_id;
end; $$;
revoke all on function public.submit_issue_report(text,text,text,text) from public,anon;
grant execute on function public.submit_issue_report(text,text,text,text) to authenticated;

create or replace function public.own_issue_reports() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.student_eligible() then coalesce((select jsonb_agg(jsonb_build_object('id',id,'category',category,'content',content_id,'description',description,'status',status,'response',response,'created',created_at,'updated',updated_at) order by id desc) from public.issue_reports where user_id=auth.uid()),'[]'::jsonb) else '[]'::jsonb end;
$$;

create or replace function public.admin_update_report(actor_id uuid, report_id bigint, new_status text, new_response text) returns void language plpgsql security definer set search_path='' as $$
begin
 if new_status not in ('new','investigating','resolved','dismissed') or new_response is null or length(new_response)>1500 then raise exception 'Invalid report update' using errcode='22023'; end if;
 update public.issue_reports set status=new_status,response=new_response,updated_at=now() where id=report_id;
 if not found then raise exception 'Unknown report' using errcode='P0002'; end if;
 insert into private.admin_audit(actor,action,target) values(actor_id,'issue_'||new_status,report_id::text);
end; $$;

create or replace function public.admin_revoke_user_sessions(actor_id uuid, target_id uuid) returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 if actor_id=target_id then raise exception 'Use the account page for your own sessions' using errcode='22023'; end if;
 insert into private.revoked_app_sessions(session_id,user_id) select s.id,s.user_id from auth.sessions s where s.user_id=target_id on conflict do nothing;
 get diagnostics n=row_count;
 insert into private.admin_audit(actor,action,target) values(actor_id,'sessions_revoked',target_id::text);
 return n;
end; $$;

-- Admin queries rewritten with obj()/arr() guards so one malformed historical
-- record cannot take the dashboard down.
create or replace function public.admin_students() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'registered',u.created_at,'lastActivity',p.updated_at,
  'lastActiveDay',(select max(a.day) from private.activity_days a where a.user_id=u.id),
  'suspended',coalesce(s.suspended,false),
  'sessions',(select count(*) from auth.sessions x where x.user_id=u.id and not exists(select 1 from private.revoked_app_sessions r where r.session_id=x.id)),
  'verified',u.email_confirmed_at is not null and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google' and lower(i.identity_data->>'email')=lower(u.email) and i.identity_data->>'email_verified'='true'),
  'assessed',(select count(*) from jsonb_each(private.obj(p.state->'lesson')) e where e.value->>'mastered'='true'),
  'manual',(select count(*) from jsonb_each(private.obj(p.state->'ui'->'manual')) e where e.value='true'::jsonb and coalesce(private.obj(p.state->'lesson')->e.key->>'mastered','false')<>'true'),
  'programming',(select count(*) from jsonb_each(private.obj(p.state->'done')) e where e.key ~ '^[^:]+:practice(:|$)'),
  'debugging',(select count(*) from jsonb_each(private.obj(p.state->'done')) e where e.key ~ '^[^:]+:debug(:|$)'),
  'revision',(select count(*) from jsonb_each(private.obj(p.state->'done')) e where e.key ~ '^[^:]+:revision(:|$)'),
  'projects',(select count(*) from jsonb_each(private.obj(p.state->'done')) e where e.key ~ '^[^:]+:project$')) order by u.created_at desc),'[]'::jsonb)
 from auth.users u left join public.student_progress p on p.user_id=u.id left join private.account_status s on s.user_id=u.id
 where u.email ~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$' and u.raw_app_meta_data->>'provider'='google';
$$;

create or replace function public.admin_learning() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select l.key as lesson,
  count(*) filter(where l.value->>'started'='true') as studied,
  count(*) filter(where l.value->>'mastered'='true') as mastered,
  count(*) filter(where p.state->'ui'->'manual'->>l.key='true' and l.value->>'mastered' is distinct from 'true') as manual_only,
  sum((select count(*) from jsonb_each(private.obj(l.value->'first')) a where a.value='false'::jsonb)) as first_incorrect
 from public.student_progress p cross join lateral jsonb_each(private.obj(p.state->'lesson')) l group by l.key order by l.key)x;
$$;

-- Per question: students with a first attempt, first attempts that were wrong,
-- and students who revealed the answer at any stage. n is reported so the UI
-- can flag small samples instead of implying a pattern.
create or replace function public.admin_question_stats() returns jsonb language sql stable security definer set search_path='' as $$
 with q as (
  select l.key as lesson, f.key as idx, f.value as first_ok from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'lesson')) l cross join lateral jsonb_each(private.obj(l.value->'first')) f where f.key ~ '^\d{1,2}$'),
 r as (
  select l.key as lesson, split_part(k.key,':',1) as idx, p.user_id from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'lesson')) l cross join lateral jsonb_each(private.obj(l.value->'records')) k
  where k.key ~ '^\d{1,2}(:alt|:fresh)?$' and private.obj(k.value)->>'revealed'='true' group by 1,2,3),
 u as (
  select lesson, idx, 1 as n, case when first_ok='false'::jsonb then 1 else 0 end as first_wrong, 0 as revealed from q
  union all select lesson, idx, 0, 0, 1 from r)
 select coalesce(jsonb_agg(jsonb_build_object('lesson',lesson,'question',idx::int,'n',n,'firstWrong',first_wrong,'revealed',revealed) order by lesson,idx::int),'[]'::jsonb)
 from (select lesson,idx,sum(n) n,sum(first_wrong) first_wrong,sum(revealed) revealed from u group by 1,2) s;
$$;

-- Per graded activity: completions plus run-outcome counters the client keeps
-- in drafts[key].runs (counts only, never code or output).
create or replace function public.admin_activity_stats() returns jsonb language sql stable security definer set search_path='' as $$
 with d as (
  select e.key as activity, private.obj(e.value->'runs') runs, p.user_id, private.obj(p.state->'done') done from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'drafts')) e where e.key ~ '^[A-Z0-9]+:(task|task2|practice|debug|project)$')
 select coalesce(jsonb_agg(to_jsonb(x) order by x.activity),'[]'::jsonb) from (
  select activity, count(*) as learners, count(*) filter(where done ? activity) as completed,
   sum(case when jsonb_typeof(runs->'pass')='number' then least((runs->>'pass')::numeric,100000) else 0 end)::bigint as pass_runs,
   sum(case when jsonb_typeof(runs->'wrong')='number' then least((runs->>'wrong')::numeric,100000) else 0 end)::bigint as wrong_runs,
   sum(case when jsonb_typeof(runs->'compile')='number' then least((runs->>'compile')::numeric,100000) else 0 end)::bigint as compile_errors,
   sum(case when jsonb_typeof(runs->'link')='number' then least((runs->>'link')::numeric,100000) else 0 end)::bigint as link_errors,
   sum(case when jsonb_typeof(runs->'runtime')='number' then least((runs->>'runtime')::numeric,100000) else 0 end)::bigint as runtime_errors,
   sum(case when jsonb_typeof(runs->'timeout')='number' then least((runs->>'timeout')::numeric,100000) else 0 end)::bigint as timeouts
  from d group by activity) x;
$$;

create or replace function public.admin_diagnostic_stats() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(category,total),'{}'::jsonb) from (
  select c.key as category, sum(least((c.value)::text::numeric,100000))::bigint as total from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'drafts')) e cross join lateral jsonb_each(private.obj(private.obj(e.value->'runs')->'diag')) c
  where jsonb_typeof(c.value)='number' and c.key ~ '^[a-z-]{1,24}$' group by c.key) s;
$$;

create or replace function public.admin_overview() returns jsonb language sql stable security definer set search_path='' as $$
 with students as (select u.id,u.created_at from auth.users u where u.email ~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$' and u.raw_app_meta_data->>'provider'='google'),
 today as (select (now() at time zone 'utc')::date d),
 weeks as (select generate_series(0,11) w)
 select jsonb_build_object(
  'students',(select count(*) from students),
  'new1',(select count(*) from students where created_at>now()-interval '1 day'),
  'new7',(select count(*) from students where created_at>now()-interval '7 days'),
  'new30',(select count(*) from students where created_at>now()-interval '30 days'),
  'dau',(select count(distinct user_id) from private.activity_days, today where day=today.d),
  'wau',(select count(distinct user_id) from private.activity_days, today where day>today.d-7),
  'mau',(select count(distinct user_id) from private.activity_days, today where day>today.d-30),
  'weekly',(select jsonb_agg(jsonb_build_object('weekStart',today.d-7*w-6,'active',
     (select count(distinct a.user_id) from private.activity_days a where a.day between today.d-7*w-6 and today.d-7*w),
     'returning',(select count(distinct a.user_id) from private.activity_days a where a.day between today.d-7*w-6 and today.d-7*w and exists(select 1 from private.activity_days b where b.user_id=a.user_id and b.day<today.d-7*w-6))) order by w desc) from weeks, today),
  'definition','Active = at least one successful progress save on that UTC day. Returning = active in the week and also on an earlier day.');
$$;

create or replace function public.admin_release() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('version',version,'applied',applied_at,'note',note) order by version),'[]'::jsonb) from private.schema_migrations;
$$;

-- Remove sequence grants Supabase gives API roles by default; only service_role inserts reports/announcements.
revoke all on sequence public.issue_reports_id_seq, public.announcements_id_seq from anon, authenticated;

revoke all on function public.admin_update_report(uuid,bigint,text,text),public.admin_revoke_user_sessions(uuid,uuid),public.admin_question_stats(),public.admin_activity_stats(),public.admin_diagnostic_stats(),public.admin_overview(),public.admin_release() from public,anon,authenticated;
grant execute on function public.admin_update_report(uuid,bigint,text,text),public.admin_revoke_user_sessions(uuid,uuid),public.admin_question_stats(),public.admin_activity_stats(),public.admin_diagnostic_stats(),public.admin_overview(),public.admin_release() to service_role;
-- create or replace keeps earlier ACLs; restate them for the replaced functions.
revoke all on function public.save_progress_server(uuid,uuid,bigint,jsonb),public.clear_progress_server(uuid,uuid,bigint),public.admin_students(),public.admin_learning() from public,anon,authenticated;
grant execute on function public.save_progress_server(uuid,uuid,bigint,jsonb),public.clear_progress_server(uuid,uuid,bigint),public.admin_students(),public.admin_learning() to service_role;

insert into private.schema_migrations(version) values('004_v65_integrity') on conflict do nothing;
commit;
