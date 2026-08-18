# Instruction audit — 11 Aug 2026

## Scope

Audited: `CLAUDE.md` (618 lines, 4,878 words), `AGENTS.md` (44 words), project knowledge (repo files only — no other rules found), and my own standing memory of this project. No hooks or custom skills are configured on this project, so there was nothing to audit there.

## A note on the test

Your three questions, read literally, invert: "would you already do this without being told?" — a *no* there means the rule is load-bearing, not that it should go. I applied your stated intent instead ("keep only the rules you would actually fail without"), so a rule was **removed** if any of these was true:

1. I would do it anyway without being told.
2. It patches a failure mode I no longer have.
3. It conflicts with, or duplicates, something else in the file.

Kept rules are ones where, not knowing them, I would confidently write code that is wrong — and could not reliably discover the correct answer by reading the repo.

## Removed — I'd do this anyway

| Rule | Why |
|---|---|
| "No `any` types; no plain `.js` files" | `strict` in tsconfig already enforces it, and I match existing file conventions. |
| "Never skip migrations — write SQL before the frontend" | Default behaviour; also implied by the DB rules. |
| "Never change the tech stack" | Kept as a half-line in Context, dropped as a standalone rule. |
| "Admin client is server-only; never expose the service role key" | I will not put a service role key in a client component. |
| Commands block (`npm run dev/build/lint`) | Standard scripts, readable from `package.json`. |
| Path alias `@/` → `src/`, no `../../` | Discoverable from `tsconfig.json` and every existing import. |
| Skeleton widths must be deterministic (no `Math.random()`) | I know `Math.random()` breaks SSR hydration. |
| Inline `display` defeats Tailwind's `hidden` | Inline styles beating classes is CSS cascade basics. |
| `minmax(0, 1fr)` instead of `1fr` in grids | Well-known grid overflow fix. |
| Auth page logo goes inside the card | Cosmetic, and visible in any auth page you'd open. |
| "Read this file fully before writing any code" | I read the whole context file regardless — and at 618 lines the instruction was working against itself. |

## Removed — status, not instruction

| Content | Why |
|---|---|
| Frontend Build Status table (~55 ✅ rows) | A changelog. It changes no decision I make; it just costs context on every session. Preserved in `CHANGELOG.md`. |
| Migration status table (13 rows) | Collapsed to one line: "001–013 applied, add sequentially." |
| Landing page file inventory · logo asset inventory · favicon wiring | Describes files that exist. Reading the folder is more reliable than a list that drifts. |
| Rent Ledger overflow fix · Properties unit model · EditButton pattern · column dividers · compact columns | Post-hoc narratives of shipped code. They document *what happened*, not what I must do next time. |
| 13-layer stack table | Most rows are service names with no behavioural instruction. Compressed to one line. |
| "Update this file after each task (mark ✅)" | This rule is the direct cause of the file's growth. Replaced with: only add facts that would change future code. |

## Removed — conflicts

| Conflict | Resolution |
|---|---|
| "Use mock data from `@/lib/mock-data.ts` first; wire Supabase after" vs. the status table showing **every** page already on real Supabase data | Removed. Following it today would mean regressing a finished page. |
| Invite acceptance flow documented twice (Email Invites *and* Patterns & Notes), with different levels of detail | Merged into one rule. Two copies means one will go stale silently. |
| `updated_at` triggers + indexes appear in both "Database" and "Claude Code Rules" | Kept once, in Database. |
| Stack layer 3 says **PgBouncer**; Supabase now uses **Supavisor** (port 6543, transaction mode) | Removed the stale name. Worth confirming your connection string is on 6543 — serverless will exhaust direct connections. |
| Stack layer 9 says Upstash rate limiting "when scaling"; it is already shipped on signup and login | Removed the hedge; the live limits and their fail-open behaviour are now a rule. |
| `CLAUDE.md` claims to be the "single source of truth" while `AGENTS.md` instructs reading `node_modules/next/dist/docs/` | Flagged, not resolved by me — see below. |

## Kept

35 rules, all falling into three groups:

- **Things I would get wrong by default** — `.insert().select()` failing under RLS, the `right_to_rent_status` constraint values (I would write `'passed'`), Supabase returning `{user: null, session: null}` for duplicate emails, `TO authenticated` breaking `handle_new_user`, `service_role` grants vs. BYPASSRLS, `force-dynamic` on the invite page.
- **Unguessable project architecture** — `useOrgData()` and the no-queries-in-pages rule, the AppShell/PageWrapper wrapper, `hideActionOnMobile`, the Crystal tokens, the hostname rewrite, the role matrix, the GooeyNav gotchas.
- **Documented failed approaches** — the native-form login (never revert to `fetch()`), the reverted theme toggle. These are the highest-value lines in the file: they stop repeat work.

## Two things worth your attention

**1. `AGENTS.md` is the most valuable instruction you have, and `CLAUDE.md` may now contradict it.** You are on Next.js 16.2.6, which is past my training data. `AGENTS.md` correctly tells me to read `node_modules/next/dist/docs/` before writing code — that is a real weakness of mine, not a redundant instruction. But `CLAUDE.md` contains Next.js code patterns written against older conventions, and it calls itself the single source of truth. If those patterns are stale, I will follow them over the docs. Consider adding one line to `CLAUDE.md`: *"For Next.js APIs, `AGENTS.md` and the on-disk docs win over anything here."* I did not add it myself since it's a judgement call about which you'd rather trust.

**2. I did not touch `AGENTS.md`.** Its content sits between `<!-- BEGIN:nextjs-agent-rules -->` and `<!-- END:nextjs-agent-rules -->`, which means it is generated and will be overwritten. Any edit belongs outside those markers.
