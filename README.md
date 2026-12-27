# Platebar — fitness & nutrition coach

A phone-first web app (installable to your home screen) that combines:

- **Nutrition tracking** (like MyFitnessPal / Cronometer): food diary by meal, calories + macros + 13 micronutrients, food search, **barcode scanning**, **AI meal photo scanning**, **AI "describe what you ate"**, nutrition-label reading, quick add, custom foods, saved meals, copy from yesterday, water and weight tracking.
- **Workout tracking** (like Hevy): live workout logger with previous-set values, warm-up/failure/drop sets, RPE, rest timer, routines, exercise library with history and est. 1RM charts, PR detection, cardio sessions (time and distance).
- **Hevy sync**: import all your Hevy workouts, routines and exercises with your Hevy API key, and send workouts and AI-planned routines back to Hevy. Or import the Hevy (or Strong) CSV export.
- **AI coach** (Claude Haiku 5.5 or Google Gemini): generates your weekly plan (lifting, cardio with heart-rate zones, rest days and nutrition targets) from your goals and real history, and chats with you about your data.
- **Progress**: weight trend, calories vs target, weekly training volume.
- **Accounts (email and password) and cloud sync** (Supabase, optional). Without it, data lives on the device.

## Deploy (about 10 minutes)

### 1. Put it on Netlify
1. Go to [app.netlify.com](https://app.netlify.com) → **Add new project → Import an existing project → GitHub** and pick this repo.
2. Netlify reads `netlify.toml`, so leave the build settings as they are. Click **Deploy**.

### 2. Add one AI key
Pick one (or add both: the app uses Claude first and switches to Gemini if Claude is busy).

**Claude (recommended, pay-as-you-go, very cheap).** The app uses Claude Haiku 5.5, Anthropic's cheapest model ($0.10 per million input tokens, $0.50 per million output). A food photo scan costs a fraction of a cent.
1. Go to [platform.claude.com](https://platform.claude.com) → **Billing** and add a few dollars of credit ($5 lasts a long time).
2. **API keys → Create key**.
3. In Netlify: **Project configuration → Environment variables → Add a variable**. Key `ANTHROPIC_API_KEY`, value your key.

**Gemini (free tier).** Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey) → **Create API key**, then add it in Netlify as `GEMINI_API_KEY`. Free, but the free models are sometimes overloaded.

Then **Deploys → Trigger deploy → Deploy project**.

If Netlify won't let you combine "Contains secret values" with "Same value for all deploy contexts", either uncheck the secret box or paste the key into the Production box only. The key stays on Netlify's servers either way.

### 3. Install it on your phone
Open your Netlify URL in Safari or Chrome, then tap **Share → Add to Home Screen** (iPhone) or **⋮ → Install app** (Android). It opens full-screen like a native app.

### 4. Connect Hevy (optional)
In the app go to **Settings → Hevy**, paste your key from [hevy.com/settings?developer](https://hevy.com/settings?developer) (needs Hevy Pro), and tap **Connect**. No Hevy Pro? Export a CSV in Hevy (**Profile → Settings → Export & Import Data → Export Workouts**) and import it under **Settings → Import CSV**.

## Accounts and sync between devices (Supabase, free)
Without this, everything is saved in your phone's browser only. Use **Settings → Export backup** now and then.

### A. Create the Supabase project (3 min)
1. Create a free project at [supabase.com](https://supabase.com). Note the **project ref**, the random ID in its URL (`https://<project-ref>.supabase.co`).
2. **SQL Editor → New query**, paste all of [`supabase/schema.sql`](supabase/schema.sql), then **Run**. This creates the sync table and the "Delete account" function. It's safe to run again after updates.
3. **Authentication → URL Configuration**:
   - **Site URL**: your Netlify URL, e.g. `https://your-site.netlify.app`
   - **Redirect URLs**: add `https://your-site.netlify.app/**` (and `http://localhost:5173/**` if you run it locally)

### B. Skip email confirmation (recommended for a personal app)
**Authentication → Sign In / Providers → Email**: turn off **Confirm email** and click **Save**. You can then create your account and sign in right away. With it on, Supabase's free email sending is limited to a few emails per hour.

### C. Connect it to Netlify
Use one of these:
- **Easiest:** in Netlify, **Extensions → Supabase → Install**, then connect your Supabase project in the project's extension settings. It adds the URL and key variables for you.
- **By hand:** in Supabase, **Project Settings → API Keys / Data API**, copy the **Project URL** and the **anon / publishable** key. Add them in Netlify as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Do **not** tick "Contains secret values" for these two: they are public keys the browser needs, and row-level security protects the data.

Then add `ALLOWED_EMAILS` with the email you'll sign up with, so only you can use the AI, and **Deploys → Trigger deploy → Deploy project**.

The app now opens on a sign-in screen. Tap **Create account** once, then sign in on each device, and everything you log syncs across them. **Settings → Account & data** shows your account and has **Sign out** and **Delete account**. **Forgot password?** emails you a link. Open it on the same device and the app asks for a new password.

**Troubleshooting**
- *"Email not confirmed"*: turn off **Confirm email** (step B), or click the link in the confirmation email.
- *Email links open the wrong site or localhost*: fix Site URL / Redirect URLs (step A3).
- *"Cloud table missing"*: run `supabase/schema.sql` (step A2).

> **Why set up accounts?** Without Supabase, the `/api/ai` endpoint is open to anyone who finds your URL, and they could spend your AI credits (Claude) or use up your free quota (Gemini). With Supabase and `ALLOWED_EMAILS`, only you can use it.

## All environment variables

| Variable | Required | What it does |
|---|---|---|
| `ANTHROPIC_API_KEY` | one of these two | AI with Claude (food scanning, weekly plans, coach) |
| `GEMINI_API_KEY` | one of these two | AI with Gemini; also the backup when both are set |
| `CLAUDE_MODEL` | no | Pins a Claude model (default: `claude-haiku-5-5`) |
| `GEMINI_MODEL` | no | Pins a Gemini model (default: newest Flash) |
| `AI_PROVIDER` | no | Set to `gemini` to try Gemini before Claude |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | no | Accounts and cloud sync (the Netlify Supabase extension's `SUPABASE_DATABASE_URL` / `SUPABASE_ANON_KEY` also work) |
| `ALLOWED_EMAILS` | no | Limits AI use to these signed-in emails |
| `HEVY_API_KEY` | no | Server-side Hevy key (otherwise paste it in Settings) |
| `USDA_API_KEY` | recommended | Free, instant key from [fdc.nal.usda.gov/api-key-signup](https://fdc.nal.usda.gov/api-key-signup). Photo and text scans look up every food in USDA FoodData Central and use its values, with the entry shown as the source. Without a key the shared `DEMO_KEY` is used, which is often rate-limited; scans then fall back to AI estimates (and say so) |

## Run locally
```bash
npm install
echo "ANTHROPIC_API_KEY=your-key" > .env   # or GEMINI_API_KEY; .env is git-ignored
npm run dev
```
`npm run dev` runs the Netlify functions (`/api/ai`, `/api/food`, `/api/hevy`) inside Vite, so you don't need the Netlify CLI.

## How it's built
- React + TypeScript + Vite + Tailwind CSS. It's a PWA, so it installs to the home screen.
- Data is stored on-device in IndexedDB (zustand). Optional Supabase sync stores one row per data collection, newest change wins.
- Netlify Edge Functions in `netlify/edge-functions/` keep API keys on the server:
  - `ai.ts`: Claude or Gemini via `shared/llm.ts` (food photo, nutrition label, text parsing, weekly plan, coach chat)
  - `food.ts`: Open Food Facts (barcodes and search) and USDA FoodData Central
  - `ai.ts`: scans ask the AI for each food and its portion, then replace its nutrient guesses with the matching USDA entry (`shared/usda.ts`)
  - `hevy.ts`: proxy to the Hevy public API
- Barcode scanning uses ZXing in the browser camera (works on iPhone Safari and Android Chrome over HTTPS).

Nutrition and AI estimates are approximate and not medical advice.
