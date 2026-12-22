// --- Global State ---
let currentUser = null;
let currentContact = null;
let currentGroup = null;
let unreadCounts = {};
let groupUnreadCounts = {};

// --- Utilities ---
function el(id) {
  return document.getElementById(id);
}

const BACKEND_URL = (window.BACKEND_URL || window.location.origin).replace(/\/+$/, "");

async function api(path, data, method = "POST") {
  if (method === "GET") {
    const qs = new URLSearchParams(data).toString();
    const res = await fetch(BACKEND_URL + path + "?" + qs);
    return res.json();
  } else {
    const res = await fetch(BACKEND_URL + path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    return res.json();
  }
}

function show(screenId) {
  ["home-screen", "auth-screen", "contacts-screen", "chat-screen", "groups-screen", "group-chat-screen"].forEach(
    (id) => (el(id).style.display = "none")
  );
  el(screenId).style.display = "block";
}

// --- Socket.IO ---
const socket = io(BACKEND_URL);

function registerSocket() {
  if (currentUser) socket.emit("register", currentUser.id);
}

// --- Incoming events ---
socket.on("new_message", (data) => {
  if (currentContact && data.contactId === currentContact.contact_user_id) {
    renderMessages(data.messages);
  } else {
    unreadCounts[data.contactId] = (unreadCounts[data.contactId] || 0) + 1;
    loadContacts();
  }
});

socket.on("new_group_message", (data) => {
  if (currentGroup && data.groupId === currentGroup.id) {
    renderGroupMessages(data.messages);
  } else {
    groupUnreadCounts[data.groupId] = (groupUnreadCounts[data.groupId] || 0) + 1;
    loadGroups();
  }
});

socket.on("contact_added", () => currentUser && loadContacts());
socket.on("contact_deleted", () => currentUser && loadContacts());
socket.on("group_updated", () => currentUser && loadGroups());
socket.on("group_deleted", () => {
  if (currentUser) {
    currentGroup = null;
    loadGroups();
    show("groups-screen");
  }
});

// --- Auth Navigation ---
el("btn-go-login").onclick = () => show("auth-screen");
el("btn-back-home").onclick = () => show("home-screen");

// --- Signup ---
el("btn-signup").onclick = async () => {
  const email = el("auth-email").value;
  const pass = el("auth-pass").value;
  const r = await api("/api/signup", { email, password: pass });
  if (r.error) return alert("Error: " + r.error);
  currentUser = r;
  registerSocket();
  loadContacts();
  loadGroups();
  show("contacts-screen");
};

// --- Login ---
el("btn-login").onclick = async () => {
  const email = el("auth-email").value;
  const pass = el("auth-pass").value;
  const r = await api("/api/login", { email, password: pass });
  if (r.error) return alert("Error: " + r.error);
  currentUser = r;
  registerSocket();
  loadContacts();
  loadGroups();
  show("contacts-screen");
};

// --- Logout ---
el("btn-logout").onclick = () => {
  currentUser = null;
  show("home-screen");
};

// --- Add Contact ---
el("btn-add-contact").onclick = async () => {
  const name = el("new-name").value.trim();
  const email = el("new-email").value.trim();
  const role = el("new-role").value.trim();
  if (!name || !email) return alert("Fill in all fields.");
  const r = await api("/api/addContact", {
    userId: currentUser.id,
    name,
    email,
    role,
  });
  if (r.error) return alert("Error: " + r.error);
  el("new-name").value = "";
  el("new-email").value = "";
  el("new-role").value = "";
  loadContacts();
};

// --- Load Contacts ---
async function loadContacts() {
  const r = await api("/api/contacts", { userId: currentUser.id }, "GET");
  const list = el("contact-list");
  list.innerHTML = "";

  r.contacts.forEach((c) => {
    const wrapper = document.createElement("div");
    wrapper.className = "contact-item";

    const btn = document.createElement("button");
    btn.className = "contact";
    btn.innerHTML = `${c.name} (${c.email}) [${c.role || "No role"}]`;

    if (unreadCounts[c.contact_user_id] > 0) {
      const badge = document.createElement("span");
      badge.className = "unread-badge";
      badge.textContent = unreadCounts[c.contact_user_id];
      btn.appendChild(badge);
    }

    btn.onclick = async () => {
      currentContact = c;
      currentGroup = null;
      el("chat-contact-name").textContent = "Chat with " + c.name;
      unreadCounts[c.contact_user_id] = 0;
      show("chat-screen");
      fetchMessages();
    };

    // edit
    const editBtn = document.createElement("button");
    editBtn.textContent = "✏️";
    editBtn.className = "edit-btn";
    editBtn.onclick = async () => {
      const newName = prompt("Edit name:", c.name);
      const newEmail = prompt("Edit email:", c.email);
      const newRole = prompt("Edit role:", c.role || "");
      if (!newName || !newEmail) return alert("All fields required");
      const r = await api("/api/editContact", {
        userId: currentUser.id,
        contactId: c.id,
        name: newName,
        email: newEmail,
        role: newRole,
      });
      if (r.error) alert("Error: " + r.error);
      else loadContacts();
    };

    // delete
    const delBtn = document.createElement("button");
    delBtn.textContent = "🗑️";
    delBtn.className = "delete-btn";
    delBtn.onclick = async () => {
      if (confirm(`Delete ${c.name}?`)) {
        const r = await api("/api/deleteContact", {
          userId: currentUser.id,
          contactId: c.id,
        });
        if (r.error) alert("Error: " + r.error);
        else loadContacts();
      }
    };

    wrapper.appendChild(btn);
    wrapper.appendChild(editBtn);
    wrapper.appendChild(delBtn);
    list.appendChild(wrapper);
  });
}

// --- Groups ---
el("btn-go-groups").onclick = () => {
  show("groups-screen");
  loadGroups();
};

el("btn-back-contacts").onclick = () => {
  currentContact = null;
  show("contacts-screen");
  loadContacts();
};

el("btn-back-groups").onclick = () => {
  currentGroup = null;
  show("contacts-screen");
  loadContacts();
};

// Create group
el("btn-create-group").onclick = async () => {
  const name = el("group-name").value.trim();
  const emails = el("group-emails").value.trim();
  if (!name) return alert("Group name required.");
  const r = await api("/api/createGroup", {
    userId: currentUser.id,
    name,
    emails, // now string, backend expects this
  });
  if (r.error) return alert("Error: " + r.error);
  el("group-name").value = "";
  el("group-emails").value = "";
  loadGroups();
};

// Load groups
async function loadGroups() {
  const r = await api("/api/groups", { userId: currentUser.id }, "GET");
  const list = el("group-list");
  list.innerHTML = "";

  r.groups.forEach((g) => {
    const wrapper = document.createElement("div");
    wrapper.className = "contact-item";

    const btn = document.createElement("button");
    btn.className = "contact";
    btn.innerHTML = `${g.name}`;

    if (groupUnreadCounts[g.id] > 0) {
      const badge = document.createElement("span");
      badge.className = "unread-badge";
      badge.textContent = groupUnreadCounts[g.id];
      btn.appendChild(badge);
    }

    btn.onclick = async () => {
      currentGroup = g;
      currentContact = null;
      el("chat-contact-name").textContent = "Group: " + g.name;
      groupUnreadCounts[g.id] = 0;
      show("group-chat-screen");
      fetchGroupMessages();
    };

    // edit
    const editBtn = document.createElement("button");
    editBtn.textContent = "✏️";
    editBtn.className = "edit-btn";
    editBtn.onclick = async () => {
      const newName = prompt("Edit group name:", g.name);
      if (!newName) return;
      const r = await api("/api/editGroup", {
        userId: currentUser.id,
        groupId: g.id,
        name: newName,
      });
      if (r.error) alert("Error: " + r.error);
      else loadGroups();
    };

    // delete
    const delBtn = document.createElement("button");
    delBtn.textContent = "🗑️";
    delBtn.className = "delete-btn";
    delBtn.onclick = async () => {
      if (confirm(`Delete group ${g.name}?`)) {
        const r = await api("/api/deleteGroup", {
          userId: currentUser.id,
          groupId: g.id,
        });
        if (r.error) alert("Error: " + r.error);
        else loadGroups();
      }
    };

    wrapper.appendChild(btn);
    wrapper.appendChild(editBtn);
    wrapper.appendChild(delBtn);
    list.appendChild(wrapper);
  });
}

// --- Messaging ---
el("btn-send").onclick = sendMessage;
el("msg-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendMessage();
});

