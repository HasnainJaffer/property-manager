-- ================================================================
-- MIGRATION: 017_charge_type_check_constraint.sql
-- Project:   Property Management Platform
-- Purpose:   The "Add charge" modal (src/app/(dashboard)/[orgSlug]/rent/page.tsx,
--            CHARGE_TYPE_OPTIONS) offers charge types — deposit_return,
--            maintenance, insurance, management_fee, legal — that were never
--            added to charges.charge_type's CHECK constraint (005_rent.sql),
--            which only allowed: rent, deposit, late_fee, service_charge,
--            utilities, repair, other. Inserting any of those five types
--            fails the constraint and the insert is rejected.
--
-- THE CHANGE:
--   Widen the CHECK constraint to the union of the original DB values and
--   the frontend's CHARGE_TYPE_OPTIONS values, so nothing already relying
--   on the old values breaks and every type offered in the UI is insertable.
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 016_generate_first_charge_on_creation.sql
-- ================================================================

ALTER TABLE charges DROP CONSTRAINT charges_charge_type_check;

ALTER TABLE charges ADD CONSTRAINT charges_charge_type_check
  CHECK (charge_type IN (
    'rent', 'deposit', 'deposit_return', 'late_fee', 'service_charge',
    'maintenance', 'utilities', 'insurance', 'management_fee', 'legal',
    'repair', 'other'
  ));

-- ================================================================
-- DONE ✓
-- To verify:
--   1. In the Rent Ledger, open "Add charge" and submit one of each of the
--      previously-failing types (Maintenance, Management Fee, Deposit
--      Return, Insurance, Legal) — each should insert successfully.
--   2. Confirm existing charges (rent, deposit, etc.) are unaffected.
-- ================================================================
