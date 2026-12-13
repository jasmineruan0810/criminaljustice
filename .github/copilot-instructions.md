# Copilot Instructions — RE:START (`更生社會復歸平台`)

## Previewing & Verifying Locally

This repository deploys a zero-dependency static frontend (`public/index.html`) paired with Vercel Node.js Serverless Functions (`api/status.js`, `api/chat.js`) backed by Google Gemini, with no build pipeline.

- **Offline guide mode (`file://`)**: Open `public/index.html` directly in a browser. `checkAiConnection()` detects `location.protocol === 'file:'`, skips network calls, and runs the assistant in rule-based `實用導引模式`.
- **HTTP / Vercel mode**: Serve `public/` statically (for example, `python3 -m http.server 8000 --directory public`) for offline fallback testing, or run `vercel dev` / deploy to Vercel with `GEMINI_API_KEY` configured to exercise `/api/status` and `/api/chat`.

## High-Level Architecture

The frontend (`public/index.html`) remains a single self-contained HTML file (no external CDN scripts, stylesheets, or web fonts). Backend endpoints live in `api/` and use Node.js >=20 native `fetch` with zero npm dependencies (`package.json` sets `"type": "module"`).

### Single-File Layout (`public/index.html`)
1. **Layered `<style>` blocks in `<head>`**:
   - **Block 1**: Minified base layout and component styles on a single line (line 10), followed by multi-line v4 assistant styles (`/* v4 小助理具體回覆及引用樣式 */`).
   - **Block 2**: Life finance manager styles (`/* v2.0: life finance manager */`, `.finance-*`).
   - **Block 3**: Live job board links and verified resource directory styles (`/* v4.0 — actual job boards & verified support resource directory */`, `.rc-*`).
2. **Inline SVG sprite**: `<svg class="svg-sprite">` defines `#i-*` `<symbol>` icons referenced via `<svg><use href="#i-..."/></svg>` in HTML and `icon('i-...')` in JS.
3. **Client-side views**: Six `section.page#page-<id>` panels (`home`, `plan`, `jobs`, `resources`, `finance`, `assistant`) switched via `go(page)` and delegated `[data-page]` / `[data-goto]` clicks (no URL hash or History API routing).
4. **Shared modal & notifications**: A single `<dialog id="appDialog">` populated via `showDialog(title, body, eyebrow)` and a status bar `#toast` controlled by `toast(message)`.
5. **Application script**: One `'use strict'` IIFE holding static datasets (`defaultTasks`, `jobs`, `resources`, `helperTopics`) and module renderers (`renderTasks`, `renderJobs`, `renderResources`, `renderFinance`, `ask`).

### State Persistence & Data Flow
All persistence uses browser `localStorage` wrapped in `try/catch` blocks so the prototype still functions when storage is blocked:

| `localStorage` Key | Owner Module | Cross-View Effects |
|---|---|---|
| `restart_demo_tasks_v1` | `plan` (`tasks`) | Synced to `#page-home` progress/preview; appended from `jobs`, `resources`, and `assistant` |
| `restart_my_resume_v1` | `jobs` (`resumeData`) | Local-only resume builder inside `#page-jobs` (`我的履歷` tab); never sent to backend |
| `restart_resource_star_v3` | `resources` (`resourceStars`) | Filters `#page-resources` when `#onlyFavoriteResources` is checked |
| `restart_demo_finance_v2` | `finance` (`finance`) | Updates `#homeFinanceBalance` on `#page-home` |

`chatHistory` in the assistant is strictly in-memory (capped at 8 entries) and resets on page reload.

### Vercel + Gemini Backend (`api/`)
- `api/status.js` (`GET /api/status`): returns `{ "ai": boolean, "provider": "gemini", "model": string, "fallbackModel": string | null }` based on `GEMINI_API_KEY`.
- `api/chat.js` (`POST /api/chat`): enforces same-origin (`Origin` vs `Host`), request size/shape validation, per-IP in-memory rate limiting (12 req/min per warm instance), and crisis interception before calling Gemini REST API (`generativelanguage.googleapis.com/v1beta/models/<model>:generateContent` via `x-goog-api-key` header).
- `api/reminder.js` (`GET /api/reminder`): generates a fresh warm Traditional Chinese reminder (`{ quote, footer, source }`) for `#page-home`'s `給自己的小提醒` card on each page load / refresh click, using an isolated per-IP rate-limit bucket (20 req/min), fast primary `gemini-3.5-flash-lite` with fallback to `gemini-4-hydrogen`, and curated fallback quotes so the homepage never errors.
- `api/_lib/assistant.js`: shared config (`DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen'`, `FALLBACK_GEMINI_MODEL = 'gemini-3.5-flash-lite'`), `SYSTEM_PROMPT`, crisis keywords/response, history normalization (`assistant` -> `model`, merging consecutive roles), reminder generator, and Gemini REST client with automatic fallback to `fallbackModel` on transient upstream errors (`404`/`408`/`429`/`5xx`, empty response, or timeout). Files under `api/_lib/` are not exposed as Vercel routes.
- `vercel.json`: sets `api/chat.js` `maxDuration: 30`, `api/reminder.js` `maxDuration: 20`, and applies `X-Robots-Tag: noindex, nofollow` alongside basic security headers.

**Privacy invariant**: Only the user's chat text and recent `chatHistory` (up to 6 entries) may be sent to `/api/chat`. Never send `tasks`, `resumeData`, `resourceStars`, or `finance` records to the backend.

## Key Conventions

- **Domain language, tone, and disclaimers**: All UI copy is in Traditional Chinese (`zh-Hant`) using supportive, non-judgmental phrasing for people reentering society. Do not frame task completion or budgets as pass/fail scores. Preserve explicit disclaimers stating that job listings, subsidy eligibility, shelter beds, and legal deadlines are governed by external/official agencies, and remind users not to enter PII (ID numbers, addresses, bank accounts, detailed criminal records).
- **Crisis & official Taiwan resource integrity**: Both frontend (`public/index.html` `topic.id === 'safety'` shortcut in `ask()`) and backend (`detectCrisis()` in `api/_lib/assistant.js`) intercept self-harm crisis messages and return verified 110 / 119 / 1925 guidance directly without calling Gemini. Keep crisis term lists in sync across both files, and preserve verified Taiwan official URLs and emergency numbers (`110`, `119`, `1925`, `1957`, `1980`).
- **Job board URL generation**: `jobs` represents career pathways, not live job postings. `renderJobs()` builds query links for 1111 (`?ks=`) and 104 (`?keyword=`) from keyword + region, while TaiwanJobs links directly to its official search page. Do not fabricate live vacancies or "friendly employer" certifications.
- **Cross-module task creation**: When adding a task from `jobs`, `resources`, or `assistant`, check `tasks` for duplicates first, then call `saveTasks()`, `renderTasks()`, and `toast(...)` so both `#page-home` and `#page-plan` stay in sync.
- **DOM & link safety**: Escape all interpolated values in `innerHTML` templates with `esc(...)`, set chat bubble bodies with `textContent`, and include `target="_blank" rel="noopener noreferrer"` on all external links.
- **CSS edits**: Add or override styles in the readable multi-line feature `<style>` blocks using existing `:root` CSS variables (`--navy`, `--ink`, `--blue`, `--bg`, `--surface`, `--shadow`, etc.) and section prefixes (`.finance-*`, `.rc-*`, `.helper-*`) rather than rewriting the minified base stylesheet on line 10.
