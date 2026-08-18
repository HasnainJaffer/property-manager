-- ================================================================
-- MIGRATION: 016_generate_first_charge_on_creation.sql
-- Project:   Property Management Platform
-- Purpose:   Close the gap where a new tenancy got a rent_schedules row
--            (via 014's trigger) but no visible charge until the next
--            cron run. The first period's charge should exist the
--            moment the tenancy is created; only subsequent periods
--            should wait for run_rent_billing_cycle().
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 015_fix_rent_schedule_current_period.sql
--
-- THE CHANGE:
--   create_rent_schedule_for_tenancy() (from 014) now also inserts the
--   first charge for the schedule it just created, in the same
--   transaction, and advances next_charge_date past it — so
--   run_rent_billing_cycle() picks up cleanly from the second period
--   onward without generating a duplicate.
-- ================================================================

CREATE OR REPLACE FUNCTION create_rent_schedule_for_tenancy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_schedule_id UUID;
  v_due_date    DATE;
  v_status      TEXT;
BEGIN
  INSERT INTO rent_schedules (org_id, tenancy_id, charge_type, amount, frequency, due_day, start_date, is_active)
  VALUES (NEW.org_id, NEW.id, 'rent', NEW.rent_amount, NEW.rent_frequency, NEW.rent_due_day, NEW.start_date, true)
  RETURNING id, next_charge_date INTO v_schedule_id, v_due_date;

  v_status := CASE WHEN v_due_date < CURRENT_DATE THEN 'overdue' ELSE 'pending' END;

  INSERT INTO charges (org_id, tenancy_id, schedule_id, charge_type, due_date, amount, status)
  VALUES (NEW.org_id, NEW.id, v_schedule_id, 'rent', v_due_date, NEW.rent_amount, v_status)
  ON CONFLICT (schedule_id, due_date) WHERE schedule_id IS NOT NULL DO NOTHING;

  UPDATE rent_schedules
  SET next_charge_date = next_rent_due_date(v_due_date, frequency, due_day)
  WHERE id = v_schedule_id;

  RETURN NEW;
END;
$$;


-- ================================================================
-- DONE ✓
-- To verify:
--   1. Create a tenancy in the app.
--   2. Confirm a `charges` row for it exists immediately (no cron call
--      needed) — check the Rent Ledger for the tenancy's current month.
--   3. Call run_rent_billing_cycle() — confirm it does NOT generate a
--      second charge for the same period (charges_generated should not
--      include this schedule again until its next period is due).
-- ================================================================
