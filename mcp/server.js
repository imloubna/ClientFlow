
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");

function createClientFlowMcpServer(port) {
  const server = new McpServer({
    name: "clientflow",
    version: "1.0.0"
  });

  const apiBase = `http://127.0.0.1:${port}`;

  async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${apiBase}${endpoint}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(options.headers || {})
      }
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || `ClientFlow API error: ${response.status}`);
    }

    return data;
  }

  function result(data) {
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(data, null, 2)
        }
      ]
    };
  }

  // 1. View all clients
  server.tool(
    "list_clients",
    "Show all clients saved in ClientFlow, including their company, contact details and status.",
    {},
    async () => {
      return result(await apiRequest("/api/clients"));
    }
  );

  // 2. View all tasks
  server.tool(
    "list_tasks",
    "Show all tasks, their client company, due dates and current status.",
    {},
    async () => {
      return result(await apiRequest("/api/tasks"));
    }
  );

  // 3. View all documents
  server.tool(
    "list_documents",
    "Show all client documents and whether each document is Missing or Received.",
    {},
    async () => {
      return result(await apiRequest("/api/documents"));
    }
  );

  // 4. Create a task
  server.tool(
    "create_task",
    "Create a new task for an existing ClientFlow client.",
    {
      client_id: z.number().int().positive(),
      title: z.string().min(1).max(200),
      due_date: z.string().optional()
    },
    async ({ client_id, title, due_date }) => {
      const data = await apiRequest("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          client_id,
          title,
          due_date: due_date || ""
        })
      });

      return result(data);
    }
  );

  // 5. Update a task
  server.tool(
    "update_task_status",
    "Change a task's status to Pending, In Progress or Completed.",
    {
      task_id: z.number().int().positive(),
      status: z.enum(["Pending", "In Progress", "Completed"])
    },
    async ({ task_id, status }) => {
      const data = await apiRequest(`/api/tasks/${task_id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });

      return result(data);
    }
  );

  // 6. Update a document
  server.tool(
    "update_document_status",
    "Mark a client document as Missing or Received.",
    {
      document_id: z.number().int().positive(),
      status: z.enum(["Missing", "Received"])
    },
    async ({ document_id, status }) => {
      const data = await apiRequest(`/api/documents/${document_id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });

      return result(data);
    }
  );

  return server;
}

function registerMcpEndpoint(app, options) {
  const { port, apiKey } = options;

  if (!apiKey) {
    throw new Error("MCP_API_KEY is missing from the environment");
  }

  app.post("/mcp", async (req, res) => {
    const authorization = req.headers.authorization;

    if (authorization !== `Bearer ${apiKey}`) {
      return res.status(401).json({
        error: "Unauthorized: valid API key required"
      });
    }

    const mcpServer = createClientFlowMcpServer(port);

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });

    try {
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("MCP request error:", error);

      if (!res.headersSent) {
        res.status(500).json({
          error: "MCP server error"
        });
      }
    } finally {
      await transport.close().catch(() => {});
      await mcpServer.close().catch(() => {});
    }
  });
}

module.exports = { registerMcpEndpoint };
