-- ================================================================
-- MIGRATION: 019_rent_generate_through_month_end.sql
-- Project:   Property Management Platform
-- Purpose:   Generate a tenancy's rent charge(s) for the WHOLE current
--            month up front, instead of only once each charge's own
--            due_date has actually arrived.
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 018_issue_archive_delete.sql
--
-- WHY:
--   run_rent_billing_cycle() (migration 014) only ever generated a
--   charge once next_charge_date <= CURRENT_DATE. For a tenant due on
--   the 28th, that meant the Rent Ledger showed nothing for them until
--   the 28th itself — the ledger couldn't show "this month's rent,
--   unpaid" from day one of the month.
--
-- THE CHANGE:
--   Same function, same idempotent/self-healing loop — only the upper
--   bound moves from "today" to "the last day of the current calendar
--   month". Weekly/fortnightly schedules still correctly produce
--   multiple charge rows within that one month; quarterly schedules
--   still only produce a row in the month their period actually lands
--   in. The overdue-flip (pending -> overdue once due_date has passed)
--   is unchanged — generating early does not mean paying early.
-- ================================================================

CREATE OR REPLACE FUNCTION run_rent_billing_cycle()
RETURNS TABLE(charges_generated INT, charges_marked_overdue INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_schedule   RECORD;
  v_generated  INT := 0;
  v_overdue    INT := 0;
  v_iterations INT;
  v_horizon    DATE := (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month - 1 day')::DATE;
BEGIN
  FOR v_schedule IN
    SELECT * FROM rent_schedules
    WHERE is_active = true
      AND next_charge_date IS NOT NULL
      AND next_charge_date <= v_horizon
  LOOP
    v_iterations := 0;

    WHILE v_schedule.next_charge_date <= v_horizon
      AND (v_schedule.end_date IS NULL OR v_schedule.next_charge_date <= v_schedule.end_date)
      AND v_iterations < 36
    LOOP
      INSERT INTO charges (org_id, tenancy_id, schedule_id, charge_type, description, due_date, amount, status)
      VALUES (
        v_schedule.org_id, v_schedule.tenancy_id, v_schedule.id, v_schedule.charge_type,
        v_schedule.description, v_schedule.next_charge_date, v_schedule.amount, 'pending'
      )
      ON CONFLICT (schedule_id, due_date) WHERE schedule_id IS NOT NULL DO NOTHING;

      IF FOUND THEN
        v_generated := v_generated + 1;
      END IF;

      v_schedule.next_charge_date := next_rent_due_date(v_schedule.next_charge_date, v_schedule.frequency, v_schedule.due_day);
      v_iterations := v_iterations + 1;
    END LOOP;

    UPDATE rent_schedules SET next_charge_date = v_schedule.next_charge_date WHERE id = v_schedule.id;
  END LOOP;

  -- pending -> overdue once due_date has passed with nothing allocated.
  -- Unchanged from 014 — generating a charge early never marks it overdue early.
  UPDATE charges
  SET status = 'overdue'
  WHERE status = 'pending' AND due_date < CURRENT_DATE;
  GET DIAGNOSTICS v_overdue = ROW_COUNT;

  RETURN QUERY SELECT v_generated, v_overdue;
END;
$$;

-- ================================================================
-- DONE ✓
--
-- To verify:
--   1. SELECT * FROM run_rent_billing_cycle();
--   2. Confirm every active tenancy now has a `charges` row for the
--      current month (not just ones whose due_day has already passed),
--      and weekly/fortnightly tenancies have one row per period that
--      falls within this month.
--   3. Call it again — charges_generated should be 0 (idempotent).
--
-- NOTE: if your Vercel deployment goes stretches without the daily
-- cron firing (CRON_SECRET misconfigured, cron paused, etc.), nothing
-- in the DB self-triggers — the next successful cron run still
-- catches up correctly (next_charge_date loops forward from wherever
-- it was left), but until then charges simply won't appear. Checking
-- the Vercel Cron Jobs dashboard for /api/cron/generate-charges run
-- history is the fastest way to confirm it's actually firing.
-- ================================================================
