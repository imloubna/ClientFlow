
const { McpServer } = require("@modelcontextprotocol/sdk/server/mcp.js");
const { StreamableHTTPServerTransport } = require("@modelcontextprotocol/sdk/server/streamableHttp.js");
const { z } = require("zod");

function createClientFlowMcpServer(port) {
  const server = new McpServer({
    name: "clientflow",
    version: "1.2.0"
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
      throw new Error(
        data.error || `ClientFlow API error: ${response.status}`
      );
    }

    return data;
  }

  function result(data) {
    return {
      content: [{
        type: "text",
        text: JSON.stringify(data, null, 2)
      }]
    };
  }

  // LIST CLIENTS
  server.tool(
    "list_clients",
    "Show all clients saved in ClientFlow.",
    {},
    async () => result(await apiRequest("/api/clients"))
  );

  // LIST TASKS
  server.tool(
    "list_tasks",
    "Show all tasks, including descriptions, client companies, due dates and statuses.",
    {},
    async () => result(await apiRequest("/api/tasks"))
  );

  // LIST DOCUMENTS
  server.tool(
    "list_documents",
    "Show all client documents and their statuses.",
    {},
    async () => result(await apiRequest("/api/documents"))
  );

  // CREATE TASK
  server.tool(
    "create_task",
    "Create a task for an existing client. Checks for duplicate titles before creating.",
    {
      client_id: z.number().int().positive(),
      title: z.string().min(1).max(200),
      description: z.string().optional(),
      status: z.enum([
        "Pending",
        "In Progress",
        "Completed"
      ]).optional(),
      due_date: z.string().optional()
    },
    async ({ client_id, title, description, status, due_date }) => {
      const existingTasks = await apiRequest("/api/tasks");

      const duplicate = existingTasks.find(task =>
        Number(task.client_id) === client_id &&
        task.title.trim().toLowerCase() === title.trim().toLowerCase()
      );

      if (duplicate) {
        return result({
          success: false,
          duplicate: true,
          message: "A task with this title already exists for this client.",
          existing_task: duplicate
        });
      }

      const data = await apiRequest("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          client_id,
          title,
          description: description || "",
          status: status || "Pending",
          due_date: due_date || ""
        })
      });

      return result(data);
    }
  );

  // UPDATE TASK STATUS OR DESCRIPTION
  server.tool(
    "update_task",
    "Update an existing task's status, description, or both. Does not create a new task.",
    {
      task_id: z.number().int().positive(),
      status: z.enum([
        "Pending",
        "In Progress",
        "Completed"
      ]).optional(),
      description: z.string().max(5000).optional()
    },
    async ({ task_id, status, description }) => {
      if (status === undefined && description === undefined) {
        return result({
          success: false,
          message: "Provide a status, description, or both to update."
        });
      }

      const updates = {};

      if (status !== undefined) {
        updates.status = status;
      }

      if (description !== undefined) {
        updates.description = description;
      }

      const data = await apiRequest(`/api/tasks/${task_id}`, {
        method: "PATCH",
        body: JSON.stringify(updates)
      });

      return result(data);
    }
  );

  // KEEP EXISTING STATUS-ONLY TOOL
  server.tool(
    "update_task_status",
    "Change a task status to Pending, In Progress or Completed.",
    {
      task_id: z.number().int().positive(),
      status: z.enum([
        "Pending",
        "In Progress",
        "Completed"
      ])
    },
    async ({ task_id, status }) => {
      const data = await apiRequest(`/api/tasks/${task_id}`, {
        method: "PATCH",
        body: JSON.stringify({ status })
      });

      return result(data);
    }
  );

  // UPDATE DOCUMENT STATUS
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
