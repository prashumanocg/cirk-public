-- Cirk V6.6 aggregate suppression (two-account staging run, 2026-12-09).
-- /privacy promises that per-lesson, per-question, per-activity and compiler-error
-- totals appear only once at least five students contribute. 005 enforced that for
-- questions, activities and compiler errors but not for the per-lesson table, which
-- showed counts for one or two students on staging. CREATE OR REPLACE keeps the
-- existing grants (service_role only). Safe to re-run.
--  * Every group needs at least five DISTINCT contributing students; smaller groups are
--    left out entirely (no row, no key, no null placeholder).
--  * Complementary suppression: published rows could be subtracted from totals the admin
--    already sees (per-student counts in admin_students, overall compiler-error counts).
--    When exactly one group of a family is below five, the published group with the
--    fewest students is also withheld, so no single small group can be recovered.
--  * The per-lesson first-try error count is the sum of the published question rows of
--    that lesson, so it adds nothing that the question table does not already show.
--  * Each row carries its contributor count so the server can re-check the threshold
--    before anything reaches the browser.
begin;

create or replace function public.admin_question_stats() returns jsonb language sql stable security definer set search_path='' as $$
 with q as (
  select l.key as lesson, f.key::int as idx, p.user_id, f.value='false'::jsonb as first_wrong from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'lesson')) l cross join lateral jsonb_each(private.obj(l.value->'first')) f where f.key ~ '^\d{1,2}$'),
 r as (
  select l.key as lesson, split_part(k.key,':',1)::int as idx, p.user_id from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'lesson')) l cross join lateral jsonb_each(private.obj(l.value->'records')) k
  where k.key ~ '^\d{1,2}(:alt|:fresh)?$' and private.obj(k.value)->>'revealed'='true'),
 g as (
  select lesson, idx, count(distinct user_id) as n, count(distinct user_id) filter(where first_wrong) as first_wrong from q group by 1,2)
 select coalesce(jsonb_agg(jsonb_build_object('lesson',g.lesson,'question',g.idx,'n',g.n,'firstWrong',g.first_wrong,
   'revealed',(select count(distinct r.user_id) from r where r.lesson=g.lesson and r.idx=g.idx)) order by g.lesson,g.idx),'[]'::jsonb)
 from g where g.n>=5;
$$;

create or replace function public.admin_learning() returns jsonb language sql stable security definer set search_path='' as $$
 with l as (
  select p.user_id, l.key as lesson, l.value, private.obj(private.obj(p.state->'ui')->'manual') as manual from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'lesson')) l),
 g as (
  select lesson, count(distinct user_id) as students,
   count(distinct user_id) filter(where value->>'started'='true') as studied,
   count(distinct user_id) filter(where value->>'mastered'='true') as mastered,
   count(distinct user_id) filter(where manual->>lesson='true' and value->>'mastered' is distinct from 'true') as manual_only
  from l group by lesson),
 extra as (
  select lesson from g where students>=5 and (select count(*) from g where students<5)=1 order by students, lesson limit 1),
 fw as (
  select q->>'lesson' as lesson, sum((q->>'firstWrong')::bigint) as first_incorrect from jsonb_array_elements(public.admin_question_stats()) q group by 1)
 select coalesce(jsonb_agg(jsonb_build_object('lesson',g.lesson,'students',g.students,'studied',g.studied,'mastered',g.mastered,'manual_only',g.manual_only,
   'first_incorrect',fw.first_incorrect) order by g.lesson),'[]'::jsonb)
 from g left join fw on fw.lesson=g.lesson
 where g.students>=5 and g.lesson not in (select lesson from extra);
$$;

create or replace function public.admin_activity_stats() returns jsonb language sql stable security definer set search_path='' as $$
 with d as (
  select e.key as activity, split_part(e.key,':',2) as kind, private.obj(e.value->'runs') runs, p.user_id, private.obj(p.state->'done') done from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'drafts')) e where e.key ~ '^[A-Z0-9]+:(task|task2|practice|debug|project)$'),
 g as (
  select activity, kind, count(distinct user_id) as learners, count(distinct user_id) filter(where done ? activity) as completed,
   sum(case when jsonb_typeof(runs->'pass')='number' then least((runs->>'pass')::numeric,100000) else 0 end)::bigint as pass_runs,
   sum(case when jsonb_typeof(runs->'wrong')='number' then least((runs->>'wrong')::numeric,100000) else 0 end)::bigint as wrong_runs,
   sum(case when jsonb_typeof(runs->'compile')='number' then least((runs->>'compile')::numeric,100000) else 0 end)::bigint as compile_errors,
   sum(case when jsonb_typeof(runs->'link')='number' then least((runs->>'link')::numeric,100000) else 0 end)::bigint as link_errors,
   sum(case when jsonb_typeof(runs->'runtime')='number' then least((runs->>'runtime')::numeric,100000) else 0 end)::bigint as runtime_errors,
   sum(case when jsonb_typeof(runs->'timeout')='number' then least((runs->>'timeout')::numeric,100000) else 0 end)::bigint as timeouts
  from d group by activity, kind),
 extra as (
  select distinct on (kind) activity from g where learners>=5 and (select count(*) from g s where s.kind=g.kind and s.learners<5)=1 order by kind, learners, activity)
 select coalesce(jsonb_agg(jsonb_build_object('activity',activity,'learners',learners,'completed',completed,'pass_runs',pass_runs,'wrong_runs',wrong_runs,
   'compile_errors',compile_errors,'link_errors',link_errors,'runtime_errors',runtime_errors,'timeouts',timeouts) order by activity),'[]'::jsonb)
 from g where learners>=5 and activity not in (select activity from extra);
$$;

-- Returns {category: {total, students}}; the server checks students and sends {category: total}.
create or replace function public.admin_diagnostic_stats() returns jsonb language sql stable security definer set search_path='' as $$
 with c as (
  select c.key as category, p.user_id, least(case when jsonb_typeof(c.value)='number' then (c.value)::text::numeric end,100000) as n from public.student_progress p
  cross join lateral jsonb_each(private.obj(p.state->'drafts')) e cross join lateral jsonb_each(private.obj(private.obj(e.value->'runs')->'diag')) c
  where (case when jsonb_typeof(c.value)='number' then (c.value)::text::numeric end)>0 -- CASE: no cast of non-numbers
   and c.key in ('missing-main','undefined-symbol','implicit-function','undeclared','missing-semicolon','missing-header','type-mismatch','syntax','other')),
 g as (select category, sum(n)::bigint as total, count(distinct user_id) as students from c group by category),
 extra as (select category from g where students>=5 and (select count(*) from g where students<5)=1 order by students, category limit 1)
 select coalesce(jsonb_object_agg(category,jsonb_build_object('total',total,'students',students)),'{}'::jsonb)
 from g where students>=5 and category not in (select category from extra);
$$;

insert into private.schema_migrations(version,note) values('006_aggregate_suppression','k>=5 distinct students for every aggregate row, complementary suppression') on conflict do nothing;
commit;
