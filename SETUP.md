# Weekly Cricket — setup (all on Cloudflare, no commands needed)

You need: a free Cloudflare account and a GitHub account. Everything is done by clicking.

## Step 1 — Put the files on GitHub
1. Unzip `cricket.zip` on your phone/computer.
2. Open your repo `vsshegur/cricket` on github.com → **Add file → Upload files**.
3. Upload the **contents** of the unzipped `cricket` folder (so `package.json` is at the top level of the repo, not inside a subfolder). Include the `functions`, `src` and `public` folders. Click **Commit changes**.

## Step 2 — Create the website on Cloudflare Pages
1. dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Pick the `cricket` repo. Build settings:
   - Framework preset: **None** (or Vite)
   - Build command: `npm run build`
   - Build output directory: `dist`
3. Click **Save and Deploy**. (The first deploy will say "not set up yet" until Steps 3–4 are done. That is normal.)

## Step 3 — Create the database (D1)
1. Cloudflare → **Storage & databases** → **D1 SQL database** → **Create database**. Name it `cricket`.
2. Open it → **Console** tab.
3. Open `schema.sql` from this project, copy ALL its text, paste into the console, click **Execute**. (Do this once only.)

## Step 4 — Create the photo storage (R2)
1. Cloudflare → **R2 object storage** → **Create bucket**. Name it `cricket-photos`. (Cloudflare may ask you to add a payment card to enable R2; the free allowance of 10 GB is far more than you need.)

## Step 5 — Connect them to your website
1. **Workers & Pages** → your `cricket` Pages project → **Settings** → **Bindings** → **Add**:
   - **D1 database** → Variable name: `DB` → choose `cricket` → Save.
   - **R2 bucket** → Variable name: `PHOTOS` → choose `cricket-photos` → Save.
   (The names `DB` and `PHOTOS` must be exactly like this, in capitals.)
2. **Deployments** tab → on the latest deployment click **⋯ → Retry deployment** so the bindings take effect.

## Step 6 — Use it
1. Open your `*.pages.dev` address. Tap **New here? Create an account** and register (you become the owner).
2. **Group** tab → create your group. **Players** tab → add players (photos optional).
3. To add another organizer: **Group → Invite someone → Create invitation link**, send them the link on WhatsApp. They open it, create their own account, and join automatically. You can change their role or remove them any time; removal takes effect immediately.
4. Install on your phone: Android Chrome → menu → **Install app**; iPhone Safari → Share → **Add to Home Screen**.

## Good to know
- Sign-in is email + password (no Google setup needed). There is no "forgot password" email yet, so ask the owner/keep your password safe.
- Invitation links work once, expire in 7 days, and are not tied to an email address: only send them to the person you want.
- Other organizers' changes appear within ~15 seconds (auto-refresh), not instantly.
- If something says "Server not set up yet", Step 5 (bindings) or the retry deployment was missed.
