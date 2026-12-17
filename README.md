<div align="center">

**English** | [Tiếng Việt](./README.vi.md)

# Sale-100X — Local-First AI Sales Assistant

**Local-first AI Sales Assistant for WhatsApp & Zalo on macOS — context-aware reply drafting, lead triage, and human-in-the-loop workflows.**

![Node.js >= 22.18](https://img.shields.io/badge/Node.js-%E2%89%A522.18-339933?style=flat-square&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-Native_Strip-3178C6?style=flat-square&logo=typescript&logoColor=white)
![macOS](https://img.shields.io/badge/macOS-13%2B_Swift_Shell-000000?style=flat-square&logo=apple&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white)
![Local-First](https://img.shields.io/badge/Privacy-Local--First-10B981?style=flat-square)

</div>

![Sale-100X Local-First AI Sales Assistant Architecture](./assets/architecture-banner.png)

---

## Why This Exists

Most messaging AI tools force an uncomfortable trade-off: hand your private customer chats to a third-party cloud SaaS, or wire up brittle auto-reply bots that spam prospects and damage relationships.

**Sale-100X** takes the opposite approach — a **private, local-first workbench running on your own Mac** (`127.0.0.1` loopback) that keeps the sales rep firmly in control:

| Principle | How It Works in Practice |
|---|---|
| **Human-in-the-Loop First** | Ships with `AI_AUTO_REPLY=off` (draft-only). AI extracts notes, triages leads, and prepares editable drafts on demand. Even if selective auto-reply is enabled for specific 1-on-1 chats, hard guardrails enforce a **30-minute human-activity pause**, **zero group auto-replies**, a **"Needs Human" escalation flag** for complaints/pricing edge cases, and a **shared send rate limiter**. |
| **Context-Driven (`ai-context.md`)** | Replies and lead summaries are grounded in a plain Markdown knowledge base (`ai-context.md` — hot-reloaded without restarting), structured team/scoring configs (`config/*.json`), and unified contact memory. **Manual human edits always take precedence over AI.** |
| **Local-First Privacy** | Runs 100% locally on macOS with PostgreSQL 16. Messaging sessions and OAuth refresh tokens are encrypted at rest with your own `SESSION_KEY` (`AES-256`). Call recordings are transcribed locally via `whisper-cli`. No SaaS middleman, no telemetry, never bound to `0.0.0.0`. |

> **Anti-Spam & Responsible Use:** This project is designed strictly to assist with inbound conversations, relationship tracking, and internal project follow-ups — **never** for cold bulk blasting. Both WhatsApp (`baileys`) and Zalo (`zca-js`) personal-account connectors are unofficial libraries; always follow platform policies and local data protection laws.

---

## Core Capabilities

### 1. Unified 1-to-1 Inbox (WhatsApp + Zalo)
- **QR-code login** for personal WhatsApp (Baileys) and Zalo (`zca-js`), with encrypted persistent sessions in local PostgreSQL.
- **3-pane workspace**: unread conversation list with `AI` / `Needs Human` indicators, live message thread (clearly labeling messages sent from *Web*, *Phone*, or *AI*), and a right-hand **Contact Intelligence Panel**.
- **AI Notes + Manual Notes**: after a prospect pauses messaging (`AI_DEBOUNCE_MS`, default 20s), AI updates structured fields (name, need, next action, sentiment). Manual notes are read by the AI as context and are never overwritten.

### 2. Human-in-the-Loop AI Workflows
Supports two interchangeable LLM backends:
- **Claude Code CLI (`AI_BACKEND=claude-code`)**: invokes local `claude -p` in isolated text/JSON mode (tools, MCP, and local settings disabled) using your existing Claude subscription.
- **Anthropic API (`ANTHROPIC_API_KEY`)**: direct token-metered API calls.

Three graduated operating modes:

| Mode | Configuration | Behavior |
|---|---|---|
| **Lead Notes & Triage** | `AI_NOTES=true` (default) | Extracts structured lead profile, intent, and follow-up items after inbound turns. |
| **On-Demand Drafts** | Always available | Click **Suggest** to draft a context-aware reply into the composer; edit and send manually. |
| **Selective Auto-Reply** | `AI_AUTO_REPLY=off` *(default)* \| `selected` \| `all` | Optional per-thread toggle for 1-to-1 inbound chats only. **Never replies to group chats.** |

**Built-in safety latches:**
- Automatic **30-minute pause** (`AI_HUMAN_PAUSE_MS`) whenever you reply from your phone or desktop.
- Automatic **Needs Human escalation** whenever a question falls outside `ai-context.md`, involves negotiation, or shows frustration.
- **Stale-draft cancellation**: if the customer sends another message or you reply while AI is generating, the draft is discarded.
- **Model tiering & daily budget cap**: use Haiku for background group reading and Opus/Sonnet for reply drafting, capped by `AI_DAILY_BUDGET_VND` with a live token/cost ledger.

### 3. Group Project Memory & Daily Briefings
- **Opt-in per group**: toggle any client or internal work group into a tracked project (personal/family groups are never read by AI).
- **Incremental batching**: accumulates new messages (`PROJECT_BATCH_MS`, default 10 min) and updates the task ledger, owners, deadlines, blockers, project directory, and chronological log.
- **Human overrides win**: manually edited tasks are locked so AI can mark completion from chat without overwriting your assigned owner or due date.
- **Scheduled briefings**: rule-based overdue alerts + 09:00 / 17:00 web reports (`REPORT_HOURS`) and optional morning digests (`DIGEST_HOUR`, zero AI cost).
- **One-way Obsidian export**: optional `PROJECT_MD_DIR` and `MEMORY_MD_DIR` export Markdown files linked via `[[wikilinks]]`.

### 4. Gmail, Google Calendar & Local Call Transcription
- **Gmail & Calendar (`src/google.ts`)**: direct Desktop OAuth2 over `127.0.0.1` loopback (`gmail.modify` + `calendar.events`). Encrypted refresh tokens; every outbound email requires explicit confirmation.
- **Local Call Recording (`macos/CallRecorder.swift` + `src/calls.ts`)**: native macOS `ScreenCaptureKit` + microphone capture transcribed offline with local `whisper-cli` into structured call summaries and action items.

### 5. B2B Lead Signal Triage & Native macOS App
- **Lead signal scanner (`src/hunt/`)**: rule-based scoring across job boards (LinkedIn Jobs, VietnamWorks, TopCV, CareerViet) and optional read-only group monitoring configured via `config/muc-tieu.json` and `config/tu-khoa.json`.
- **Native macOS wrapper (`macos/`)**: lightweight Swift desktop window + menu bar status indicator, paired with a `launchd` background service (`scripts/install-service.sh`) that isolates runtime data in `~/zalo-ca-nhan`.

---

## Quick Start (macOS)

**Prerequisites:** macOS 13+, Node.js `>= 22.18` (runs TypeScript natively with zero build step), PostgreSQL 16.

```bash
# 1. Start local PostgreSQL and create the database
brew install postgresql@16
brew services start postgresql@16
createdb zalo_ca_nhan

# 2. Install dependencies
npm install

# 3. Create your local environment & AI context (never committed)
cp .env.example .env
cp ai-context.example.md ai-context.md

# 4. Generate required local secrets and paste into .env
openssl rand -hex 32   # -> GATEWAY_TOKEN
openssl rand -hex 32   # -> SESSION_KEY

# 5. Customize starter configs for your own team & target criteria
#    config/doi-ngu.json · config/muc-tieu.json · config/tu-khoa.json · config/nhom-facebook.txt

# 6. Run locally
npm start              # or `npm run dev` for watch mode
```

Open `http://127.0.0.1:8788?token=<GATEWAY_TOKEN>` in your browser, scan the QR code to link WhatsApp or Zalo, and start drafting.

### Optional: Run as a macOS Background Service & Native App

```bash
# Install launchd service (syncs code to ~/zalo-ca-nhan while preserving .env, data/, ai-context.md)
./scripts/install-service.sh

# Build native macOS app shell (requires Xcode Command Line Tools)
./macos/build-app.sh
```

---

## Security & Architecture Constraints

- **Loopback-only by default (`HOST=127.0.0.1`)**: every API route except `/healthz` requires `GATEWAY_TOKEN` (`Authorization: Bearer` or `?token=`). Never expose `0.0.0.0` to the public internet; use Tailscale if remote access is needed.
- **Credential isolation**: `.env`, `ai-context.md`, `data/`, and `*.token` files are git-ignored. Session artifacts are written with `0600` permissions and encrypted using `SESSION_KEY`.
- **Single-listener constraint**: Zalo allows only one active web listener per account. Opening Zalo Web elsewhere marks the local listener as `kicked` and halts cleanly instead of fighting for the session.
- **Optional CRM MCP connectors (`TRYOH_SYNC`, `ACTIVOS_SYNC`)**: disabled by default (`false`). When configured, external CRM writes go through a propose-only review queue.

---

## Project Structure

```text
├── assets/                  # Architecture diagram banner
├── config/                  # Hot-reloaded starter configs (team, targets, keywords)
├── macos/                   # Native Swift app shell, CallRecorder (ScreenCaptureKit), icon builder
├── scripts/                 # launchd installer, app launcher, shared-memory CLI (nho.sh)
├── src/
│   ├── index.ts             # Entry point & background schedulers
│   ├── server.ts            # Local HTTP API & authentication middleware
│   ├── page.ts              # Self-contained local Web UI
│   ├── account.ts           # Zalo personal session manager (zca-js)
│   ├── whatsapp.ts          # WhatsApp personal session manager (Baileys)
│   ├── ai.ts                # Claude Code CLI & Anthropic SDK abstraction + guardrails
│   ├── projects.ts          # Opt-in group project memory & task extraction
│   ├── memory.ts            # Unified local CRM memory (people, orgs, touchpoints)
│   ├── calls.ts             # Local audio transcription (whisper-cli) & call summaries
│   ├── google.ts            # Desktop OAuth2 Gmail & Google Calendar integration
│   ├── daily-report.ts      # Scheduled briefings & rule-based alerts
│   ├── usage.ts             # AI token/cost ledger & daily budget enforcement
│   └── hunt/                # B2B lead signal collectors & rule-based scoring engine
├── .env.example             # Annotated environment template
├── ai-context.example.md    # Starter knowledge base template for AI drafting
└── README.vi.md             # Full Vietnamese technical documentation
```

---

## Key API Endpoints

All routes except `GET /healthz` require `Authorization: Bearer <GATEWAY_TOKEN>`.

| Endpoint | Purpose |
|---|---|
| `GET /healthz` | Liveness check (unauthenticated) |
| `GET /api/state` | Gateway status, active listeners, send quota, AI mode |
| `GET /api/threads` · `GET /api/threads/:id` | List threads and read thread history + AI/manual notes |
| `POST /api/threads/:id/suggest` | Generate an editable AI draft without sending |
| `POST /api/threads/:id/send` | Send a human-confirmed message (`429` if rate-limited) |
| `PUT /api/threads/:id/notes` | Update rep-authored manual notes (AI never overwrites) |
| `POST /api/threads/:id/settings` | Toggle per-thread `autoReply` or clear `needsHuman` flag |
| `GET /api/projects` · `GET /api/project-items` | Tracked group projects and cross-project task list |
| `GET /api/report` · `POST /api/report/run` | View or generate scheduled project briefings |
| `GET /api/ai-usage` | Token usage and cost breakdown by task, model, and project |
| `GET /api/hunt/state` · `POST /api/hunt/scan` | Lead signal dashboard and manual scan trigger |

For full Vietnamese setup instructions and extended endpoint details, see [README.vi.md](./README.vi.md).
