# BYOK AI Harness (Bring Your Own Key)

A full-stack, security-focused multi-LLM workspace where users connect their own OpenAI, Google Gemini, and Tavily API keys, authorize read-only Gmail access, upload documents for retrieval-augmented generation (RAG), and configure global Custom Instructions — or explore the interface immediately via **Explore Demo** using synthetic sample data.

## Architecture Overview

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, `react-markdown`, `remark-gfm`, Firebase Web SDK (`Auth` + `Firestore`).
- **Backend**: Node.js + Express (`server.ts`) verifying Firebase ID tokens (`firebase-admin`) on every `/api/*` endpoint.
- **Persistent BYOK Vault (`server/vault.ts`)**: Encrypts each user's OpenAI, Gemini, Tavily, and Gmail IMAP credentials with server-side **AES-256-GCM** using `BYOK_ENCRYPTION_SECRET` (or a persisted local `0o600` master key under `data/.vault-master-key`). Ciphertext envelopes (`iv`, `authTag`, `ciphertext`, `keyHint`) sync to `/users/{uid}/credentials/{provider}` in Firestore and rehydrate cleanly after server restarts; plaintext credentials never leave the server.
- **Private Object Storage (`server/storage/objectStore.ts`)**: Uploaded PDF, DOCX, and TXT files are stored per-UID under confined private storage (`data/objects/{uid}/` or `GCS_BUCKET_NAME` when configured), while extracted chunks and embeddings persist under `/users/{uid}/documents/{documentId}/chunks/{chunkId}`.
- **LLM Provider Adapters (`server/providers/`)**: Common streaming + tool-calling interface supporting **OpenAI** (`openai`) and **Google Gemini** (`@google/genai`), with configurable model lists, mid-conversation model switching, and automatic conversation history summarization.
- **Document RAG (`server/rag/`)**: Accepts `.pdf`, `.docx`, and `.txt` files (up to 20 MB), extracts text with page/section references (including Gemini multimodal OCR fallback for scanned PDFs when the user's Gemini key is connected), chunks with overlap, and supports both temporary (chat-scoped) and permanent Knowledge Base retrieval.
- **Automatic Web Search (`server/tools/tavily.ts`)**: Uses the user's encrypted Tavily API key (or optional server `TAVILY_API_KEY`) to support `Auto`, `On`, and `Off` modes with source URL citations.
- **Read-Only Gmail Integration (`server/tools/gmail.ts`)**: Kept strictly separate from Google Sign-In. Users explicitly connect Gmail via email + Google App Password over encrypted IMAP (`imap.gmail.com:993`, `readOnly: true`) or separate `gmail.readonly` OAuth consent.
- **Explore Demo Mode (`src/lib/demoData.ts`)**: Guest mode running purely in local React state with synthetic conversations, documents, and inbox previews — zero live API calls and zero access to real user records.

## Installation

```bash
npm install
npm run dev
```

The development server runs on `http://localhost:3000`.

## Environment Variables

Configure secrets in your deployment environment or `.env` (never commit `.env` or prefix private secrets with `VITE_`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `BYOK_ENCRYPTION_SECRET` | Recommended (Production) | Server-side secret used to derive the 256-bit AES-GCM key for encrypting user API keys and Gmail credentials across Cloud Run instances. |
| `GCS_BUCKET_NAME` | Optional | Google Cloud Storage bucket name for persistent private uploaded document blobs (`objects/{uid}/...`). |
| `TAVILY_API_KEY` | Optional | Optional server-side fallback Tavily API key if users have not added their own key in Settings/Connected Apps. |
| `APP_URL` | Optional | Hosted service URL. |
| `PORT` | Optional | HTTP port (defaults to `3000`). |

## Firebase Setup & Security Rules

1. Firebase configuration is loaded from `firebase-applet-config.json` (project `atlantean-jetty-f6vd8`, database `ai-studio-ff445b46-d0c2-43b2-b7a1-d52769ee2d6f`).
2. Google Sign-In is enabled via Firebase Authentication (`signInWithPopup`).
3. Database schema is documented in `firebase-blueprint.json` and enforced by `firestore.rules`.
4. All collections under `/users/{userId}` (`preferences`, `conversations`, `messages`, `documents`, `chunks`, `credentials`, `connectedApps`, `dailyBriefs`, `evaluations`, `usageLogs`) require `request.auth != null && request.auth.token.email_verified == true && request.auth.uid == userId`.
5. Personal Memory has been removed; obsolete `/users/{userId}/memories` and `/users/{userId}/providerStatus` records are restricted to cleanup-only (`list` + `delete`).
6. Validate rules locally with ESLint:

```bash
npx eslint firestore.rules
```

## Deployment (Google Cloud Run)

1. Build the frontend bundle:
   ```bash
   npm run build
   ```
2. Set `NODE_ENV=production`, `BYOK_ENCRYPTION_SECRET`, and (optionally) `GCS_BUCKET_NAME` / `TAVILY_API_KEY` in Cloud Run environment secrets.
3. Start the production server:
   ```bash
   npm run start
   ```
   Cloud Run injects `PORT` automatically; `server.ts` serves both `/api/*` and the compiled `dist/` bundle.
