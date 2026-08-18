-- ================================================================
-- MIGRATION: 014_rent_billing_cycle.sql
-- Project:   Property Management Platform
-- Purpose:   Auto-generate `charges` from `rent_schedules` on a
--            recurring basis, and flip overdue charges automatically.
--            Closes the gap where rent_schedules existed but nothing
--            ever created a schedule or read from it.
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 013_delete_account.sql
--
-- WHAT THIS FILE BUILDS:
--   1. rent_schedules.next_charge_date  — cursor: the next period due
--   2. next_rent_due_date()             — advance a due date by one period
--   3. first_rent_due_date()            — first due date on/after a floor date
--   4. Trigger on rent_schedules INSERT — sets next_charge_date automatically
--   5. Trigger on tenancies INSERT      — auto-creates a rent_schedule
--   6. run_rent_billing_cycle()         — SECURITY DEFINER: generates due
--                                          charges + marks overdue ones
--   7. Backfill                         — creates rent_schedules for
--                                          existing tenancies that predate
--                                          this migration (schedule only,
--                                          no historical charges)
--
-- DESIGN DECISIONS:
--   - No backfill of historical charges. A schedule's first generated
--     charge is always for the current period (GREATEST(start_date,
--     CURRENT_DATE)), never retroactive — avoids flooding existing
--     tenancies with manufactured "overdue" charges the moment this ships.
--   - Schedule creation is fully automatic (DB trigger on tenancies
--     INSERT), not a separate manual step, so "Record Payment" always
--     has something to allocate against going forward.
--   - run_rent_billing_cycle() self-heals: each schedule loops forward
--     from its own next_charge_date until it's caught up (capped at 36
--     iterations/~3 years as a runaway guard), so a missed cron run
--     doesn't permanently desync a schedule.
--   - Idempotent via a partial unique index on charges(schedule_id,
--     due_date) — running the cycle twice for the same day is a no-op.
-- ================================================================


-- ================================================================
-- SECTION 1: NEXT-CHARGE-DATE CURSOR
-- ================================================================

ALTER TABLE rent_schedules ADD COLUMN next_charge_date DATE;

CREATE INDEX idx_rent_schedules_next_charge_date
  ON rent_schedules(next_charge_date)
  WHERE is_active = true;


-- ================================================================
-- SECTION 2: DATE MATH HELPERS
-- ================================================================

-- Advances a due date forward by exactly one billing period.
-- monthly/quarterly re-anchor on due_day (1-28, so month-length is a
-- non-issue); weekly/fortnightly are plain interval steps.
CREATE OR REPLACE FUNCTION next_rent_due_date(p_from DATE, p_frequency TEXT, p_due_day INT)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  CASE p_frequency
    WHEN 'weekly'      THEN RETURN (p_from + INTERVAL '7 days')::DATE;
    WHEN 'fortnightly' THEN RETURN (p_from + INTERVAL '14 days')::DATE;
    WHEN 'monthly'     THEN RETURN (date_trunc('month', p_from) + INTERVAL '1 month' + (p_due_day - 1) * INTERVAL '1 day')::DATE;
    WHEN 'quarterly'   THEN RETURN (date_trunc('month', p_from) + INTERVAL '3 months' + (p_due_day - 1) * INTERVAL '1 day')::DATE;
    ELSE RAISE EXCEPTION 'Unknown rent frequency: %', p_frequency;
  END CASE;
END;
$$;

-- First due date on/after p_not_before. For monthly/quarterly this
-- anchors on due_day within p_not_before's month, advancing one period
-- if that day has already passed. Weekly/fortnightly have no fixed
-- day-of-month, so the first period simply starts at p_not_before.
CREATE OR REPLACE FUNCTION first_rent_due_date(p_frequency TEXT, p_due_day INT, p_not_before DATE)
RETURNS DATE
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_candidate DATE;
BEGIN
  IF p_frequency IN ('monthly', 'quarterly') THEN
    v_candidate := (date_trunc('month', p_not_before) + (p_due_day - 1) * INTERVAL '1 day')::DATE;
    IF v_candidate < p_not_before THEN
      v_candidate := next_rent_due_date(v_candidate, p_frequency, p_due_day);
    END IF;
  ELSE
    v_candidate := p_not_before;
  END IF;
  RETURN v_candidate;
END;
$$;


-- ================================================================
-- SECTION 3: AUTO-SET next_charge_date ON SCHEDULE CREATION
-- ================================================================

