-- Onboarding funnel for people who signed up in the last 30 days, computed from
-- data the app already stores (no extra tracking). Run with the migrate role:
--   psql "$DATABASE_MIGRATE_URL" -f scripts/funnel-report.sql
with cohort as (
  select id, created_at from users where created_at > now() - interval '30 days'
),
steps as (
  select
    c.id,
    exists (select 1 from agents a where a.user_id = c.id) as created_agent,
    exists (
      select 1 from conversations v join agents a on a.id = v.agent_id
      where a.user_id = c.id and v.user_id = c.id
    ) as tested,
    exists (
      select 1 from conversations v join agents a on a.id = v.agent_id
      where a.user_id = c.id and v.external_id is not null
    ) as reached_a_visitor
  from cohort c
)
select
  count(*) as signed_up,
  count(*) filter (where created_agent) as created_agent,
  count(*) filter (where tested) as tested_it,
  count(*) filter (where reached_a_visitor) as reached_a_visitor
from steps;
