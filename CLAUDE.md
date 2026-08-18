# CLAUDE.md — LetroFlow

Project-specific facts only. Everything here is something you would get wrong by default.
Generic good practice has been deliberately removed — apply it anyway.

## Context

Multi-tenant UK buy-to-let property management SaaS. One user → many orgs, isolated by RLS. Users are landlords/managers, not tenants.

Stack is fixed — do not propose alternatives: Next.js App Router · TypeScript strict · Tailwind · Framer Motion · Supabase (Postgres/Auth/Storage, AWS `eu-west-2` for UK residency) · Vercel (`master` → prod, branches → previews) · Upstash Redis · Sentry · Resend · Stripe (pending).

Two domains, one Vercel project: `middleware.ts` checks the hostname and rewrites `letroflow.com` → `/landing` **before** Supabase auth runs; `app.letroflow.com` serves the app. Locally, visit `/landing` directly.

## Frontend

1. Every page under `(dashboard)/[orgSlug]/` wraps content in `<AppShell title subtitle><PageWrapper>`. The URL segment must match a sidebar `navItems` key: `dashboard`, `properties`, `tenancies`, `tenants`, `rent`, `compliance`, `maintenance`, `team`, `settings`.
2. **Pages must never run their own Supabase queries.** Read everything from `useOrgData()` (`src/lib/org-data-context.tsx`), bootstrapped once in the org layout. After a mutation, call the targeted `refreshProperties` / `refreshCharges` / `refreshCerts` / `refreshIssues` / `refreshTeam`.
3. Use `CrystalSelect` and `CrystalDatePicker` — never native `<select>` or `<input type="date">`. They are portal-rendered so they sit above modals.
4. Colours come from the Crystal tokens in `globals.css` (`--bg --surface --border --text --text-dim --text-mute --indigo --indigo-2 --cyan --mint --rose --amber --glow-i`). Never hardcode a colour.
5. Status pills use exactly these classes (pattern `bg-{c}-50 text-{c}-800 dark:bg-{c}-900/30 dark:text-{c}-400`): emerald = active/paid/valid · amber = expiring · red = overdue · blue = in progress · gray = void. `dark:` variants are required on every component.
6. Framer Motion on every page (page transition + list stagger). `ease` needs `as const` to satisfy Framer's strict `Easing` type.
7. Mobile: `backdrop-filter: none` at ≤768px (GPU cost). Desktop-only `hidden md:block`/`md:flex`; mobile-only `flex md:hidden`.
8. Any page passing an `action` to `AppShell` also passes `hideActionOnMobile` and renders its own fixed bottom CTA bar at `zIndex: 40`, plus a 72px `flex md:hidden` spacer so the bar never covers the last row.
9. Tabler icons: string keys (`'ti-building-estate'`) are mapped in `Sidebar.tsx` — add new mappings there.

## GooeyNav (`src/app/landing/`)

10. `overflow: hidden` on the navbar wrapper is required to clip the filter's `inset: -75px` black `::before`.
11. `clearActive()` must set `textRef.current.innerText = ''`, or ghost text leaks out at `height: 0`.
12. Put `overflow: hidden` on `.effect.text` only — on the `.effect` base class it clips the filter bleed and breaks the particle animation.

## Database

13. Every new table: `id UUID PK DEFAULT uuid_generate_v4()`, `created_at`/`updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()` (+ trigger), `org_id` (or an FK path to one), RLS enabled with policies in the same migration, and indexes on `org_id`, `user_id`, every FK, and frequently-filtered columns.
14. Naming: `snake_case` plural tables, `idx_[table]_[col]`, `trg_[table]_[action]`. RLS SELECT pattern: `USING (org_id IN (SELECT get_my_org_ids()))`.
15. **Never chain `.select()` after `.insert()`** — RLS is applied to the `RETURNING` clause before the row commits, so it fails. Insert, then refetch.
16. Nested-join typing needs a double assertion: `invite.organisations as unknown as { name: string } | null`.
17. Migrations `001`–`013` are applied. Never edit an applied migration; add sequentially.
18. `delete_account_cascade` (migration 013) owns FK deletion order and returns orphaned member IDs. Change the function, never write ad-hoc cascade deletes. Non-owner deletion skips it and relies on `profiles.user_id → auth.users ON DELETE CASCADE`.

## Auth

19. Login must stay a native `<form method="POST" action="/api/auth/login">` with a 303 redirect. **Do not revert to `fetch()`** — it breaks cookie timing on Vercel HTTPS and causes a silent redirect loop. (Signup's `fetch()` route is fine; it has no cookie-sensitive redirect.)
20. `handle_new_user` fires before auth completes, so RLS policies on `roles`/`profiles` must not use `TO authenticated`.
21. `service_role` bypasses RLS but **not** table-level grants. On "permission denied for table X": `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;`.
22. Duplicate signup emails are not an error — Supabase returns `{ user: null, session: null }` with `error: null` to prevent enumeration. Detect `!data.user && !data.session`; the `identities` check does not work.
23. Invite accept: create the user with `admin.auth.admin.createUser({ email_confirm: true })`, and do **not** put `org_id` in `user_metadata` — that makes `handle_new_user` skip profile creation while the accept route is already inserting it. Filter pending invites with `.is('accepted_at', null)`.
24. `/invite/[token]/page.tsx` requires `export const dynamic = 'force-dynamic'`.
25. Rate limiters (`src/lib/rate-limit.ts`) **fail open** when the Upstash env vars are absent — production has no rate limiting until they are set on Vercel. Signup 5/IP/hr, login 10/IP/15min.
26. Resend sends from `noreply@invites.letroflow.com`. `onboarding@resend.dev` only delivers to the account owner.

## Domain values

27. `tenants.right_to_rent_status` ∈ `not_checked` | `unlimited` | `time_limited` | `failed`. `'passed'` and `'not_applicable'` violate the check constraint.
28. Tenancy status flow: `active` → `periodic` → `in_notice` → `ended`. Type is AST.
29. UK-first: DD/MM/YYYY display, `YYYY-MM-DD` storage, GBP, UK postcodes.
30. Compliance: Gas Safety annual · EICR 5y · EPC 10y (min band E) · deposit protected within 30 days · alerts at 90/60/30 days before expiry.
31. `organisations.plan` ∈ `free` | `starter` | `pro` | `enterprise`. Stripe flow: Checkout → webhook → Edge Function → update `plan`.

## Role visibility (sidebar)

| Nav | owner | manager | accountant | staff | maintenance | cleaner | viewer |
|---|---|---|---|---|---|---|---|
| Dashboard | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Properties | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ |
| Tenancies | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Tenants | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Rent Ledger | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ |
| Compliance | ✅ | ✅ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Maintenance | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ✅ |
| Team | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Settings | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |

32. Cleaner gets a separate simplified task interface, not the main dashboard.

## Working agreement

33. Ask before adding any npm dependency.
34. Add to this file only when a fact would change future code. Completed work goes in `CHANGELOG.md`, not here.

## Now

- Stripe billing: start with the webhook route and a test-mode product.
- Migration 017 (widens the `charges.charge_type` CHECK constraint to match the UI's type options) needs running in the Supabase SQL Editor if not already applied — without it, Maintenance/Insurance/Management Fee/Deposit Return/Legal charges fail to insert.
- `npm run lint` has ~75 pre-existing `react-hooks` errors (`set-state-in-effect`, `static-components`). Fix opportunistically.