async function sendMessage() {
  const content = el("msg-input").value.trim();
  if (!content) return;
  if (currentContact) {
    const r = await api("/api/send", {
      userId: currentUser.id,
      contactId: currentContact.contact_user_id,
      content,
    });
    el("msg-input").value = "";
    renderMessages(r.messages);
  }
}

// Group messaging
el("btn-send-group").onclick = sendGroupMessage;
el("msg-input-group").addEventListener("keydown", (e) => {
  if (e.key === "Enter") sendGroupMessage();
});

async function sendGroupMessage() {
  const content = el("msg-input-group").value.trim();
  if (!content) return;
  const r = await api("/api/group/send", {
    userId: currentUser.id,
    groupId: currentGroup.id,
    content,
  });
  el("msg-input-group").value = "";
  renderGroupMessages(r.messages);
}

// --- Fetch & Render ---
async function fetchMessages() {
  const r = await api(
    "/api/messages",
    { userId: currentUser.id, contactId: currentContact.contact_user_id },
    "GET"
  );
  if (r.messages) renderMessages(r.messages);
}

function renderMessages(messages) {
  const box = el("messages");
  box.innerHTML = "";
  messages.forEach((m) => {
    const d = document.createElement("div");
    d.className = m.sender_id === currentUser.id ? "message user" : "message other";
    d.innerHTML = `<strong>${m.sender_name}:</strong> ${m.content}`;
    box.appendChild(d);
  });
  box.scrollTop = box.scrollHeight;
}

