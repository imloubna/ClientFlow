
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StdioServerTransport } = require("@modelcontextprotocol/sdk/server/stdio.js");
const { z } = require("zod");

const API = "http://127.0.0.1:3000";

const server = new McpServer({
  name: "clientflow",
  version: "1.0.0"
});

async function apiRequest(endpoint, options = {}) {
  const response = await fetch(`${API}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || `API error: ${response.status}`);
  }

  return {
    content: [{
      type: "text",
      text: JSON.stringify(data, null, 2)
    }]
  };
}

// 1. List clients
server.tool(
  "list_clients",
  "Show all clients saved in ClientFlow.",
  {},
  async () => apiRequest("/api/clients")
);

// 2. Create a client
server.tool(
  "create_client",
  "Create a new client. ClientFlow automatically creates its default document checklist.",
  {
    name: z.string().min(1),
    company: z.string().min(1),
    email: z.string().optional(),
    phone: z.string().optional()
  },
  async ({ name, company, email, phone }) =>
    apiRequest("/api/clients", {
      method: "POST",
      body: JSON.stringify({
        name,
        company,
        email: email || "",
        phone: phone || ""
      })
    })
);

// 3. List tasks
server.tool(
  "list_tasks",
  "Show all tasks, their client, due dates and status.",
  {},
  async () => apiRequest("/api/tasks")
);

// 4. List documents
server.tool(
  "list_documents",
  "Show all client documents and their status.",
  {},
  async () => apiRequest("/api/documents")
);

// 5. Create a task
server.tool(
  "create_task",
  "Create a task for an existing client.",
  {
    client_id: z.number().int().positive(),
    title: z.string().min(1).max(200),
    due_date: z.string().optional()
  },
  async ({ client_id, title, due_date }) =>
    apiRequest("/api/tasks", {
      method: "POST",
      body: JSON.stringify({
        client_id,
        title,
        due_date: due_date || ""
      })
    })
);

// 6. Update task status
server.tool(
  "update_task_status",
  "Change a task to Pending, In Progress or Completed.",
  {
    task_id: z.number().int().positive(),
    status: z.enum(["Pending", "In Progress", "Completed"])
  },
  async ({ task_id, status }) =>
    apiRequest(`/api/tasks/${task_id}`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    })
);

// 7. Update document status
server.tool(
  "update_document_status",
  "Mark a document as Missing or Received.",
  {
    document_id: z.number().int().positive(),
    status: z.enum(["Missing", "Received"])
  },
  async ({ document_id, status }) =>
    apiRequest(`/api/documents/${document_id}`, {
      method: "PATCH",
      body: JSON.stringify({ status })
    })
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("ClientFlow MCP error:", error);
  process.exit(1);
});
