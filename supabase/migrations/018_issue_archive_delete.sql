-- ================================================================
-- MIGRATION: 018_issue_archive_delete.sql
-- Project:   Property Management Platform
-- Purpose:   Let maintenance issues be archived or soft-deleted
--            independently of their kanban status.
--
-- Run in:    Supabase Dashboard → SQL Editor
-- Run order: Must run AFTER 006_maintenance.sql
--
-- KEY DESIGN DECISIONS:
--   - archived_at and deleted_at are separate from `status` (which still
--     only drives the open/scheduled/in_progress/completed kanban flow)
--     and from `is_active` (which already means "not deleted" the same
--     way it does on every other soft-deletable table in this schema).
--   - deleted_at is set at the same time is_active is flipped to false —
--     is_active stays the authoritative "not deleted" flag so existing
--     `.eq('is_active', true)` filters elsewhere keep working; deleted_at
--     exists purely so a "Recently Deleted" list can sort/display when
--     an issue was trashed (and later support retention/auto-purge).
--   - archived_at does NOT touch is_active — an archived issue is still
--     "active" data, just hidden from the kanban board and shown in a
--     separate Archived list instead.
-- ================================================================

ALTER TABLE issues
  ADD COLUMN archived_at TIMESTAMPTZ,
  ADD COLUMN deleted_at  TIMESTAMPTZ;

CREATE INDEX idx_issues_archived_at ON issues(archived_at) WHERE archived_at IS NOT NULL;
CREATE INDEX idx_issues_deleted_at  ON issues(deleted_at)  WHERE deleted_at IS NOT NULL;

-- ================================================================
-- DONE ✓
--
-- Columns added to issues: archived_at, deleted_at (both nullable)
--
-- HOW TO VERIFY:
--   UPDATE issues SET archived_at = NOW() WHERE id = '<some id>';
--   UPDATE issues SET is_active = false, deleted_at = NOW() WHERE id = '<some id>';
--   Confirm both are excluded from the kanban query (archived_at IS NULL
--   AND deleted_at IS NULL) but still selectable by org members.
-- ================================================================
