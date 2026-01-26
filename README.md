# Council of Experts

Council of Experts is a multi-model writing arena built with the GitHub Copilot SDK. Three models respond to your prompt in parallel, then a final judge model fuses the best ideas into one polished answer.

## What it does

- **Round 1:** GPT-4.1, Grok, and GPT-5 Mini stream their responses side-by-side.
- **Round 2:** GPT-5.2 reviews those responses and delivers a final verdict.
- **Live streaming UI:** Watch every model’s response update in real time.
- **Single entry point:** `public/index.html` is the only example app.

## Copilot SDK features used

- **`CopilotClient`** to start the local Copilot session manager.
- **`createSession`** for multiple concurrent model sessions.
- **Streaming events (`SessionEvent`)** to deliver incremental tokens to the UI.
- **`sendAndWait`** to drive each model run with timeouts and error handling.
- **Session lifecycle management** (`destroy`, `abort`) for cleanup and safety.

## Run it locally

1. Install dependencies.
2. Start the UI server.
3. Visit `http://localhost:5173`.

```bash
npm install
npm run ui
```

### Configuration

Optional environment variables:

- `PORT` (default: `5173`)
- `MULTI_MODEL_TIMEOUT_MS` (default: `180000`)
- `MULTI_MODEL_COMBINER_MAX_CHARS` (default: `6000`)

## Screenshots

Screenshots are stored in `screenshots/`:

- `prompt-ready.png` — prompt typed, before generation
- `final-output.png` — all model outputs complete

To (re)generate them with Playwright:

```bash
npx playwright test scripts/playwright-screenshots.spec.mjs --reporter=line
```

## Scripts

- `npm run ui` — run the Council of Experts UI server
