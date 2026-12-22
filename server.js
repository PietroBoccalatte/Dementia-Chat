require("dotenv").config();


// --- Requirements --- 
const express = require("express");
const bodyParser = require("body-parser");
const bcrypt = require("bcryptjs");
const { v4: uuidv4 } = require("uuid");
const Database = require("better-sqlite3");
const path = require("path");
const http = require("http");
const socketIo = require("socket.io");
const axios = require("axios");
const os = require("os");

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

const PORT = process.env.PORT || 3000;

app.use(bodyParser.json());
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const allowed = (process.env.CORS_ORIGIN || "*").split(",").map(s => s.trim()).filter(Boolean);
  if (origin && (allowed.includes("*") || allowed.includes(origin))) {
    res.header("Access-Control-Allow-Origin", origin);
    res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.static(path.join(__dirname, "public")));

// --- DB Setup ---
const db = new Database("./db.sqlite");

// Migration helper
function migrateTable(name, expectedColumns, createSQL, backfillFn) {
  let pragma = [];
  try {
    pragma = db.prepare(`PRAGMA table_info(${name})`).all();
  } catch {}
  const existingCols = pragma.map(c => c.name);

  if (pragma.length === 0) {
    db.exec(createSQL);
    return;
  }

  const needsMigration =
    expectedColumns.some(c => !existingCols.includes(c)) ||
    existingCols.length !== expectedColumns.length;

  if (!needsMigration) return;

  console.log(`Migrating table ${name}...`);
  db.exec(`
    ALTER TABLE ${name} RENAME TO ${name}_old;
    ${createSQL}
  `);

  const colsToCopy = existingCols.filter(c => expectedColumns.includes(c));
  if (colsToCopy.length > 0) {
    const colList = colsToCopy.join(", ");
    db.exec(`
      INSERT INTO ${name} (${colList})
      SELECT ${colList} FROM ${name}_old;
    `);
  }

  db.exec(`DROP TABLE ${name}_old;`);

  if (backfillFn) backfillFn();
}

// --- Ensure schemas ---
migrateTable(
  "users",
  ["id", "email", "password_hash"],
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT
  )`
);

migrateTable(
  "contacts",
  ["id", "user_id", "contact_user_id", "name", "email", "role"],
  `CREATE TABLE IF NOT EXISTS contacts (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    contact_user_id TEXT,
    name TEXT,
    email TEXT,
    role TEXT
  )`
);

migrateTable(
  "messages",
  ["id", "thread_id", "sender_id", "sender_name", "content"],
  `CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    thread_id TEXT,
    sender_id TEXT,
    sender_name TEXT,
    content TEXT
  )`
);

migrateTable(
  "groups",
  ["id", "name", "owner_id"],
  `CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT,
    owner_id TEXT
  )`
);

migrateTable(
  "group_members",
  ["id", "group_id", "user_id"],
  `CREATE TABLE IF NOT EXISTS group_members (
    id TEXT PRIMARY KEY,
    group_id TEXT,
    user_id TEXT
  )`,
  () => {
    const rows = db.prepare(`SELECT rowid, group_id, user_id FROM group_members`).all();
    rows.forEach(r => {
      db.prepare(`UPDATE group_members SET id = ? WHERE rowid = ?`).run(uuidv4(), r.rowid);
    });
  }
);

migrateTable(
  "group_messages",
  ["id", "group_id", "sender_id", "sender_name", "content"],
  `CREATE TABLE IF NOT EXISTS group_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id TEXT,
    sender_id TEXT,
    sender_name TEXT,
    content TEXT
  )`
);

// --- AUTH ---
app.post("/api/signup", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password || !email.includes("@")) {
    return res.status(400).json({ error: "invalid_email_or_password" });
  }
  try {
    const id = uuidv4();
    const hash = bcrypt.hashSync(password, 10);
    db.prepare(`INSERT INTO users (id, email, password_hash) VALUES (?, ?, ?)`)
      .run(id, email.toLowerCase(), hash);
    res.json({ id, email: email.toLowerCase() });
  } catch (e) {
    if (e.message.includes("UNIQUE")) {
      return res.status(400).json({ error: "email_taken" });
    }
    res.status(500).json({ error: "server" });
  }
});

app.post("/api/login", (req, res) => {
  const { email, password } = req.body;
  try {
    const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email.toLowerCase());
    if (!user) return res.status(400).json({ error: "invalid" });
    const ok = bcrypt.compareSync(password, user.password_hash);
    if (!ok) return res.status(400).json({ error: "invalid" });
    res.json({ id: user.id, email: user.email });
  } catch {
    res.status(500).json({ error: "server" });
  }
});

// --- CONTACTS ---
app.post("/api/addContact", (req, res) => {
  const { userId, name, email, role } = req.body;
  if (!userId || !name || !email) return res.status(400).json({ error: "missing" });

  const contactUser = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email.toLowerCase());
  if (!contactUser) return res.status(400).json({ error: "user_not_found" });

  const id = uuidv4();
  db.prepare(`INSERT INTO contacts (id, user_id, contact_user_id, name, email, role)
              VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, userId, contactUser.id, name, email.toLowerCase(), role || "");

  const reciprocal = db.prepare(
    `SELECT * FROM contacts WHERE user_id = ? AND contact_user_id = ?`
  ).get(contactUser.id, userId);

  if (!reciprocal) {
    const me = db.prepare(`SELECT id, email FROM users WHERE id = ?`).get(userId) || {};
    db.prepare(`INSERT INTO contacts (id, user_id, contact_user_id, name, email, role)
                VALUES (?, ?, ?, ?, ?, ?)`)
      .run(uuidv4(), contactUser.id, userId, me.email || contactUser.email, me.email || contactUser.email, "");
  }

  [userId, contactUser.id].forEach((uid) => {
    if (userSockets.has(uid)) {
      for (const sid of userSockets.get(uid)) {
        io.to(sid).emit("contact_added");
      }
    }
  });

  res.json({ ok: true });
});

