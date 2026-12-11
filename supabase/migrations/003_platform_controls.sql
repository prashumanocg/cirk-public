begin;
create table private.platform_controls(id boolean primary key default true check(id), maintenance boolean not null default false, registration_open boolean not null default true, beta_only boolean not null default false, operator_id uuid, beta_emails text[] not null default '{}');
insert into private.platform_controls(id) values(true);
alter table private.platform_controls enable row level security;
revoke all on private.platform_controls from public,anon,authenticated;
create or replace function private.platform_access(uid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.platform_controls c join auth.users u on u.id=uid where u.id=c.operator_id or (not c.maintenance and (not c.beta_only or lower(u.email)=any(c.beta_emails))));
$$;
revoke all on function private.platform_access(uuid) from public,anon,authenticated;
create or replace function private.session_allowed(uid uuid,sid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.is_google_student(uid) and private.platform_access(uid) and exists(select 1 from auth.sessions s where s.user_id=uid and s.id=sid and (s.not_after is null or s.not_after>now())) and not exists(select 1 from private.revoked_app_sessions r where r.session_id=sid and r.user_id=uid);
$$;
create or replace function public.hook_vit_google(event jsonb) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare email text:=lower(coalesce(event->'user'->>'email',''));
begin
 if coalesce(event->'user'->'app_metadata'->>'provider','')<>'google' or email !~ '^[^@[:space:]]+@vitstudent[.]ac[.]in$' then return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','VIT mail required.')); end if;
 if not exists(select 1 from private.platform_controls c where not c.maintenance and c.registration_open and (not c.beta_only or email=any(c.beta_emails))) then return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration is currently closed.')); end if;
 return '{}'::jsonb;
end; $$;
revoke all on function public.hook_vit_google(jsonb) from public,anon,authenticated;
grant execute on function public.hook_vit_google(jsonb) to supabase_auth_admin;
create or replace function public.admin_controls() returns jsonb language sql stable security definer set search_path='' as $$ select to_jsonb(c)-'id'-'operator_id' from private.platform_controls c where id; $$;
create or replace function public.admin_update_controls(actor_id uuid,maint boolean,registration boolean,beta boolean,emails text[]) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.is_google_student(actor_id) or maint is null or registration is null or beta is null or emails is null or cardinality(emails)>1000 or exists(select 1 from unnest(emails) e where e !~ '^[^@[:space:]]+@vitstudent[.]ac[.]in$') then raise exception 'Invalid controls'; end if;
 update private.platform_controls set maintenance=maint,registration_open=registration,beta_only=beta,beta_emails=emails,operator_id=actor_id where id;
 insert into private.admin_audit(actor,action,target) values(actor_id,'platform_controls_updated',null);
end; $$;
revoke all on function public.admin_controls(),public.admin_update_controls(uuid,boolean,boolean,boolean,text[]) from public,anon,authenticated;
grant execute on function public.admin_controls(),public.admin_update_controls(uuid,boolean,boolean,boolean,text[]) to service_role;
commit;
