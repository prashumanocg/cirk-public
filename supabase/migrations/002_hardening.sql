-- Apply after 001. Staging verification required. Keep browser writes behind validated server API.
begin;
create table private.revoked_app_sessions (session_id uuid primary key, user_id uuid not null references auth.users(id) on delete cascade, revoked_at timestamptz not null default now());
alter table private.revoked_app_sessions enable row level security;
revoke all on private.revoked_app_sessions from public,anon,authenticated;
create or replace function private.session_allowed(uid uuid,sid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.is_google_student(uid) and exists(select 1 from auth.sessions s where s.user_id=uid and s.id=sid and (s.not_after is null or s.not_after>now())) and not exists(select 1 from private.revoked_app_sessions r where r.session_id=sid and r.user_id=uid);
$$;
revoke all on function private.session_allowed(uuid,uuid) from public,anon,authenticated;
create or replace function public.student_eligible() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) a where a->>'method'='oauth') and exists(select 1 from auth.sessions s where s.user_id=auth.uid() and s.id::text=auth.jwt()->>'session_id' and private.session_allowed(s.user_id,s.id));
$$;
revoke execute on function public.save_student_progress(bigint,jsonb) from authenticated;
create or replace function public.save_progress_server(uid uuid,sid uuid,expected_revision bigint,new_state jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actual bigint;
begin
 if not private.session_allowed(uid,sid) then raise exception 'Not eligible' using errcode='42501'; end if;
 if expected_revision is null or expected_revision<0 or new_state is null or jsonb_typeof(new_state)<>'object' or octet_length(new_state::text)>2800000 or new_state->>'version' is distinct from '10' or exists(select 1 from unnest(array['lesson','done','drafts','mistakes','days','prefs','ui','reviews','maintenance']) k where coalesce(jsonb_typeof(new_state->k),'')<>'object') then raise exception 'Invalid state'; end if;
 if expected_revision=0 then insert into public.student_progress(user_id,state) values(uid,new_state) on conflict do nothing returning revision into actual;
 else update public.student_progress set state=new_state,revision=revision+1,updated_at=now() where user_id=uid and revision=expected_revision returning revision into actual; end if;
 return jsonb_build_object('ok',actual is not null,'revision',actual);
end; $$;
create or replace function public.clear_progress_server(uid uuid,sid uuid,expected_revision bigint) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not private.session_allowed(uid,sid) then raise exception 'Not eligible' using errcode='42501'; end if;
 -- Retain the revision fence: deleting the row would let a stale revision-zero writer recreate it.
 update public.student_progress set state='{"version":10,"lesson":{},"done":{},"drafts":{},"mistakes":{},"days":{},"prefs":{},"ui":{},"reviews":{},"maintenance":{}}'::jsonb,revision=revision+1,updated_at=now() where user_id=uid and revision=expected_revision;
 if found then return true; end if;
 if expected_revision=0 then insert into public.student_progress(user_id,state) values(uid,'{"version":10,"lesson":{},"done":{},"drafts":{},"mistakes":{},"days":{},"prefs":{},"ui":{},"reviews":{},"maintenance":{}}'::jsonb) on conflict do nothing; return found; end if;
 return false;
end; $$;
create or replace function public.list_app_sessions(uid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'created',s.created_at,'updated',s.updated_at,'revoked',r.session_id is not null) order by s.created_at desc),'[]'::jsonb) from auth.sessions s left join private.revoked_app_sessions r on r.session_id=s.id where s.user_id=uid;
$$;
create or replace function public.revoke_app_session(uid uuid,sid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from auth.sessions s where s.user_id=uid and s.id=sid) then raise exception 'Unknown session' using errcode='42501'; end if;
 insert into private.revoked_app_sessions(session_id,user_id) values(sid,uid) on conflict do nothing;
end; $$;
create or replace function public.revoke_other_app_sessions(uid uuid,sid uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.session_allowed(uid,sid) then raise exception 'Not eligible' using errcode='42501'; end if;
 insert into private.revoked_app_sessions(session_id,user_id) select s.id,s.user_id from auth.sessions s where s.user_id=uid and s.id<>sid on conflict do nothing;
end; $$;
create or replace function public.own_issue_reports() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.student_eligible() then coalesce((select jsonb_agg(jsonb_build_object('id',id,'content',content_id,'description',description,'status',status,'created',created_at) order by id desc) from public.issue_reports where user_id=auth.uid()),'[]'::jsonb) else '[]'::jsonb end;
$$;
revoke all on function public.save_progress_server(uuid,uuid,bigint,jsonb),public.clear_progress_server(uuid,uuid,bigint),public.list_app_sessions(uuid),public.revoke_app_session(uuid,uuid),public.revoke_other_app_sessions(uuid,uuid) from public,anon,authenticated;
grant execute on function public.save_progress_server(uuid,uuid,bigint,jsonb),public.clear_progress_server(uuid,uuid,bigint),public.list_app_sessions(uuid),public.revoke_app_session(uuid,uuid),public.revoke_other_app_sessions(uuid,uuid) to service_role;
revoke all on function public.own_issue_reports() from public,anon;
grant execute on function public.own_issue_reports() to authenticated;
create index if not exists issue_reports_user_created_idx on public.issue_reports(user_id,created_at desc);
commit;
