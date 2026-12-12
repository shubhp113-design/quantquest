# QuantQuest

An institutional-style quantitative trading and finance interview preparation terminal built with **React 19**, **TypeScript**, **Vite**, **Tailwind CSS v4**, **KaTeX**, **Recharts**, and **Supabase**.

## Modules

- **Desk Overview (`/`)**: Daily check-in consistency calendar, active streak tracker, KPI telemetry, and `⌘K` / `Ctrl+K` Command Palette quick-jump.
- **Question Bank (`/questions`)**: Probability, calculus, and quant brainteasers with KaTeX + Markdown rendering, topic mastery tracking, randomizer, Gemini AI Tutor, and inline LaTeX Source Editor.
- **Company Tracks (`/tracks`)**: 2,700+ firm-specific assessment problems across **Mako Trading**, **Da Vinci Trading**, **Maven Securities**, **Susquehanna (SIG) QE**, and **Susquehanna (SIG) PSA**—lazy-loaded from structured JSON datasets.
- **Execution Math (`/math-lab`)**: High-frequency mental arithmetic drill with configurable operand ranges, Invisible Mode, Bot Race mode, and Recharts performance trends.
- **Pattern Recognition (`/sequence-lab`)**: 20 numerical and alphabetical sequence generators in open-input and multiple-choice modes with accuracy telemetry.
- **Zap-N Suite (`/zap-n`)**: Full 9-game cognitive assessment battery (*Balloon*, *Skyscraper*, *Shape Shift*, *Code Compare*, *Pin Code*, *Number Box*, *Figure It Out*, *The Switch*, *Stock Master*).
- **Market Making Desk (`/market`)**: EV and spread-execution simulations (*Market Making Dice* & *Market Making Cards*) with hidden information, stochastic market events, PnL verification penalties, and equity curve charts.

## Auth & Persistence

- **Cloud Sync (Supabase)**: Sign in or create an account to sync `activity_logs`, `questions`, `question_progress`, and `game_scores`.
- **Guest / Local Practice Mode**: Practice immediately offline without an account; streaks, scores, and personal bests are persisted locally in `localStorage`.

## Local Development

```bash
npm install
npm run dev
```

Optional `.env` overrides (defaults to the existing QuantQuest Supabase project):

```bash
cp .env.example .env
```

## Build & Deployment

```bash
npm run typecheck
npm run build
npm run preview
```

Pushes to `main` automatically build `dist/` and deploy to **GitHub Pages** via [.github/workflows/static.yml](.github/workflows/static.yml) with PWA support powered by `vite-plugin-pwa`.
