-- Executable staging assertions. Run ONLY in an isolated, migrated staging
-- Supabase project (SQL editor, as postgres). Never on production data.
-- 1. Sign in through /app with two consenting staging accounts A and B so each has a progress row.
-- 2. Replace the four placeholders with their auth user UUIDs and current auth.sessions ids.
-- 3. Run the whole script. Success = it finishes and rolls back. Any violated
--    invariant raises "STAGING ASSERTION FAILED: ..." and stops the script.
-- Impersonated claims test PostgreSQL grants/RLS only. They cannot prove OAuth,
-- JWT validation or the HTTP layer; test those through the browser as well.
-- The same file runs in `npm test` against PGlite with synthetic IDs.
begin;

do $$
declare other_rows int; own_rows int;
begin
 perform set_config('request.jwt.claims','{"sub":"REPLACE_A_UUID","role":"authenticated","session_id":"REPLACE_A_SESSION_UUID","amr":[{"method":"oauth"}]}',true);
 set local role authenticated;
 if public.student_eligible() is not true then raise exception 'STAGING ASSERTION FAILED: account A should be eligible'; end if;
 if public.student_access_status() <> 'ok' then raise exception 'STAGING ASSERTION FAILED: account A access status %',public.student_access_status(); end if;
 select count(*) into other_rows from public.student_progress where user_id='REPLACE_B_UUID'::uuid;
 if other_rows<>0 then raise exception 'STAGING ASSERTION FAILED: A can read B progress'; end if;
 select count(*) into own_rows from public.student_progress where user_id=auth.uid();
 if own_rows<>1 then raise exception 'STAGING ASSERTION FAILED: A should read exactly its own row (got %)',own_rows; end if;
 if has_function_privilege('public.save_student_progress(bigint,jsonb)','EXECUTE')
  or has_function_privilege('public.save_progress_server(uuid,uuid,bigint,jsonb)','EXECUTE')
  or has_function_privilege('public.clear_progress_server(uuid,uuid,bigint)','EXECUTE')
  or has_function_privilege('public.revoke_app_session(uuid,uuid)','EXECUTE')
  or has_function_privilege('public.list_app_sessions(uuid)','EXECUTE')
  or has_function_privilege('public.admin_students()','EXECUTE')
  or has_function_privilege('public.admin_controls()','EXECUTE')
  or has_function_privilege('public.admin_set_status(uuid,uuid,boolean)','EXECUTE')
  or has_function_privilege('public.admin_overview()','EXECUTE')
  or has_function_privilege('public.hook_vit_google(jsonb)','EXECUTE')
 then raise exception 'STAGING ASSERTION FAILED: authenticated role can execute a service-only function'; end if;
 if has_table_privilege('public.student_progress','INSERT') or has_table_privilege('public.student_progress','UPDATE') or has_table_privilege('public.student_progress','DELETE')
  or has_table_privilege('public.issue_reports','SELECT') or has_table_privilege('public.issue_reports','INSERT')
  or has_schema_privilege('private','USAGE')
 then raise exception 'STAGING ASSERTION FAILED: authenticated role has a forbidden table privilege'; end if;
 begin
  update public.student_progress set state=state where user_id=auth.uid();
  raise exception 'STAGING ASSERTION FAILED: direct progress update allowed';
 exception when insufficient_privilege then null;
 end;
 reset role;
end $$;

do $$
declare n int;
begin
 perform set_config('request.jwt.claims','{"sub":"REPLACE_B_UUID","role":"authenticated","session_id":"REPLACE_B_SESSION_UUID","amr":[{"method":"oauth"}]}',true);
 set local role authenticated;
 if public.student_eligible() is not true then raise exception 'STAGING ASSERTION FAILED: account B should be eligible'; end if;
 select count(*) into n from public.student_progress where user_id='REPLACE_A_UUID'::uuid;
 if n<>0 then raise exception 'STAGING ASSERTION FAILED: B can read A progress'; end if;
 select count(*) into n from public.student_progress;
 if n<>1 then raise exception 'STAGING ASSERTION FAILED: B should see only its own row (got %)',n; end if;
 reset role;
end $$;

do $$
begin
 perform set_config('request.jwt.claims','{"sub":"REPLACE_A_UUID","role":"authenticated","session_id":"REPLACE_B_SESSION_UUID","amr":[{"method":"oauth"}]}',true);
 set local role authenticated;
 if public.student_eligible() then raise exception 'STAGING ASSERTION FAILED: A subject accepted with B session id'; end if;
 perform set_config('request.jwt.claims','{"sub":"REPLACE_A_UUID","role":"authenticated","session_id":"REPLACE_A_SESSION_UUID","amr":[{"method":"password"}]}',true);
 if public.student_eligible() then raise exception 'STAGING ASSERTION FAILED: non-OAuth session accepted'; end if;
 reset role;
end $$;

do $$
begin
 perform set_config('request.jwt.claims','',true);
 set local role anon;
 begin
  perform public.student_eligible();
  raise exception 'STAGING ASSERTION FAILED: anon can execute student_eligible';
 exception when insufficient_privilege then null;
 end;
 begin
  perform count(*) from public.student_progress;
  raise exception 'STAGING ASSERTION FAILED: anon can read student_progress';
 exception when insufficient_privilege then null;
 end;
 reset role;
end $$;

do $$
begin
 -- Admin aggregates must run (as service_role) even when stored progress is malformed.
 perform set_config('request.jwt.claims','{"role":"service_role"}',true);
 set local role service_role;
 perform public.admin_students(); perform public.admin_learning(); perform public.admin_overview();
 perform public.admin_question_stats(); perform public.admin_activity_stats(); perform public.admin_diagnostic_stats();
 reset role;
end $$;

rollback;
-- Also verify through the real UI: revoke A's other session in Account settings,
-- suspend B from /admin, enable maintenance, and confirm each is refused by /app.