app.post("/api/editContact", (req, res) => {
  const { userId, contactId, name, email, role } = req.body;
  if (!userId || !contactId || !name || !email) return res.status(400).json({ error: "missing" });
  db.prepare(`UPDATE contacts SET name = ?, email = ?, role = ? WHERE id = ? AND user_id = ?`)
    .run(name, email.toLowerCase(), role || "", contactId, userId);
  res.json({ ok: true });
});

app.post("/api/deleteContact", (req, res) => {
  const { userId, contactId } = req.body;
  const contact = db.prepare(`SELECT * FROM contacts WHERE id = ? AND user_id = ?`)
    .get(contactId, userId);
  if (!contact) return res.status(400).json({ error: "not_found" });

  db.prepare(`DELETE FROM contacts WHERE id = ?`).run(contactId);
  db.prepare(`DELETE FROM contacts WHERE user_id = ? AND contact_user_id = ?`)
    .run(contact.contact_user_id, userId);

  [userId, contact.contact_user_id].forEach((uid) => {
    if (userSockets.has(uid)) {
      for (const sid of userSockets.get(uid)) {
        io.to(sid).emit("contact_deleted");
      }
    }
  });

  res.json({ ok: true });
});

app.get("/api/contacts", (req, res) => {
  const { userId } = req.query;
  const contacts = db.prepare(`SELECT * FROM contacts WHERE user_id = ?`).all(userId);
  res.json({ contacts });
});

// --- MESSAGES ---
app.post("/api/send", (req, res) => {
  const { userId, contactId, content } = req.body;
  if (!userId || !contactId || !content) return res.status(400).json({ error: "missing" });

  const threadId = [userId, contactId].sort().join("_");
  const sender = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) || {};

  db.prepare(`INSERT INTO messages (thread_id, sender_id, sender_name, content) VALUES (?, ?, ?, ?)`)
    .run(threadId, userId, sender.email || userId, content);

  const messages = db.prepare(`SELECT * FROM messages WHERE thread_id = ?`).all(threadId);

  if (userSockets.has(contactId)) {
    for (const sid of userSockets.get(contactId)) {
      io.to(sid).emit("new_message", { contactId: userId, messages });
    }
  }
  res.json({ messages });
});

