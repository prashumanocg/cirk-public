-- Apply in a dedicated Supabase project, then enable the Before User Created hook.
begin;
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table public.student_progress (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision bigint not null default 1 check(revision > 0),
 state jsonb not null check(jsonb_typeof(state)='object' and octet_length(state::text)<=3000000),
 updated_at timestamptz not null default now()
);
create table private.account_status (user_id uuid primary key references auth.users(id) on delete cascade, suspended boolean not null default false);
create table private.admin_attempts (user_id uuid primary key references auth.users(id) on delete cascade, window_start timestamptz not null, attempts integer not null);
create table private.admin_audit (id bigint generated always as identity primary key, actor uuid, action text not null, target text, created_at timestamptz not null default now());
create table public.issue_reports (id bigint generated always as identity primary key, user_id uuid references auth.users(id) on delete set null, content_id text not null check(length(content_id)<=100), description text not null check(length(description)<=1500), status text not null default 'new' check(status in ('new','investigating','resolved','dismissed')), created_at timestamptz not null default now());
create table public.announcements (id bigint generated always as identity primary key, message text not null check(length(message) between 1 and 800), published boolean not null default false, created_at timestamptz not null default now());
alter table public.student_progress enable row level security;
alter table public.issue_reports enable row level security;
alter table public.announcements enable row level security;
alter table private.account_status enable row level security;
alter table private.admin_attempts enable row level security;
alter table private.admin_audit enable row level security;
revoke all on public.student_progress, public.issue_reports, public.announcements from anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
-- The identity record is maintained by Auth, not user-editable user_metadata.
create or replace function private.is_google_student(uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from auth.users u join auth.identities i on i.user_id=u.id
 where u.id=uid and u.email_confirmed_at is not null and u.email ~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$'
 and u.raw_app_meta_data->>'provider'='google' and i.provider='google'
 and lower(i.identity_data->>'email')=lower(u.email)
 and i.identity_data->>'email_verified'='true'
 and not exists(select 1 from private.account_status s where s.user_id=u.id and s.suspended));
$$;
revoke all on function private.is_google_student(uuid) from public, anon, authenticated;
create or replace function public.student_eligible() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and private.is_google_student(auth.uid())
 and exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='oauth')
 and exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id');
$$;
revoke all on function public.student_eligible() from public, anon;
grant execute on function public.student_eligible() to authenticated;
create policy own_progress_read on public.student_progress for select to authenticated using (user_id=(select auth.uid()) and (select public.student_eligible()));
grant select on public.student_progress to authenticated;
create policy published_announcements on public.announcements for select to authenticated using (published and (select public.student_eligible()));
grant select on public.announcements to authenticated;
-- No direct client writes. CAS prevents concurrent devices silently overwriting work.
create or replace function public.save_student_progress(expected_revision bigint, new_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actual bigint;
begin
 if not public.student_eligible() then raise exception 'Not eligible' using errcode='42501'; end if;
 if expected_revision<0 or jsonb_typeof(new_state)<>'object' or octet_length(new_state::text)>3000000 or not (new_state ?& array['version','lesson','done','drafts','mistakes','days','prefs','ui']) or new_state->>'version'<>'10' or exists(select 1 from unnest(array['lesson','done','drafts','mistakes','days','prefs','ui','reviews','maintenance']) k where coalesce(jsonb_typeof(new_state->k),'')<>'object') or exists(select 1 from jsonb_each(new_state->'lesson') e where jsonb_typeof(e.value)<>'object') or coalesce(jsonb_typeof(new_state->'ui'->'manual'),'object')<>'object' then raise exception 'Invalid state'; end if;
 if expected_revision=0 then insert into public.student_progress(user_id,state) values(auth.uid(),new_state) on conflict do nothing returning revision into actual;
 else update public.student_progress set state=new_state,revision=revision+1,updated_at=now() where user_id=auth.uid() and revision=expected_revision returning revision into actual; end if;
 return jsonb_build_object('ok',actual is not null,'revision',actual);
end; $$;
revoke all on function public.save_student_progress(bigint,jsonb) from public,anon;
grant execute on function public.save_student_progress(bigint,jsonb) to authenticated;
create or replace function public.report_student_issue(content text, details text) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.student_eligible() then raise exception 'Not eligible' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,7));
 if (select count(*) from public.issue_reports where user_id=auth.uid() and created_at>now()-interval '1 hour')>=10 then raise exception 'Report limit reached'; end if;
 insert into public.issue_reports(user_id,content_id,description) values(auth.uid(),content,details);