// group messages
async function fetchGroupMessages() {
  const r = await api(
    "/api/group/messages",
    { groupId: currentGroup.id },
    "GET"
  );
  if (r.messages) renderGroupMessages(r.messages);
}

function renderGroupMessages(messages) {
  const box = el("group-messages");
  box.innerHTML = "";
  messages.forEach((m) => {
    const d = document.createElement("div");
    d.className = m.sender_id === currentUser.id ? "message user" : "message other";
    d.innerHTML = `<strong>${m.sender_name}:</strong> ${m.content}`;
    box.appendChild(d);
  });
  box.scrollTop = box.scrollHeight;
}

// --- AI Summary ---
el("btn-summary").onclick = async () => {
  try {
    const r = await api("/api/summary", {
      userId: currentUser.id,
      contactId: currentContact.contact_user_id,
    });

    if (r.summary) {
      const box = el("messages");
      const d = document.createElement("div");
      d.className = "message";
      d.style.background = "#fff3cd";
      d.innerHTML = `<strong>Summary:</strong> ${r.summary}`;
      box.appendChild(d);
      box.scrollTop = box.scrollHeight;
    } else if (r.error) {
      alert(`Summary failed: ${r.error}`);
    }
  } catch (e) {
    alert("Error getting summary. Make sure you have a Cloudflare API key configured.");
  }
};

el("btn-group-summary").onclick = async () => {
  try {
    const r = await api("/api/summary", {
      userId: currentUser.id,
      groupId: currentGroup.id,
    });

    if (r.summary) {
      const box = el("group-messages");
      const d = document.createElement("div");
      d.className = "message";
      d.style.background = "#fff3cd";
      d.innerHTML = `<strong>Summary:</strong> ${r.summary}`;
      box.appendChild(d);
      box.scrollTop = box.scrollHeight;
    } else if (r.error) {
      alert(`Summary failed: ${r.error}`);
    }
  } catch (e) {
    alert("Error getting summary. Make sure you have a Cloudflare API key configured.");
  }
};
