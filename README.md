# Dementia Chat

A web app built to help patients with dementia keep track of conversations in an easy unburdening way. Originally built by a 3 person team for a hackathon.

## System Requirements

- [Node.js](https://nodejs.org/) LTS version 18 or higher
- [npm](https://www.npmjs.com/) (Includes Node.js)
- [SQLite](https://www.sqlite.org/) (included in the `better-sqlite3` module)

The AI summary needs a [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) account. Check the AI Config section for more info
## Installation

### 1. Install Dependencies

```bash
cd dementia-chat
npm install
```

This will install all dependencies including `better-sqlite3`. On macOS, if you encounter a library load error, run:

```bash
xattr -cr node_modules/better-sqlite3
npm rebuild better-sqlite3
```

### 2. Configure Environment

Copy the example environment file and fill in your Cloudflare credentials:

**`.env` format:**

```
CLOUDFLARE_API_TOKEN= API TOKEN HERE
CLOUDFLARE_ACCOUNT_ID= CLOUDFLARE ACCOUNT ID HERE
```

**How to get your Cloudflare credentials:**

1. Go to the [Cloudflare Dashboard](https://dash.cloudflare.com/)
2. Go to **Workers AI** → **Use REST API**
3. Click **Create a Workers AI API Token** (requires `Workers AI - Read` and `Workers AI - Edit` permissions)
4. Copy the **API Token** and your **Account ID** (shown on the same page)
5. Paste them into `.env`
Obtaining this is free

### 3. Start the Server

```bash
npm start
```

The backend API and WebSocket will run on:

```
http://localhost:3000
```

### 4. Access the Chat App

Open your browser and visit:

```
http://localhost:3000
```

The app will load and connect to your local backend. All communication occurs over WebSocket.

## How to Use

1. **Sign up or login** – Register with your email (No verification used).
2. **Add contacts** – Add other users by name and email; the app sets up reciprocal contacts automatically.
3. **Start a conversation** – Click a contact to open the chat window, type messages, and hit Send.
4. **Generate a summary** – With at least one message in the thread, click the **Summarize** button. The app will call Cloudflare Workers AI to generate a summary (Intended use: Dementia Patients).
5. **Create groups** – Use the Groups screen to create group chats.

## Project Structure

- `server.js` – Node/Express backend with SQLite database, Socket.IO websockets, and Cloudflare AI API integration
- `public/` – Static frontend (HTML/CSS/JS) that connects to the backend
- `db.sqlite` – Local SQLite database for users, contacts, and messages
- `.env` – Environment variables (Cloudflare API token and account ID)

## Development

```bash
# Start the server (also runs in development mode)
npm start

# To rebuild better-sqlite3 if native module fails
npm rebuild better-sqlite3
```

## AI Configuration

The AI summary uses [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) 

- **Daily free allocation:** 10,000 neurons (enough for roughly 180 summaries per day at around 55 neurons per summary)
- **LocalHost** – the backend runs locally and the frontend connects via `http://localhost:3000`

To disable summarisation, or to use a different AI provider, edit the AI call in `server.js` (lines 436–452) to point at a different OpenAI-compatible endpoint.

## Troubleshooting

| Issue | Solution |
|---|---|
| `better-sqlite3` crashes on startup (macOS) | Run `xattr -cr node_modules/better-sqlite3` then `npm rebuild better-sqlite3` |
| AI summary returns `api_key_required` | Fill in `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in `.env` |
| Summary says `no_messages` | Send at least one message via the chat input first |
| CORS errors when accessing from another origin | The server includes a CORS middleware; ensure `origin` matches or use `*` |
| Socket connection fails | Verify the backend is running on `localhost:3000` and no port is blocked |

## License
This project is licensed under the GENERAL PUBLIC LICENSE Version 3 (GPL v3). See LICENSE for more details.
Commercial license are available. Email pietro.a.f.boccalatte@gmail.com for more information.