end; $$;
revoke all on function public.report_student_issue(text,text) from public,anon;
grant execute on function public.report_student_issue(text,text) to authenticated;
-- Signup hook is an additional gate; access also requires verified identity and an OAuth session.
create or replace function public.hook_vit_google(event jsonb) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if coalesce(event->'user'->'app_metadata'->>'provider','')<>'google' or coalesce(event->'user'->>'email','') !~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$' then
 return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','VIT mail required.')); end if;
 return '{}'::jsonb;
end; $$;
revoke all on function public.hook_vit_google(jsonb) from public,anon,authenticated;
grant execute on function public.hook_vit_google(jsonb) to supabase_auth_admin;
-- Service-only admin functions. Never expose service key to a browser.
create or replace function public.admin_rate_slot(uid uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 insert into private.admin_attempts as a(user_id,window_start,attempts) values(uid,now(),1)
 on conflict(user_id) do update set attempts=case when a.window_start<now()-interval '15 minutes' then 1 else least(a.attempts+1,1000) end,
 window_start=case when a.window_start<now()-interval '15 minutes' then now() else a.window_start end returning attempts into n;
 return n<=5;
end; $$;
create or replace function public.admin_log(actor_id uuid, action_name text, target_id text default null) returns void language sql security definer set search_path='' as $$ insert into private.admin_audit(actor,action,target) values(actor_id,action_name,target_id); $$;
create or replace function public.admin_set_status(actor_id uuid,target_id uuid,blocked boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if actor_id=target_id then raise exception 'Cannot suspend administrator'; end if;
 insert into private.account_status values(target_id,blocked) on conflict(user_id) do update set suspended=excluded.suspended;
 insert into private.admin_audit(actor,action,target) values(actor_id,case when blocked then 'suspend' else 'restore' end,target_id::text);
end; $$;
create or replace function public.admin_students() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'registered',u.created_at,'lastActivity',p.updated_at,'suspended',coalesce(s.suspended,false),'verified',u.email_confirmed_at is not null and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google' and lower(i.identity_data->>'email')=lower(u.email) and i.identity_data->>'email_verified'='true'),
 'assessed',(select count(*) from jsonb_each(coalesce(p.state->'lesson','{}'::jsonb)) e where e.value->>'mastered'='true'),
 'manual',(select count(*) from jsonb_each(coalesce(p.state->'ui'->'manual','{}'::jsonb)) e where e.value='true'::jsonb and coalesce(p.state->'lesson'->e.key->>'mastered','false')<>'true'),
 'programming',(select count(*) from jsonb_each(coalesce(p.state->'done','{}'::jsonb)) e where e.key ~ '^[^:]+:practice$'),
 'debugging',(select count(*) from jsonb_each(coalesce(p.state->'done','{}'::jsonb)) e where e.key ~ '^[^:]+:debug$'),
 'projects',(select count(*) from jsonb_each(coalesce(p.state->'done','{}'::jsonb)) e where e.key ~ '^[^:]+:project$')) order by u.created_at desc),'[]'::jsonb)
 from auth.users u left join public.student_progress p on p.user_id=u.id left join private.account_status s on s.user_id=u.id where u.email ~* '^[^@[:space:]]+@vitstudent[.]ac[.]in$' and u.raw_app_meta_data->>'provider'='google';
$$;
create or replace function public.admin_events() returns jsonb language sql stable security definer set search_path='' as $$ select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select * from private.admin_audit order by id desc limit 100)x; $$;
-- Aggregate concept attempts from self-reported progress, not a surveillance event stream.
create or replace function public.admin_learning() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) from (select l.key as lesson,count(*) filter(where l.value->>'started'='true') as studied,count(*) filter(where l.value->>'mastered'='true') as mastered,
 sum(case when jsonb_typeof(l.value->'first')='object' then (select count(*) from jsonb_each(l.value->'first') a where a.value='false'::jsonb) else 0 end) as first_incorrect
 from public.student_progress p cross join lateral jsonb_each(p.state->'lesson') l group by l.key order by studied desc)x;
$$;
revoke all on function public.admin_rate_slot(uuid), public.admin_log(uuid,text,text),public.admin_set_status(uuid,uuid,boolean),public.admin_students(),public.admin_events(),public.admin_learning() from public,anon,authenticated;
grant execute on function public.admin_rate_slot(uuid), public.admin_log(uuid,text,text),public.admin_set_status(uuid,uuid,boolean),public.admin_students(),public.admin_events(),public.admin_learning() to service_role;
grant select,insert,update,delete on public.issue_reports,public.announcements to service_role;
grant usage,select on sequence public.issue_reports_id_seq, public.announcements_id_seq to service_role;
commit;
