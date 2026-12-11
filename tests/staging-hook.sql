-- Signup hook checks. Run in the staging project's SQL Editor after migrations
-- 001-005 and before Google sign-in is enabled. Everything runs inside one
-- transaction and is rolled back, so platform controls are left as they were.
-- Success = one result row "STAGING HOOK CHECKS PASSED" with your unchanged controls. Any failure raises
-- "STAGING ASSERTION FAILED: ..." and stops the script.
-- The hook is called directly here; that tests its logic and grants, not that
-- Auth calls it. Confirm that with a real non-VIT Google sign-in later.
-- The same file runs in `npm test` against PGlite.
begin;
do $$
declare
 fn constant text:='public.hook_vit_google(jsonb)';
 e text;
 r jsonb;
 f record;
begin
 -- Who may call it: Supabase Auth only.
 if not has_function_privilege('supabase_auth_admin',fn,'EXECUTE') then raise exception 'STAGING ASSERTION FAILED: supabase_auth_admin cannot execute the hook'; end if;
 if not has_schema_privilege('supabase_auth_admin','public','USAGE') then raise exception 'STAGING ASSERTION FAILED: supabase_auth_admin has no USAGE on schema public'; end if;
 if has_function_privilege('anon',fn,'EXECUTE') or has_function_privilege('authenticated',fn,'EXECUTE') then raise exception 'STAGING ASSERTION FAILED: anon or authenticated can execute the hook'; end if;
 select p.prosecdef,p.proconfig into f from pg_proc p where p.oid=fn::regprocedure;
 if not f.prosecdef or not coalesce(f.proconfig @> array['search_path=""'],false) then raise exception 'STAGING ASSERTION FAILED: hook must be SECURITY DEFINER with an empty search_path (got %, %)',f.prosecdef,f.proconfig; end if;

 -- Restricted staging admission, as configured for the private beta.
 update private.platform_controls set maintenance=false,registration_open=true,beta_only=true,beta_emails=array['first.student@vitstudent.ac.in','mixed.case@vitstudent.ac.in'] where id;

 foreach e in array array['first.student@vitstudent.ac.in','Mixed.Case@VITSTUDENT.AC.IN'] loop
  r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email',e,'app_metadata',jsonb_build_object('provider','google'))));
  if r<>'{}'::jsonb then raise exception 'STAGING ASSERTION FAILED: allow-listed VIT Google account % rejected: %',e,r; end if;
 end loop;

 foreach e in array array['x@gmail.com','x@mail.vitstudent.ac.in','x@vitstudent.ac.in.evil.com','x@vitstudentac.in','x@vit.ac.in','x@vitstudent.ac.in ',' @vitstudent.ac.in',''] loop
  r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email',e,'app_metadata',jsonb_build_object('provider','google'))));
  if r->'error'->>'message' is distinct from 'VIT mail required.' or (r->'error'->>'http_code')::int<>403 then raise exception 'STAGING ASSERTION FAILED: non-VIT address "%" not rejected: %',e,r; end if;
 end loop;

 foreach e in array array['email','github',''] loop
  r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email','first.student@vitstudent.ac.in','app_metadata',jsonb_build_object('provider',e))));
  if r->'error'->>'message' is distinct from 'VIT mail required.' then raise exception 'STAGING ASSERTION FAILED: provider "%" not rejected: %',e,r; end if;
 end loop;
 r:=public.hook_vit_google('{}'::jsonb);
 if r->'error' is null then raise exception 'STAGING ASSERTION FAILED: empty event not rejected'; end if;

 r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email','not.listed@vitstudent.ac.in','app_metadata',jsonb_build_object('provider','google'))));
 if r->'error'->>'message' is distinct from 'Registration is currently closed.' then raise exception 'STAGING ASSERTION FAILED: VIT account outside the beta list admitted: %',r; end if;

 update private.platform_controls set registration_open=false where id;
 r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email','first.student@vitstudent.ac.in','app_metadata',jsonb_build_object('provider','google'))));
 if r->'error' is null then raise exception 'STAGING ASSERTION FAILED: signup admitted while registration is closed'; end if;

 update private.platform_controls set registration_open=true,maintenance=true where id;
 r:=public.hook_vit_google(jsonb_build_object('user',jsonb_build_object('email','first.student@vitstudent.ac.in','app_metadata',jsonb_build_object('provider','google'))));
 if r->'error' is null then raise exception 'STAGING ASSERTION FAILED: signup admitted during maintenance'; end if;

 raise notice 'STAGING HOOK CHECKS PASSED';
end $$;
rollback;
-- Shown only if every check passed; the controls must be unchanged by the rollback.
select 'STAGING HOOK CHECKS PASSED' as result, maintenance, registration_open, beta_only, cardinality(beta_emails) as listed from private.platform_controls;
