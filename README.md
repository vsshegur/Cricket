# Weekly Cricket — Phase 1 (database + team engine)
1. Supabase → SQL Editor → paste `supabase/migrations/001_schema.sql` → Run.
2. Authentication → Providers: enable Google + Email. Add your Cloudflare Pages URL under URL Configuration.
3. Copy `.env.example` to Cloudflare Pages env vars (Settings → Environment variables).
4. Cloudflare Pages: build `npm run build`, output `dist` (once the UI phase is added).
Invitations: owner calls `create_invitation` -> gets a one-time token -> share link `/join?token=...`; invitee signs in and calls `accept_invitation`.

## Phase 2 (this version)
Run `002_realtime.sql` too. Cloudflare Pages: framework Vite, build `npm run build`, output `dist`, env vars from `.env.example`.
Invite link format: `https://YOUR-SITE/?token=...` (invitee signs in with the invited email, then it is accepted automatically).

## Phase 3
Also run `003_save_match.sql` (atomic match save). New: Match tab (attendance, First Distribution Group, teams, swaps, captains, toss) and Quick Toss from Home.

## Phase 4
Also run `004_update_match.sql`. New: History tab (search by date/player, view, edit teams/captains/toss, delete) and Player stats. Pairing history is a database view over confirmed matches, so edits/deletes always recalculate correctly.

## Phase 5
No new SQL. WhatsApp text/image sharing (Match "saved" screen and History detail), PWA (manifest, icons, service worker caching the app shell only), offline banner, "Install app" button where the browser supports it.
Announcements never include the distribution group or balance score.
