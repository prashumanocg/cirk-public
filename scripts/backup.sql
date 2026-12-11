-- Logical backup of Cirk's app tables, for the Supabase SQL Editor (Free plan has no downloadable backups).
-- Run it, copy the single result row into a JSON file outside the repository (it holds personal data),
-- add {"users":[{"id":..,"email":..}]} from:  select id, email from auth.users order by created_at;
-- then test the restore:  node tests/restore-check.mjs /path/to/backup.json
-- Not backed up: auth.* (Supabase Auth), and short-lived rows (admin_attempts, revoked_app_sessions, save_budget).
-- The same query recomputes the checksum after a restore, so keep it unchanged.
with b as (select jsonb_build_object(
 'student_progress',(select coalesce(jsonb_agg(to_jsonb(x) order by user_id),'[]') from public.student_progress x),
 'activity_days',(select coalesce(jsonb_agg(to_jsonb(x) order by 1),'[]') from private.activity_days x),
 'admin_audit',(select coalesce(jsonb_agg(to_jsonb(x) order by id),'[]') from private.admin_audit x),
 'platform_controls',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from private.platform_controls x),
 'schema_migrations',(select coalesce(jsonb_agg(to_jsonb(x) order by 1),'[]') from private.schema_migrations x)) j)
select now() taken_at, md5(j::text) md5_all, md5((j->'student_progress')::text) md5_progress, j from b;
