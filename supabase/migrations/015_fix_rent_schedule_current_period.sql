-- ================================================================
-- MIGRATION: 015_fix_rent_schedule_current_period.sql
-- Project:   Property Management Platform
-- Purpose:   Fix first_rent_due_date() from 014 — it incorrectly skipped
--            the CURRENT period's charge whenever due_day had already
--            passed within the current month, jumping straight to next
--            month instead. Confirmed via test: a tenancy created
--            2026-08-11 with due_day=1 got next_charge_date=2026-09-01,
--            silently skipping August's rent.
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 014_rent_billing_cycle.sql
--
-- THE FIX:
--   "No backfill" means don't generate charges for periods BEFORE the
--   current one — it does not mean skip the current period just because
--   today isn't the 1st. The first charge for any schedule is always
--   anchored to p_not_before's own month/quarter, full stop; it no
--   longer advances forward when that day-of-month has already passed.
-- ================================================================

CREATE OR REPLACE FUNCTION first_rent_due_date(p_frequency TEXT, p_due_day INT, p_not_before DATE)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_frequency IN ('monthly', 'quarterly') THEN
    RETURN (date_trunc('month', p_not_before) + (p_due_day - 1) * INTERVAL '1 day')::DATE;
  ELSE
    RETURN p_not_before;
  END IF;
END;
$$;

-- Any schedule already created under the buggy version (in this dev
-- project, that's just the ones from testing 014 moments ago) needs its
-- cursor recomputed so it doesn't sit a full period ahead incorrectly.
UPDATE rent_schedules
SET next_charge_date = first_rent_due_date(frequency, due_day, GREATEST(start_date, CURRENT_DATE))
WHERE is_active = true
  AND next_charge_date > first_rent_due_date(frequency, due_day, GREATEST(start_date, CURRENT_DATE));


-- ================================================================
-- DONE ✓
-- To verify:
--   1. SELECT first_rent_due_date('monthly', 1, CURRENT_DATE);
--      -> should return the 1st of THIS month, not next month.
--   2. Re-run the tenancy-creation test — next_charge_date should now
--      land in the current month whenever due_day has already passed.
-- ================================================================
