
const express = require("express");
const cors = require("cors");
const path = require("path");
const fs = require("fs");
const dotenv = require("dotenv");
const Database = require("better-sqlite3");
const { registerMcpEndpoint } = require("./mcp/server");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// Database with persistent storage support
const databasePath =
  process.env.DATABASE_PATH ||
  path.join(__dirname, "database", "clientflow.db");

fs.mkdirSync(path.dirname(databasePath), {
  recursive: true
});

const db = new Database(databasePath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// Create database tables
db.exec(`
  CREATE TABLE IF NOT EXISTS clients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    company TEXT NOT NULL,
    email TEXT,
    phone TEXT,
    status TEXT DEFAULT 'Onboarding',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    status TEXT DEFAULT 'Pending',
    due_date TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    status TEXT DEFAULT 'Missing',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
  );
`);

// Default document checklist
const defaultDocuments = [
  "Company Details",
  "Company Logo",
  "Signed Agreement"
];

// Health check
app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "ClientFlow API is running"
  });
});

// ==============================
// CLIENT APIs
// ==============================

// Get all clients
app.get("/api/clients", (req, res) => {
  const clients = db.prepare(
    "SELECT * FROM clients ORDER BY id DESC"
  ).all();

  res.json(clients);
});

// Add client and create default documents
app.post("/api/clients", (req, res) => {
  const { name, company, email, phone } = req.body;

  if (!name || !company) {
    return res.status(400).json({
      error: "Client name and company are required"
    });
  }

  const createClient = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO clients (name, company, email, phone)
      VALUES (?, ?, ?, ?)
    `).run(name, company, email || "", phone || "");

    const clientId = result.lastInsertRowid;

    const insertDocument = db.prepare(`
      INSERT INTO documents (client_id, name)
      VALUES (?, ?)
    `);

    for (const document of defaultDocuments) {
      insertDocument.run(clientId, document);
    }

    return clientId;
  });

  const clientId = createClient();

  res.status(201).json({
    success: true,
    id: clientId,
    message: "Client created with document checklist"
  });
});

// Update client
app.put("/api/clients/:id", (req, res) => {
  const { name, company, email, phone, status } = req.body;

  const result = db.prepare(`
    UPDATE clients
    SET name = ?, company = ?, email = ?, phone = ?, status = ?
    WHERE id = ?
  `).run(
    name,
    company,
    email || "",
    phone || "",
    status || "Onboarding",
    req.params.id
  );

  if (!result.changes) {
    return res.status(404).json({
      error: "Client not found"
    });
  }

  res.json({
    success: true,
    message: "Client updated"
  });
});

// Delete client
app.delete("/api/clients/:id", (req, res) => {
  const result = db.prepare(
    "DELETE FROM clients WHERE id = ?"
  ).run(req.params.id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Client not found"
    });
  }

  res.json({
    success: true,
    message: "Client deleted"
  });
});

// ==============================
// TASK APIs
// ==============================

// Get all tasks
app.get("/api/tasks", (req, res) => {
  const tasks = db.prepare(`
    SELECT tasks.*, clients.company
    FROM tasks
    JOIN clients ON clients.id = tasks.client_id
    ORDER BY tasks.id DESC
  `).all();

  res.json(tasks);
});

// Add task
app.post("/api/tasks", (req, res) => {
  const { client_id, title, due_date } = req.body;

  if (!client_id || !title) {
    return res.status(400).json({
      error: "Client and task title are required"
    });
  }

  const client = db.prepare(
    "SELECT id FROM clients WHERE id = ?"
  ).get(client_id);

  if (!client) {
    return res.status(404).json({
      error: "Client not found"
    });
  }

  const result = db.prepare(`
    INSERT INTO tasks (client_id, title, due_date)
    VALUES (?, ?, ?)
  `).run(client_id, title, due_date || "");

  res.status(201).json({
    success: true,
    id: result.lastInsertRowid,
    message: "Task created successfully"
  });
});

// Update task status
app.patch("/api/tasks/:id", (req, res) => {
  const { status } = req.body;

  if (!["Pending", "In Progress", "Completed"].includes(status)) {
    return res.status(400).json({
      error: "Invalid task status"
    });
  }

  const result = db.prepare(`
    UPDATE tasks SET status = ? WHERE id = ?
  `).run(status, req.params.id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Task not found"
    });
  }

  res.json({
    success: true,
    message: "Task updated"
  });
});

// ==============================
// DOCUMENT APIs
// ==============================

// Get all documents
app.get("/api/documents", (req, res) => {
  const documents = db.prepare(`
    SELECT documents.*, clients.name AS client_name,
           clients.company
    FROM documents
    JOIN clients ON clients.id = documents.client_id
    ORDER BY documents.id DESC
  `).all();

  res.json(documents);
});

// Get documents for one client
app.get("/api/clients/:id/documents", (req, res) => {
  const documents = db.prepare(`
    SELECT * FROM documents
    WHERE client_id = ?
    ORDER BY id ASC
  `).all(req.params.id);

  res.json(documents);
});

// Add a document checklist item
app.post("/api/documents", (req, res) => {
  const { client_id, name } = req.body;

  if (!client_id || !name || !name.trim()) {
    return res.status(400).json({
      error: "Client ID and document name are required"
    });
  }

  const client = db.prepare(
    "SELECT id FROM clients WHERE id = ?"
  ).get(client_id);

  if (!client) {
    return res.status(404).json({
      error: "Client not found"
    });
  }

  const result = db.prepare(`
    INSERT INTO documents (client_id, name)
    VALUES (?, ?)
  `).run(client_id, name.trim());

  res.status(201).json({
    success: true,
    id: result.lastInsertRowid,
    message: "Document added successfully"
  });
});

// Update document name or status
app.patch("/api/documents/:id", (req, res) => {
  const { name, status } = req.body;

  if (status && !["Missing", "Received"].includes(status)) {
    return res.status(400).json({
      error: "Status must be Missing or Received"
    });
  }

  if (name !== undefined && !name.trim()) {
    return res.status(400).json({
      error: "Document name cannot be empty"
    });
  }

  const existing = db.prepare(
    "SELECT * FROM documents WHERE id = ?"
  ).get(req.params.id);

  if (!existing) {
    return res.status(404).json({
      error: "Document not found"
    });
  }

  db.prepare(`
    UPDATE documents
    SET name = ?, status = ?
    WHERE id = ?
  `).run(
    name !== undefined ? name.trim() : existing.name,
    status || existing.status,
    req.params.id
  );

  res.json({
    success: true,
    message: "Document updated successfully"
  });
});

// Delete document checklist item
app.delete("/api/documents/:id", (req, res) => {
  const result = db.prepare(
    "DELETE FROM documents WHERE id = ?"
  ).run(req.params.id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Document not found"
    });
  }

  res.json({
    success: true,
    message: "Document deleted successfully"
  });
});

// ==============================
// DASHBOARD API
// ==============================

app.get("/api/dashboard", (req, res) => {
  const totalClients = db.prepare(
    "SELECT COUNT(*) AS count FROM clients"
  ).get().count;

  const activeClients = db.prepare(
    "SELECT COUNT(*) AS count FROM clients WHERE status = 'Onboarding'"
  ).get().count;

  const totalTasks = db.prepare(
    "SELECT COUNT(*) AS count FROM tasks"
  ).get().count;

  const completedTasks = db.prepare(
    "SELECT COUNT(*) AS count FROM tasks WHERE status = 'Completed'"
  ).get().count;

  const totalDocuments = db.prepare(
    "SELECT COUNT(*) AS count FROM documents"
  ).get().count;

  const receivedDocuments = db.prepare(
    "SELECT COUNT(*) AS count FROM documents WHERE status = 'Received'"
  ).get().count;

  res.json({
    totalClients,
    activeClients,
    totalTasks,
    completedTasks,
    totalDocuments,
    receivedDocuments,
    missingDocuments: totalDocuments - receivedDocuments
  });
});
// MCP endpoint
registerMcpEndpoint(app, {
  port: PORT,
  apiKey: process.env.MCP_API_KEY
});
console.log("MCP endpoint registration executed");
// Start server
app.listen(PORT, "0.0.0.0", () => {
  console.log(`ClientFlow running on port ${PORT}`);
});
