import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { env } from "cloudflare:workers";

const SCRIPT_STRUCTURES = [
  "解题型",
  "推荐型",
  "揭秘型",
  "案例型",
  "成果展示五步式",
  "火车节模型",
  "探秘六步式",
  "挑战七步式",
  "送温暖玩法",
  "总分总",
  "反证法",
  "五段式（许美达）",
  "对立式",
  "递进式",
  "平凡英雄三段论",
  "苦难经历四阶段",
  "多段式情绪线",
  "4P法则",
  "三类产品脚本",
  "欲扬先抑"
];

const VIRAL_ELEMENTS = [
  "可看人群",
  "成本",
  "头牌",
  "奇葩猎奇",
  "反差",
  "怀旧",
  "最差",
  "荷尔蒙"
];

function createServer() {
  const server = new McpServer({
    name: "feishu-mcp-bridge",
    version: "1.0.0"
  });

  server.registerTool(
    "save_material",
    {
      description: "将已经完成深入拆片分析的结果保存到飞书素材库。此工具负责保存，不负责判断视频的脚本结构或爆款元素。",
      inputSchema: z.object({
        video_title: z.string().describe("视频标题"),
        video_url: z.string().optional().describe("视频链接"),
        original_copy: z.string().describe("完整原始视频文案，保留原文，不改写"),
        category: z.enum(["教知识", "晒过程", "聊观点", "讲故事"]).describe("内容类别，仅四类"),

        // 新版分析字段
        primary_script_structure: z.enum(SCRIPT_STRUCTURES).optional().describe("主要脚本结构：从20种结构中选一个"),
        auxiliary_script_structures: z.array(z.enum(SCRIPT_STRUCTURES)).optional().describe("辅助脚本结构：仅填写视频确实使用的其他结构，没有则留空"),
        core_content_logic: z.string().optional().describe("核心内容逻辑：概括整条视频的内容推进和组织逻辑"),
        conversion_reason_or_core_purpose: z.string().optional().describe("成交理由／核心目的：分析视频希望观众理解、相信或采取什么行动，以及相应理由"),
        viral_elements: z.array(z.enum(VIRAL_ELEMENTS)).optional().describe("爆款元素：仅选择视频中确实存在的元素，没有则留空"),
        viral_elements_analysis: z.string().optional().describe("爆款元素分析说明：逐项解释所选元素在视频中的具体体现和作用"),

        // 旧字段保留，兼容此前已使用的调用方式
        script_structure: z.string().optional().describe("旧版脚本结构字段，兼容旧调用；新版优先使用主要脚本结构"),
        opening_hook: z.string().describe("开头钩子"),
        content_breakdown: z.string().describe("内容拆解摘要")
      }).refine(
        data => Boolean(data.primary_script_structure || data.script_structure?.trim()),
        {
          message: "请填写主要脚本结构；旧版调用也可以继续填写脚本结构",
          path: ["primary_script_structure"]
        }
      )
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
            text: "成功！拆片分析结果已写入飞书素材库。"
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
