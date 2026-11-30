# StockSheet — Inventory & Order Manager

Store inventory, order catalog, Excel/CSV import & export, and DeepSeek-powered Voice AI order search built with React, Vite, Tailwind CSS, TypeScript, and serverless API routes.

---

## Step 1: Push This Project to Your GitHub Repository

### Option A — From AI Studio (Fastest)
1. Click the **Save to GitHub** (GitHub icon) button in the top toolbar of AI Studio.
2. Sign in to GitHub if prompted, choose your account/organization, and create a new repository (or select an existing one).
3. Push to the `main` branch.

### Option B — From Your Computer (Local Git)
If you downloaded the project ZIP instead:

```bash
git init -b main
git add .
git commit -m "Initial commit: StockSheet app"
git remote add origin https://github.com/Sayem1995/Stock-Sheet.git
git push -u origin main
```

---

## Step 2: Deploy to Vercel & Enable Voice AI

1. Go to [vercel.com/new](https://vercel.com/new) and import your GitHub repository.
2. Vercel automatically detects `vercel.json` (Vite frontend + `/api/voice-assistant/*` serverless routes).
3. Under **Environment Variables**, add:
   - **Name**: `DEEPSEEK_API_KEY`
   - **Value**: Your DeepSeek API key
   - **Environments**: Production, Preview, Development
4. Click **Deploy**.

Your app and Voice AI endpoints (`/api/voice-assistant/status` and `/api/voice-assistant/parse`) will now be live on your Vercel URL, with your `DEEPSEEK_API_KEY` kept strictly on the server side.

---

## Step 3: Enable Automated GitHub Actions Deploys (Optional)

This repository includes `.github/workflows/deploy.yml`, which automatically runs TypeScript checks (`npm run lint`) and builds the app (`npm run build`) on every pull request and push to `main`.

To let GitHub Actions automatically deploy to Vercel Production after checks pass:

1. Create a Vercel Access Token at [vercel.com/account/tokens](https://vercel.com/account/tokens).
2. Find your **Project ID** and **Org (Team/User) ID**:
   - In Vercel, open your project → **Settings → General** (for Project ID) and your account/team **Settings → General** (for Org/Team ID), or run `npx vercel link` locally and check `.vercel/project.json`.
3. In your GitHub repository, open **Settings → Secrets and variables → Actions → New repository secret** and add these three secrets:
   - `VERCEL_TOKEN`
   - `VERCEL_ORG_ID`
   - `VERCEL_PROJECT_ID`

Once added, every push to `main` automatically verifies types, builds the bundle, and deploys to Vercel Production. *(If those secrets are not added yet, the build verification still passes cleanly and skips the CLI deploy step.)*

---

## Local Development

1. Copy `.env.example` to `.env` and set your `DEEPSEEK_API_KEY`:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies and start the full-stack dev server on port `3000`:
   ```bash
   npm install
   npm run dev
   ```
3. Useful scripts:
   - `npm run dev` — Starts the Express + Vite full-stack dev server on `http://localhost:3000`
   - `npm run lint` — Runs TypeScript type checking (`tsc --noEmit`)
   - `npm run build` — Builds the production frontend into `dist/`
   - `npm run start` — Serves the built app in production mode via `node server.ts`
