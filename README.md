# What I Eat

Private meal photo & notes tracker — Vite + React + shadcn/ui on a single Cloudflare Worker with D1 and R2.

## Stack

- **Frontend:** Vite, React, TypeScript, shadcn/ui, Tailwind CSS, React Router
- **Backend:** Hono on Cloudflare Workers
- **Storage:** D1 (SQLite) for entries, R2 for photos
- **Auth:** Two access keys (owner + dietitian) — no passwords

## Manual setup (one time)

### 1. Create Cloudflare resources

```bash
cd ~/what-i-eat

# D1 database
wrangler d1 create food-tracker-db
# Copy the database_id into wrangler.jsonc

# R2 bucket
wrangler r2 bucket create meal-photos

# Apply migrations locally
wrangler d1 migrations apply food-tracker-db --local

# Apply migrations to production
wrangler d1 migrations apply food-tracker-db --remote
```

### 2. Generate access keys

```bash
openssl rand -base64 32   # owner key
openssl rand -base64 32   # dietitian key
```

### 3. Set secrets

```bash
wrangler secret put OWNER_ACCESS_KEY
wrangler secret put DIETITIAN_ACCESS_KEY
```

For local dev, create `.dev.vars`:

```
OWNER_ACCESS_KEY=your-owner-key
DIETITIAN_ACCESS_KEY=your-dietitian-key
```

## Local development

```bash
cd ~/what-i-eat
npm install
wrangler d1 migrations apply food-tracker-db --local
npm run dev
```

Open the URL shown by Vite/wrangler. Enter your owner key to log meals, or the dietitian key to view and add dietitian notes.

## Deploy

**Interactive setup (recommended for first deploy):**

```bash
cd ~/what-i-eat
npm install
npm run setup
```

This creates D1 + R2, applies migrations, configures access keys (you choose generate or enter manually), and deploys.

**Change keys later:**

```bash
npm run setup:keys
```

**Manual deploy** (after one-time setup):

```bash
npm run deploy
```

**Auto-deploy from Git (recommended):** connect the repo in the Cloudflare
dashboard (**Workers & Pages → Create → Connect to Git**) with build command
`npm run build` and deploy command `npm run deploy:ci`. After that, every push
to your production branch builds, applies D1 migrations, and deploys
automatically. Full walkthrough in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**.

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for the full guide, GitHub auto-deploy, custom domains, and troubleshooting.

## Pushing changes (dev workflow)

1. Make your change and run it locally with `npm run dev`.
2. If you added a `migrations/*.sql` file, apply it locally: `npm run migrate:local`.
3. For any user-facing change, bump the version and add an entry at the top of
   `src/lib/changelog.ts` (this powers the in-app "What's new" popup).
4. Commit and push:

   ```bash
   git add -A
   git commit -m "describe your change"
   git push
   ```

   With Git auto-deploy connected, the push ships to production automatically.
   Otherwise deploy manually with `npm run deploy`.

## Usage

- **Owner key:** Full CRUD — log meals, upload photos, edit notes, delete entries.
- **Dietitian key:** Read all meals/photos; edit `dietitian_notes` only.
- Keys are entered once and stored in `sessionStorage` as `X-Access-Key` on API calls.

Share the deployed URL + dietitian key with your dietitian.

**One-click link for your dietitian:**

```
https://your-app.workers.dev/?key=DIETITIAN_KEY_HERE
```

Opening this URL validates the key, saves it in the browser session, removes `?key=` from the address bar, and goes straight to the meal timeline. She won't need to type the key manually.

## License

[MIT](LICENSE)
