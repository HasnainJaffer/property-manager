# LetroFlow — completed work

Moved out of `CLAUDE.md`. This is a record for you, not context for Claude Code.

## Shipped

App shell (Sidebar, Topbar, PageWrapper, AppShell) · Dashboard · Properties · Tenancies · Tenants · Rent Ledger · Compliance (Crystal Kanban for Maintenance) · Team · Settings — all on real Supabase data.

Auth & onboarding: login/signup Crystal design · onboarding · email invite system (Resend) · invite acceptance (inline signup + signin) · duplicate-email detection · signup and login rate limiting (Upstash) · login cookie bug fix (Vercel HTTPS).

Data layer: `OrgDataProvider` cache · migrations 001–013 · `delete_property_cascade` (012) · `delete_account_cascade` (013) · delete-account Danger Zone + API route.

UI: `CrystalSelect` · `CrystalDatePicker` · `MobileDrawer` · mobile topbar · mobile blur disabled · skeleton loaders on all pages · live sidebar badge counts · sidebar flicker fix · topbar cleanup · table header padding parity · column dividers + compact widths · EditButton hover-expand · fixed bottom action bar on all 8 action pages · Dashboard/Properties/Rent Ledger mobile layouts · Team member table mobile card-list layout · real LetroFlow mark + wordmark in the sidebar/drawer (was a placeholder) · sidebar nav reordered (Tenants before Tenancies).

Appearance: theme toggle moved off the topbar into a dedicated Settings → Appearance section, with the saved preference re-applied globally via `AppShell` so every page still respects it.

Rent Ledger: payment allocation now breaks same-day-charge ties deterministically (oldest `created_at` first) instead of undefined DB order, with a live allocation preview in the Record Payment modal; overpayment/no-outstanding-charge is now blocked instead of silently swallowed; `charges.charge_type` CHECK constraint widened (migration 017) to match the UI's type options (Maintenance/Insurance/Management Fee/Deposit Return/Legal were previously rejected); Description column added to the Charges table.

Property detail page: `properties/[propertyId]/page.tsx` — full property/unit info, per-unit current tenancy + tenant detail (contact, right-to-rent), property-scoped Compliance and Maintenance sections, relocated edit modal (was a modal off the Properties list, now reached via "Details").

Dashboard: moved off direct Supabase queries onto `useOrgData()`'s cache; Monthly Rent Roll/Total Due scoped to rent charges only (was every charge type); Arrears counts distinct tenancies (was overdue-charge count, mislabelled as tenants) and is no longer capped to the first 5 rows fetched; Expiring Soon and Upcoming Renewals now share one 90-day definition instead of disagreeing (60 vs 90 days).

Brand & marketing: PropFlow → LetroFlow rebrand · landing page (`src/app/landing/`) · hostname routing via `middleware.ts` · GooeyNav · logo assets in `public/logo/` · favicons on both layouts · auth-page lockup SVG.

Deployment: Vercel, `master` → production · daily cron (`/api/cron/generate-charges`, `vercel.json`) runs `run_rent_billing_cycle()` to generate due rent charges and flip pending ones to overdue.

## Outstanding

- Stripe billing integration (🔜)
- ~75 pre-existing `react-hooks` lint errors
- Migration 017 must be run against the production Supabase instance if it hasn't been already.

## Implementation notes kept for reference

Detailed prose on the Rent Ledger mobile overflow fix, the Properties unit/property model, the invite acceptance flow, the landing page file inventory, the logo asset inventory, the column-divider gradient, the compact-column `width: 1` trick, and the `minmax(0, 1fr)` modal grid rule was removed from `CLAUDE.md`. All of it describes code that already exists and is readable in the repo — the original file is in your git history if you want any of it back.