CREATE OR REPLACE FUNCTION set_rent_schedule_next_charge_date()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.next_charge_date IS NULL THEN
    NEW.next_charge_date := first_rent_due_date(
      NEW.frequency, NEW.due_day, GREATEST(NEW.start_date, CURRENT_DATE)
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_rent_schedules_set_next_charge_date
  BEFORE INSERT ON rent_schedules
  FOR EACH ROW EXECUTE FUNCTION set_rent_schedule_next_charge_date();


-- ================================================================
-- SECTION 4: AUTO-CREATE A RENT SCHEDULE WHEN A TENANCY IS CREATED
--
-- SECURITY DEFINER so this always succeeds regardless of which roles
-- are permitted to insert tenancies vs. rent_schedules — mirrors the
-- pattern used by handle_new_user (001) and the cascade-delete
-- functions (012, 013).
-- ================================================================

CREATE OR REPLACE FUNCTION create_rent_schedule_for_tenancy()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO rent_schedules (org_id, tenancy_id, charge_type, amount, frequency, due_day, start_date, is_active)
  VALUES (NEW.org_id, NEW.id, 'rent', NEW.rent_amount, NEW.rent_frequency, NEW.rent_due_day, NEW.start_date, true);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tenancies_create_rent_schedule
  AFTER INSERT ON tenancies
  FOR EACH ROW EXECUTE FUNCTION create_rent_schedule_for_tenancy();


-- ================================================================
-- SECTION 5: IDEMPOTENT GENERATION TARGET
-- ================================================================

CREATE UNIQUE INDEX idx_charges_schedule_due_unique
  ON charges(schedule_id, due_date)
  WHERE schedule_id IS NOT NULL;


-- ================================================================
-- SECTION 6: THE BILLING CYCLE FUNCTION
--
-- Called by the Vercel Cron route (POST/GET /api/cron/generate-charges)
-- via the service_role client. Not exposed to authenticated/anon.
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
BEGIN
  FOR v_schedule IN
    SELECT * FROM rent_schedules
    WHERE is_active = true
      AND next_charge_date IS NOT NULL
      AND next_charge_date <= CURRENT_DATE
  LOOP
    v_iterations := 0;

    WHILE v_schedule.next_charge_date <= CURRENT_DATE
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
  -- (partial stays partial; see charges.status lifecycle comment in 005.)
  UPDATE charges
  SET status = 'overdue'
  WHERE status = 'pending' AND due_date < CURRENT_DATE;
  GET DIAGNOSTICS v_overdue = ROW_COUNT;

  RETURN QUERY SELECT v_generated, v_overdue;
END;
$$;

GRANT EXECUTE ON FUNCTION run_rent_billing_cycle() TO service_role;


-- ================================================================
-- SECTION 7: BACKFILL SCHEDULES FOR EXISTING TENANCIES
--
-- Schedule rows only — no historical charges are created (per the
-- no-backfill decision above; next_charge_date resolves to the
-- current period via the trigger in Section 3).
-- ================================================================

INSERT INTO rent_schedules (org_id, tenancy_id, charge_type, amount, frequency, due_day, start_date, is_active)
SELECT t.org_id, t.id, 'rent', t.rent_amount, t.rent_frequency, t.rent_due_day, t.start_date, true
FROM tenancies t
WHERE t.status IN ('active', 'periodic', 'in_notice')
  AND NOT EXISTS (SELECT 1 FROM rent_schedules rs WHERE rs.tenancy_id = t.id);


-- ================================================================
-- DONE ✓
--
-- Functions created:
--   next_rent_due_date(DATE, TEXT, INT)   — advance one billing period
--   first_rent_due_date(TEXT, INT, DATE)  — first due date on/after a floor
--   run_rent_billing_cycle()              — generate due charges + mark overdue
--
-- Triggers created:
--   trg_rent_schedules_set_next_charge_date — on rent_schedules INSERT
--   trg_tenancies_create_rent_schedule      — on tenancies INSERT
--
-- Called from:
--   GET /api/cron/generate-charges  (Vercel Cron, service_role client)
--
-- To verify:
--   1. Create a tenancy — confirm a rent_schedules row now exists with
--      next_charge_date set to today or the next due_day.
--   2. Call: SELECT * FROM run_rent_billing_cycle();
--   3. Confirm a `charges` row appeared for that tenancy's current period.
--   4. Call it again — confirm charges_generated = 0 (idempotent).
-- ================================================================
