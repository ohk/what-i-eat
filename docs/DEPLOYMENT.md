# Deployment Guide — What I Eat

Deploy **What I Eat** to Cloudflare Workers with D1 (database) and R2 (photos). One Worker serves the React app and API.

## Prerequisites

- [Node.js](https://nodejs.org/) 18+
- A [Cloudflare account](https://dash.cloudflare.com/sign-up) (free tier is enough)
- This repo cloned at `~/what-i-eat`

## Quick start (interactive CLI)

The fastest way to set up and deploy:

```bash
cd ~/what-i-eat
npm install
npm run setup
```

The CLI will:

1. Verify `wrangler` login
2. Create D1 database `food-tracker-db` (if missing)
3. Create R2 bucket `meal-photos` (if missing)
4. Update `wrangler.jsonc` with your real `database_id`
5. Apply database migrations to production
6. Configure **owner** and **dietitian** access keys (generate or enter manually)
7. Store keys as Cloudflare Worker secrets
8. Optionally write `.dev.vars` for local development
9. Build and deploy (`wrangler deploy`)

At the end you get your live URL and both keys — save them somewhere safe.

### CLI modes

When you run `npm run setup`, choose:

| Mode | Use when |
|---|---|
| **Full setup + deploy** | First time, or you want everything automated |
| **Setup only** | Create resources and secrets without deploying |
| **Deploy only** | Resources already exist; just ship new code |
| **Update access keys only** | Change owner/dietitian keys without redeploying |

**To change keys after setup:**

```bash
npm run setup:keys
```

Choose **2) Enter manually** for each key (type `2` and press Enter — do not press Enter alone on the choice prompt).

When generating a key, you'll see the value and can accept (`y`), regenerate (`r`), or go back (`n`) to enter manually.

### Flags (non-interactive)

```bash
npm run setup -- --deploy-only
npm run setup -- --setup-only
npm run setup -- --keys-only
npm run setup -- --yes   # non-interactive; still prompts for key method unless you use setup:keys interactively
```

---

## Manual setup

Use this if you prefer step-by-step control or the CLI fails.

### 1. Log in to Cloudflare

```bash
npx wrangler login
npx wrangler whoami   # confirm account
```

### 2. Create D1 database

```bash
wrangler d1 create food-tracker-db
```

Copy the `database_id` from the output into [`wrangler.jsonc`](../wrangler.jsonc):

```jsonc
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "food-tracker-db",
    "database_id": "<paste-uuid-here>",
    "migrations_dir": "migrations"
  }
]
```

### 3. Create R2 bucket

```bash
wrangler r2 bucket create meal-photos
```

Already configured in `wrangler.jsonc` as binding `PHOTOS`.

### 4. Apply migrations (production)

```bash
wrangler d1 migrations apply food-tracker-db --remote
```

Re-run after any new file in `migrations/`.

### 5. Access keys

Two secrets gate the app (no passwords):

| Secret | Who uses it | Permissions |
|---|---|---|
| `OWNER_ACCESS_KEY` | You | Full CRUD — meals, photos, notes |
| `DIETITIAN_ACCESS_KEY` | Your dietitian | Read all; edit dietitian notes only |

**Interactive (recommended):**

```bash
npm run setup:keys
```

For each key, type **2** then Enter to enter your own key manually.

**Manual via wrangler:**

```bash
openssl rand -base64 32   # or choose your own 16+ char string

wrangler secret put OWNER_ACCESS_KEY
wrangler secret put DIETITIAN_ACCESS_KEY
```

Paste each key when prompted. Secrets are encrypted and never stored in git. No redeploy needed after changing secrets.

### 6. Deploy

```bash
npm run deploy
```

Equivalent to `npm run build && wrangler deploy`.

Your app will be live at:

```
https://what-i-eat.<your-subdomain>.workers.dev
```

(`what-i-eat` comes from `name` in `wrangler.jsonc`.)

### 7. Local development (optional)

```bash
cp dev.vars.example .dev.vars
# edit .dev.vars with the same keys

wrangler d1 migrations apply food-tracker-db --local
npm run dev
```

---

## After deployment

### Share with your dietitian

Send her:

- A **one-click link** (recommended):

  ```
  https://what-i-eat.<your-subdomain>.workers.dev/?key=DIETITIAN_KEY_HERE
  ```

  The app validates the key, stores it in the browser session, removes `?key=` from the URL, and opens the timeline.

- Or the plain URL + dietitian key to enter manually on the unlock screen.

Use the **dietitian** key only — never share the owner key in a link.

### Update the app

```bash
git pull
npm install          # if dependencies changed
npm run deploy
```

### New database migration

```bash
wrangler d1 migrations apply food-tracker-db --remote
npm run deploy
```

---

## GitHub auto-deploy (Cloudflare Workers Builds)

Connect the repo to Cloudflare once and every push to your production branch
deploys automatically — no local `wrangler deploy` needed.

### 1. One-time: create the backing resources

Auto-deploy does **not** create D1/R2 for you. Create them once (either run
`npm run setup` locally, or manually):

```bash
wrangler d1 create food-tracker-db     # copy the database_id
wrangler r2 bucket create meal-photos
```

Put the real `database_id` in [`wrangler.jsonc`](../wrangler.jsonc) and commit it.
The `database_id` is a resource identifier, **not a secret** — it is safe to
commit and is required for `wrangler deploy` to run in CI.

### 2. Connect the repo

1. Push this repo to GitHub.
2. Cloudflare dashboard → **Workers & Pages** → **Create** → **Workers** →
   **Connect to Git**.
3. Select the repository and your production branch.
4. **Build command:** `npm run build`
5. **Deploy command:** `npm run deploy:ci`
   - This applies any new D1 migrations to the remote database and then runs
     `wrangler deploy`. (Plain `wrangler deploy` does **not** run migrations.)

### 3. Add the secrets

Cloudflare dashboard → your Worker → **Settings → Variables and Secrets** →
add as **Secret** (encrypted):

- `OWNER_ACCESS_KEY`
- `DIETITIAN_ACCESS_KEY`
- *(optional)* `GEMINI_API_KEY`, `OPENAI_API_KEY` — external InBody vision
- *(optional)* `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — push reminders

Secrets are never read from git — set them only in the dashboard (or with
`wrangler secret put`).

### 4. Push to deploy

```bash
git add -A
git commit -m "your change"
git push
```

Every push to the connected branch builds, applies migrations, and deploys
automatically. Watch progress under the Worker's **Deployments** tab.

---

## Custom domain

To serve on your own domain, add a `routes` block to `wrangler.jsonc`:

```jsonc
"routes": [
  { "pattern": "app.example.com", "custom_domain": true }
]
```

Redeploy after changes: `npm run deploy`. Cloudflare creates the DNS record automatically when the domain is on the same account.

The default `*.workers.dev` URL remains available as a fallback.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unauthorized` on API | Wrong or missing key; re-enter on unlock screen |
| `database_id` errors | Run `wrangler d1 list --json`, update `wrangler.jsonc` |
| Photos not loading | Confirm R2 bucket `meal-photos` exists; redeploy |
| Migration failed | `wrangler d1 migrations apply food-tracker-db --remote` |
| Not logged in | `wrangler login` |
| Local dev 401 on photos | Copy keys to `.dev.vars`, restart `npm run dev` |

### Useful commands

```bash
wrangler whoami
wrangler d1 list --json
wrangler r2 bucket list
wrangler secret list
wrangler tail          # live logs
wrangler deployments list
```

---

## Security notes

- Never commit `.dev.vars` or access keys to git.
- Owner and dietitian keys are the only protection — use long random values.
- R2 bucket is private; photos are served only through authenticated API routes.
- Rotate keys by running `wrangler secret put` again with new values.

---

## Architecture (deployed)

```
Browser
   │
   ▼
Cloudflare Worker (what-i-eat)
   ├── /*     → Vite static assets (React SPA)
   └── /api/* → Hono API
                  ├── D1 binding (DB)   → meal_entries, meal_photos
                  └── R2 binding (PHOTOS) → meal-photos bucket
```

Single `wrangler deploy` updates frontend and backend together.