app.get("/api/messages", (req, res) => {
  const { userId, contactId } = req.query;
  const threadId = [userId, contactId].sort().join("_");
  const messages = db.prepare(`SELECT * FROM messages WHERE thread_id = ?`).all(threadId);
  res.json({ messages });
});

// --- GROUPS ---
app.post("/api/createGroup", (req, res) => {
  const { userId, name, emails } = req.body;
  if (!userId || !name) return res.status(400).json({ error: "missing" });

  const groupId = uuidv4();
  db.prepare(`INSERT INTO groups (id, name, owner_id) VALUES (?, ?, ?)`)
    .run(groupId, name, userId);

  db.prepare(`INSERT INTO group_members (id, group_id, user_id) VALUES (?, ?, ?)`)
    .run(uuidv4(), groupId, userId);

  if (emails) {
    emails.split(",").map(e => e.trim().toLowerCase()).forEach(email => {
      const u = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
      if (u) {
        db.prepare(`INSERT INTO group_members (id, group_id, user_id) VALUES (?, ?, ?)`)
          .run(uuidv4(), groupId, u.id);
      }
    });
  }

  res.json({ id: groupId, name });
});

app.get("/api/groups", (req, res) => {
  const { userId } = req.query;
  const groups = db.prepare(`
    SELECT g.id, g.name, g.owner_id
    FROM groups g
    JOIN group_members gm ON gm.group_id = g.id
    WHERE gm.user_id = ?`).all(userId);
  res.json({ groups });
});

app.post("/api/group/send", (req, res) => {
  const { userId, groupId, content } = req.body;
  if (!userId || !groupId || !content) return res.status(400).json({ error: "missing" });

  const sender = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId);
  db.prepare(`INSERT INTO group_messages (group_id, sender_id, sender_name, content) VALUES (?, ?, ?, ?)`)
    .run(groupId, userId, sender.email, content);

  const messages = db.prepare(`SELECT * FROM group_messages WHERE group_id = ?`).all(groupId);

  const members = db.prepare(`SELECT user_id FROM group_members WHERE group_id = ?`).all(groupId);
  members.forEach(m => {
    if (userSockets.has(m.user_id)) {
      for (const sid of userSockets.get(m.user_id)) {
        io.to(sid).emit("new_group_message", { groupId, messages });
      }
    }
  });

  res.json({ messages });
});

app.get("/api/group/messages", (req, res) => {
  const { groupId } = req.query;
  const messages = db.prepare(`SELECT * FROM group_messages WHERE group_id = ?`).all(groupId);
  res.json({ messages });
});

app.post("/api/editGroup", (req, res) => {
  const { userId, groupId, name } = req.body;
  const group = db.prepare(`SELECT * FROM groups WHERE id = ?`).get(groupId);
  if (!group) return res.status(400).json({ error: "not_found" });
  if (group.owner_id !== userId) return res.status(403).json({ error: "not_owner" });

  db.prepare(`UPDATE groups SET name = ? WHERE id = ?`).run(name, groupId);

  const members = db.prepare(`SELECT user_id FROM group_members WHERE group_id = ?`).all(groupId);
  members.forEach(m => {
    if (userSockets.has(m.user_id)) {
      for (const sid of userSockets.get(m.user_id)) {
        io.to(sid).emit("group_updated", { groupId, name });
      }
    }
  });

  res.json({ ok: true });
});

app.post("/api/deleteGroup", (req, res) => {
  const { userId, groupId } = req.body;
  const group = db.prepare(`SELECT * FROM groups WHERE id = ?`).get(groupId);
  if (!group) return res.status(400).json({ error: "not_found" });
  if (group.owner_id !== userId) return res.status(403).json({ error: "not_owner" });

  db.prepare(`DELETE FROM groups WHERE id = ?`).run(groupId);
  db.prepare(`DELETE FROM group_members WHERE group_id = ?`).run(groupId);
  db.prepare(`DELETE FROM group_messages WHERE group_id = ?`).run(groupId);

  const members = db.prepare(`SELECT user_id FROM group_members WHERE group_id = ?`).all(groupId);
  members.forEach(m => {
    if (userSockets.has(m.user_id)) {
      for (const sid of userSockets.get(m.user_id)) {
        io.to(sid).emit("group_deleted", { groupId });
      }
    }
  });

  res.json({ ok: true });
});

