# Clueless: your own website

This folder is the full Clueless game plus a small server and database, ready for **Vercel** (hosting) and **Supabase Postgres** (database). Both are free for a friends-sized game. Note: Supabase pauses a free project after about a week with nobody playing. If online saving stops, open supabase.com → your project → **Restore**. The game keeps working on each phone meanwhile.

## What's inside

| File | What it does |
|---|---|
| `index.html` | The whole game |
| `host.js` | Connects the game to your server: online saving, leaderboard, shared dares, AI |
| `profiles.js` | Profiles: PIN login, find my profile, groups, friends, photo, delete |
| `india-map.json` | The India map for the Map tab |
| `api/` | The server (Vercel runs these automatically) |
| `lib/` | Database and sign-in helpers used by the server |
| `manifest.webmanifest`, `icon*` | Lets friends "Add to Home Screen" like an app |
| `package.json` | Tells Vercel which libraries to install (database, alerts, email) |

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
- `AI_20Q_LIMIT`: 20 Questions answers each phone can get per day (short and cheap). Default `200`, about 10 games.
- `AI_MODEL_QUICK` / `AI_MODEL_DEFAULT`: change the AI models. Defaults `claude-haiku-5-5` and `claude-sonnet-5-5`.

### 5. Share it
Send your friends the `.vercel.app` link. To use your own domain, go to **Settings → Domains** in Vercel.

## How it works for players
Each player has their own **profile** with a short **PIN** (1 to 4 of anything: a number, letter or emoji).
- **A phone only shows its own profiles** plus a "Me" guest. Nobody sees everyone else's names on the welcome screen.
- **New phone?** Tap **Find my profile**, type your name, enter your PIN. That phone remembers you after that.
- **First time?** Tap **New profile**. Add a recovery email so a forgotten PIN can be reset.
- **Forgot PIN:** a 6-digit code is emailed to the profile's recovery email.
- **Private by default:** only friends and people in your groups can see your profile, photo and stats.
- **Groups:** make one on the Me page and share its code or invite link (`yoursite/?join=CODE`). Each group has its own shared leaderboard.
- **Leaderboard:** **Personal** shows the profiles on this phone. **Shared** shows a group's (or your friends') scores.
- **Players from before PINs:** they were moved into profiles with no PIN yet, all in a group called "Clueless OG". The first time someone opens their old profile they set its PIN. Tell your friends to do this soon, so nobody else claims their name.
- **Wrong PINs:** 5 wrong tries locks that profile on that phone for 15 minutes; 20 wrong tries from anywhere locks it for an hour. "Forgot PIN" still works.
- **Statue:** red light, green light. The phone's motion sensor counts steps on green and catches movement on red. A player calls the light, or it runs by itself.
- **Marco Polo:** one seeker hunts by beeps (GPS). Shouting MARCO makes every hidden phone answer POLO.
- **How login works:** five animated cards in `profiles.js` (`HOWTO`). They open once per phone on the login screen, and again from there or from the Me page.
- **Filmy Chain:** connect two movies through shared actors. The movie and cast list (412 Hindi movies from 2005 on, from Wikipedia) is built into the page. Two-phone races use `api/race.js` and the table `races`; both phones need the same version of the site.
- **Sea Battle, Carrom and Fake Facts:** playing on separate phones uses `api/room.js` and the table `rooms` (made automatically, rows clear after 3 hours). Carrom's physics are in `lib/carrom.js` and also in the page; the two must stay the same. Fake Facts' questions are in `lib/facts.js` and also in the page. `api/` now has 12 files, which is the most Vercel's free plan allows, so add new server features to an existing file.
- **Party Night:** runs on one phone and keeps its score in that phone's storage. It opens 28 of the other games and reads who won (`PN_G` in the page lists them). A new game can be added with one line there.
- **Your own facts (Fake Facts):** saved in the table `shared` as kind `fact`. `api/shared.js` only sends them to the writer's friends and group members.
- **Pictures:** `img/` holds the 3D-rendered carrom board, coins, ships, sea effects and air hockey table (about 0.5 MB). They load only when Carrom, Sea Battle or Air Hockey is opened. The bowling lane textures, the felt table and the cricket gully and players are in there too (another 0.6 MB).
- **Colour Cards, Swing Bowling, Gully Cricket:** own-phone games use `/api/room` like Carrom. The server deals and checks every card (`lib/cards.js`), and adds up the bowling and cricket scores (`lib/scores.js`). Bowling is real 3D: `g3.js` is the 3D and physics engine (three.js and cannon-es, both MIT), loaded only when Swing Bowling is opened.
- **Air Hockey on two phones:** `api/duel.js` only introduces the phones (table `duels`, codes last 15 minutes). The game then runs directly between them. Some mobile networks block that, so the same Wi-Fi or a hotspot is safest.
- **Pichkari Wars (camera game):** everyone takes one photo of themselves in the lobby (face and shirt). In the game you aim your camera at friends and tap 💦. The phone works out who's in the crosshair from shirt colour, body and face; if two people look alike it asks who you hit. Photos never leave the phone, only a small "fingerprint" and a tiny thumbnail. The first time, it downloads the camera brain (about 20 MB) from jsDelivr and Google, then it's cached.
- **Deep Cut:** answers from every phone count towards how rare an answer is.
- **7 Up 7 Down:** dares and confessions anyone adds are shared with everyone, tagged "FROM A FRIEND".
- If the database is ever unreachable, the game keeps working and saves on the phone.

### Turn on "Forgot PIN" emails (Gmail, free)
1. Use a Gmail account for sending (a new one like `clueless.game@gmail.com` is best).
2. Turn on **2-Step Verification** for it: myaccount.google.com → **Security**.
3. Make an **app password**: myaccount.google.com/apppasswords → name it `Clueless` → **Create**. Copy the 16 letters.
4. In Vercel: **Settings → Environment Variables**, add:
   - `GMAIL_USER` = the Gmail address
   - `GMAIL_APP_PASSWORD` = the 16 letters
5. Redeploy. Gmail sends up to about 500 emails a day this way.

The app password stays in Vercel only. Never put it in the code or on GitHub.

## See or edit your data
In Vercel → **Storage** → your Supabase database → **Open in Supabase** → **Table Editor**:

| Table | What's in it |
|---|---|
| `docs` | Saved progress. `data/users/group/p_tiger` is Tiger. Deep Cut answers are the `deepcut/…` rows |
| `profiles` | One row per player: name, avatar, photo, recovery email. PINs are stored scrambled, never as typed |
| `groups`, `group_members` | Groups and who's in them |
| `friends` | Friend requests (`pending`) and friends (`ok`) |
| `device_profiles` | Which phone has unlocked which profile |
| `shared` | Dares and confessions friends added. Delete a row to remove one |
| `ai_usage` | AI requests per phone per day |
| `devices`, `sessions` | One row per phone that has opened the game |

To remove a player completely, they can use **Delete profile** on their Me page.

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
