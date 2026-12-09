import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { env } from "cloudflare:workers";

function createServer() {
function createServer(env) {
  const server = new McpServer({
    name: "feishu-mcp-bridge",
    version: "1.0.0"
  });

  server.registerTool(
    "save_material",
    {
      description: "将短视频文案拆解结果保存到飞书素材库",
      inputSchema: z.object({
        video_title: z.string().describe("视频标题"),
        video_url: z.string().optional().describe("视频链接"),
        original_copy: z.string().describe("原始视频文案"),
        category: z.enum(["教知识", "晒过程", "聊观点", "讲故事", "带货"]),
        script_structure: z.string().describe("脚本结构"),
        opening_hook: z.string().describe("开头钩子"),
        content_breakdown: z.string().describe("内容拆解")
      })
    },
    async (data) => {
      const response = await fetch(
        `${env.FEISHU_WORKER_URL}/records`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-bridge-key": env.BRIDGE_API_KEY
          },
          body: JSON.stringify(data)
        }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.message || "写入飞书失败");
      }

      return {
        content: [
          {
            type: "text",
            text: "成功！素材已写入飞书素材库。"
          }
        ]
      };
    }
  );

  return server;
}

const mcpHandler = createMcpHandler(createServer);

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "OPTIONS") {
      const auth = request.headers.get("Authorization");

      if (
        !env.MCP_ACCESS_KEY ||
        auth !== `Bearer ${env.MCP_ACCESS_KEY}`
      ) {
        return new Response("Unauthorized", { status: 401 });
      }
    }

    return mcpHandler(request, env, ctx);
  }
};