// --- AI SUMMARY ---
app.post("/api/summary", async (req, res) => {
  const { userId, contactId, groupId } = req.body;

  // Validate request
  if (!userId || (!contactId && !groupId)) {
    return res.status(400).json({ error: "missing_params" });
  }

  try {
    let convo = "";
    if (groupId) {
      const messages = db.prepare(
        `SELECT sender_name, content FROM group_messages WHERE group_id = ? LIMIT 50`
      ).all(groupId);
      convo = messages.map(m => `${m.sender_name}: ${m.content}`).join("\n");

      if (!convo) {
        return res.status(400).json({ error: "no_messages" });
      }
    } else {
      // Find the correct contact entry (where current user is on one side)
      const contactEntry = db.prepare(`SELECT * FROM contacts WHERE (user_id = ? AND contact_user_id = ?) OR (user_id = ? AND contact_user_id = ?)`).get(userId, contactId, contactId, userId);

      if (!contactEntry) {
        return res.status(400).json({ error: "invalid_contact" });
      }

      const threadId = [userId, contactId].sort().join("_");
      const messages = db.prepare(
        `SELECT sender_name, content FROM messages WHERE thread_id = ? LIMIT 50`
      ).all(threadId);

      if (!messages.length) {
        return res.status(400).json({ error: "no_messages" });
      }

      convo = messages.map(m => `${m.sender_name}: ${m.content}`).join("\n");
    }

    // Check for API key
    const apiKey = process.env.CLOUDFLARE_API_TOKEN;
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    if (!apiKey || !accountId) {
      console.error("AI summary: Missing CLOUDFLARE_API_TOKEN or CLOUDFLARE_ACCOUNT_ID");
      return res.status(500).json({ error: "api_key_required" });
    }

    const aiRes = await axios.post(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`,
      {
        model: "@cf/mistralai/mistral-small-3.1-24b-instruct",
        messages: [
          { role: "system", content: "Summarize the conversation clearly and simply for someone with memory issues. Keep it brief and highlight key points." },
          { role: "user", content: convo },
        ],
        max_tokens: 300,
      },
      {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
      }
    );

    const summary = aiRes.data.choices[0].message.content || "No summary available.";
    res.json({ summary });
  } catch (e) {
    console.error("AI summary error:", e.response?.data || e.message);

    // Handle different error types
    if (e.code === 'ECONNREFUSED' || e.code === 'ENOTFOUND') {
      return res.status(502).json({ error: "server_unreachable" });
    }
    if (e.response?.status === 401) {
      return res.status(500).json({ error: "api_key_required" });
    }
    if (e.response?.status === 403) {
      return res.status(500).json({ error: "api_key_required" });
    }
    if (e.response?.status === 404 && e.response?.data?.errors?.[0]?.code === 7003) {
      return res.status(500).json({ error: "api_key_required" });
    }
    if (e.response?.status === 429) {
      return res.status(500).json({ error: "rate_limited" });
    }
    if (e.response?.status === 400 || e.message.includes('missing')) {
      return res.status(400).json({ error: "bad_request" });
    }

    res.status(500).json({ error: "ai_failed" });
  }
});

// --- SOCKETS ---
const userSockets = new Map();

io.on("connection", (socket) => {
  socket.on("register", (userId) => {
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(socket.id);
  });

  socket.on("disconnect", () => {
    for (const set of userSockets.values()) {
      set.delete(socket.id);
    }
  });
});

// --- SERVER START ---
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === "IPv4" && !net.internal) {
        console.log(` http://${net.address}:${PORT}`);
      }
    }
  }
});
