# Dementia Chat — Quick Cheatsheet

## Commands

| Action | Command |
|---|---|
| Install deps | `npm install` |
| Start server | `npm start` |
| Rebuild better-sqlite3 (macOS) | `xattr -cr node_modules/better-sqlite3 && npm rebuild better-sqlite3` |
| Test API (login) | `curl -s -X POST localhost:3000/api/login -H "Content-Type: application/json" -d '{"email":"a@test.com","password":"pass123"}'` |
| Test API (send message) | `curl -s -X POST localhost:3000/api/send -H "Content-Type: application/json" -d '{"userId":"<USER_ID>","contactId":"<CONTACT_ID>","content":"hello"}'` |
| Test API (summary) | `curl -s -X POST localhost:3000/api/summary -H "Content-Type: application/json" -d '{"userId":"<USER_ID>","contactId":"<CONTACT_ID>"}'` |

## Environment Variables (`.env`)

```
CLOUDFLARE_API_TOKEN=your_workers_ai_token
CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
```

- Get the token from: **Cloudflare Dashboard → Workers AI → Use REST API → Create API Token**
- The account ID is shown on the same page
- No quotes needed around values in `.env`

## API Endpoints (all relative to `http://localhost:3000`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/signup` | none | Create user |
| `POST` | `/api/login` | none | Login |
| `POST` | `/api/addContact` | `userId` | Add reciprocal contact |
| `GET` | `/api/contacts` | `userId` query | List contacts |
| `POST` | `/api/send` | `userId` | Send a message |
| `GET` | `/api/messages` | `userId`, `contactId` query | Get message history |
| `POST` | `/api/createGroup` | `userId` | Create group |
| `GET` | `/api/groups` | `userId` query | List groups |
| `POST` | `/api/group/send` | `userId` | Send group message |
| `GET` | `/api/group/messages` | `groupId` query | Get group history |
| `POST` | `/api/summary` | `userId` | AI summary (needs Cloudflare creds) |

## Frontend Quick Notes

- Open `http://localhost:3000` in a browser
- `BACKEND_URL` defaults to `http://localhost:3000`
- To deploy to GitHub Pages: set `<script>window.BACKEND_URL = "https://your-backend-url"</script>` in `index.html` before `app.js`
- Socket.IO client loaded from CDN: `https://cdn.jsdelivr.net/npm/socket.io@4.8.1/client-dist/socket.io.min.js`
- Summarize needs **at least 1 message** in the thread

## AI Summary Flow

```
Frontend → POST /api/summary {userId, contactId}
  → Backend validates contacts + messages exist
  → Backend builds convo string from last 50 messages
  → Backend calls:
     POST https://api.cloudflare.com/client/v4/accounts/{ACCOUNT_ID}/ai/v1/chat/completions
     Body: model "@cf/mistralai/mistral-small-3.1-24b-instruct"
     + system prompt + user convo + max_tokens: 300
     + headers: Authorization Bearer {TOKEN}, Content-Type: application/json
  → Backend returns {summary} → Frontend appends to chat
```

- **Free tier:** ~55 neurons/summary → 10,000 neurons/day ≈ 180 summaries/day free
- Model: `@cf/mistralai/mistral-small-3.1-24b-instruct`

## Troubleshooting

| Issue | Fix |
|---|---|
| `better-sqlite3` crashes on startup (macOS) | `xattr -cr node_modules/better-sqlite3` then `npm rebuild better-sqlite3` |
| AI summary → `api_key_required` | Fill `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in `.env` |
| Summary → `no_messages` | Send at least one message via the chat first |
| CORS / socket errors | Server includes CORS middleware; default allows all origins |
| Socket won't connect | Verify backend is running on port 3000; no port blocking |

## Folder Overview

```
dementia-chat/
├── server.js          # Express + SQLite + Socket.IO + Cloudflare AI
├── package.json       # deps, only "start" script
├── .env              # CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID
├── db.sqlite          # local SQLite DB
├── Readme.md          # full installation guide
├── Cheatsheet.md      # this file
├── SETUPMACOS.txt     # macOS install steps
├── SETUPWINDOWS.txt   # Windows install steps
└── public/            # static frontend
    ├── index.html
    ├── app.js
    └── styles.css
```