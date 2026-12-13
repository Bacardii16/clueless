# Clueless: your own website

This folder is the full Clueless game plus a small server and database, ready for **Vercel** (hosting) and **Supabase Postgres** (database). Both are free for a friends-sized game. Note: Supabase pauses a free project after about a week with nobody playing. If online saving stops, open supabase.com → your project → **Restore**. The game keeps working on each phone meanwhile.

## What's inside

| File | What it does |
|---|---|
| `index.html` | The whole game |
| `host.js` | Connects the game to your server: online saving, leaderboard, shared dares, AI |
| `india-map.json` | The India map for the Map tab |
| `api/` | The server (Vercel runs these automatically) |
| `lib/` | Database and sign-in helpers used by the server |
| `manifest.webmanifest`, `icon*` | Lets friends "Add to Home Screen" like an app |
| `package.json` | Tells Vercel which database library to install |

## Set it up (about 15 minutes, all in the browser)

### 1. Put the files on GitHub
1. Make a free account at github.com if you don't have one.
2. Click **+** (top right) → **New repository**. Name it `clueless`, keep it **Private**, click **Create repository**.
3. On the next page click **uploading an existing file**.
4. Unzip this folder on your computer and drag **everything inside it** (not the folder itself) into the page. You should see `index.html`, `host.js`, `api`, `lib` and the rest at the top level.
5. Click **Commit changes**.

### 2. Put it on Vercel
1. Go to vercel.com and **Sign up with GitHub**.
2. Click **Add New… → Project**, find `clueless`, click **Import**.
3. Leave every setting as it is (Framework Preset: **Other**). Click **Deploy**.
4. When it finishes you get a link like `clueless-yourname.vercel.app`. The game already works there, saving on each phone.

### 3. Connect the database
1. In your Vercel project, open the **Storage** tab → **Create Database** → **Supabase** → **Continue**.
2. Pick the **Free** plan and the region closest to you (South Asia / Mumbai). Click **Create**.
3. When it asks which project to connect, choose `clueless` and keep all environments ticked. Click **Connect**.
4. Go to the **Deployments** tab → the **⋯** on the latest deployment → **Redeploy**.

You don't need to create tables. The game makes them by itself the first time someone plays.

### 4. Turn on AI (Antakshari song check, new AI puzzle packs)
1. Get a key at console.anthropic.com → **API Keys** → **Create Key**. Add a few dollars of credit under **Billing**.
2. In Vercel: **Settings → Environment Variables**. Add:
   - Name `ANTHROPIC_API_KEY`, value: your key.
3. Redeploy again (Deployments → ⋯ → Redeploy).

Your key stays on the server. Players never see it.

Optional settings (same place):
- `AI_DAILY_LIMIT`: AI requests each phone can make per day. Default `60`.
- `AI_MODEL_QUICK` / `AI_MODEL_DEFAULT`: change the AI models. Defaults `claude-haiku-5-5` and `claude-sonnet-5-5`.

### 5. Share it
Send your friends the `.vercel.app` link. To use your own domain, go to **Settings → Domains** in Vercel.

## How it works for players
Exactly like now: **tick your name** on the welcome screen. No passwords, no sign-up.
- **Ticked players save online.** Tick Tiger on any phone and Tiger's points, badges and streaks are there.
- **New players** added on one phone show up on everyone's welcome screen, with their avatar.
- **"Me"** stays separate on each phone.
- **Friends leaderboard:** the home leaderboard shows everyone's online points (switch to "This phone" to see only this phone).
- **Deep Cut:** answers from every phone count towards how rare an answer is.
- **7 Up 7 Down:** dares and confessions anyone adds are shared with everyone, tagged "FROM A FRIEND".
- If the database is ever unreachable, the game keeps working and saves on the phone.

Same as before, anyone with the link can tick any name, so only share it with friends.

## See or edit your data
In Vercel → **Storage** → your Supabase database → **Open in Supabase** → **Table Editor**:

| Table | What's in it |
|---|---|
| `docs` | Saved progress. `data/users/group/p_tiger` is Tiger, `data/users/group/roster` is the player list. Deep Cut answers are the `deepcut/…` rows |
| `shared` | Dares and confessions friends added. Delete a row to remove one |
| `ai_usage` | AI requests per phone per day |
| `devices`, `sessions` | One row per phone that has opened the game |

To reset a player, delete their `data/users/group/p_<name>` row in `docs`.

## Updating the game later
When the game gets new features, replace `index.html` in your GitHub repo (open it → pencil icon, or **Add file → Upload files** to overwrite). Vercel redeploys by itself in about a minute.

## Game alerts (push notifications)

Alerts are optional. Without these keys the site works and the alerts row is simply hidden.

1. On your Mac, in this folder, run: `npx web-push generate-vapid-keys`
2. In Vercel → your project → Settings → Environment Variables, add:
   - `VAPID_PUBLIC_KEY` = the Public Key it printed
   - `VAPID_PRIVATE_KEY` = the Private Key it printed (keep this secret, never commit it)
   - `VAPID_SUBJECT` = `mailto:you@example.com` (optional)
3. Redeploy. On iPhone, players must add Clueless to the Home Screen first; then tap "Turn on" in any live-game lobby.
