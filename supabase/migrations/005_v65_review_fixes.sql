-- C Studio V6.5 review fixes (independent security review, 2026-12-07).
-- Function bodies are copied from 004 with only the marked changes; CREATE OR REPLACE
-- keeps the existing grants. Safe to re-run.
--  * Aggregates promised as "only once at least five students contribute" are now
--    suppressed in SQL, not only in the admin page: questions (n>=5), activities
--    (>=5 learners), compiler error categories (>=5 students, known categories only),
--    per-lesson first-try errors (>=5 students in the lesson).
--  * Activity dates older than 400 days are removed for every account on any save,
--    so inactive accounts age out too.
--  * Admin student list returns registration and last-save as dates, not timestamps.
--  * submit_issue_report re-checks the content id and context format the server
--    enforces, and the V6.3 report_student_issue RPC can no longer be called by students.

create index if not exists activity_days_day on private.activity_days(day);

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
  delete from private.activity_days where day<d-400; -- every account's, so inactive accounts age out too
 end if;
 return jsonb_build_object('ok',actual is not null,'revision',actual,'epoch',ep);
end; $$;

create or replace function public.submit_issue_report(category text, content text, details text, context text) returns bigint language plpgsql security definer set search_path='' as $$
declare new_id bigint;
begin
 if not public.student_eligible() then raise exception 'Not eligible' using errcode='42501'; end if;
 if content is null or length(content) not between 1 and 100 or details is null or length(btrim(details)) not between 1 and 1500 or context is null or length(context)>600
    or content !~ '^(general|[A-Z0-9]{2,5}(:[a-zA-Z0-9-]{1,60})?)$' or context !~ '^[[:alnum:]_ .,:;/()+=-]*$' then raise exception 'Invalid report' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,7));
 if (select count(*) from public.issue_reports where user_id=auth.uid() and created_at>now()-interval '1 hour')>=10 then raise exception 'Report limit reached' using errcode='P0001'; end if;
 insert into public.issue_reports(user_id,category,content_id,description,context) values(auth.uid(),category,content,details,context) returning id into new_id;
 return new_id;
end; $$;

revoke all on function public.report_student_issue(text,text) from public,anon,authenticated;

create or replace function public.admin_students() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'registered',(u.created_at at time zone 'utc')::date,'lastActivity',(p.updated_at at time zone 'utc')::date,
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
  case when count(*)>=5 then sum((select count(*) from jsonb_each(private.obj(l.value->'first')) a where a.value='false'::jsonb)) end as first_incorrect
 from public.student_progress p cross join lateral jsonb_each(private.obj(p.state->'lesson')) l group by l.key order by l.key)x;
$$;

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
 from (select lesson,idx,sum(n) n,sum(first_wrong) first_wrong,sum(revealed) revealed from u group by 1,2) s where n>=5;
$$;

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
  from d group by activity having count(*)>=5) x;
$$;

create or replace function public.admin_diagnostic_stats() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(category,total),'{}'::jsonb) from (
  select c.key as category, sum(least((c.value)::text::numeric,100000))::bigint as total from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'drafts')) e cross join lateral jsonb_each(private.obj(private.obj(e.value->'runs')->'diag')) c
  where jsonb_typeof(c.value)='number' and c.key in ('missing-main','undefined-symbol','implicit-function','undeclared','missing-semicolon','missing-header','type-mismatch','syntax','other') group by c.key having count(distinct p.user_id)>=5) s;
$$;

insert into private.schema_migrations(version,note) values('005_v65_review_fixes','aggregate suppression, activity-date retention, report checks') on conflict do nothing;
