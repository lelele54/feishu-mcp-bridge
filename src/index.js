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
  "人群",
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
      description: "将短视频原始文案及整条视频拆片分析结果保存到飞书素材库。必须严格按照用户提供的20种脚本结构完整步骤分析视频；原始文案必须原样传入，不得改写。每条视频必须根据实际内容从八大爆款元素中判断且只选一个主元素，不得留空或多选，并在爆款元素分析说明中给出视频内容依据。",
      inputSchema: z.object({
        video_title: z.string().describe("视频标题"),
        video_url: z.string().optional().describe("视频链接"),
        original_copy: z.string().describe("原始视频文案，必须原样保留，不得改写或纠错"),
        category: z.enum(["教知识", "晒过程", "聊观点", "讲故事"]).describe("内容类别，严格四选一"),
        script_structure: z.string().optional().describe("旧字段兼容：脚本结构；优先传入主要脚本结构"),
        primary_script_structure: z.enum(SCRIPT_STRUCTURES).optional().describe("主要脚本结构，20种正式结构中选择"),
        auxiliary_script_structures: z.array(z.enum(SCRIPT_STRUCTURES)).optional().describe("辅助脚本结构，可多选；没有则留空数组或省略"),
        opening_hook: z.string().describe("开头钩子"),
        content_breakdown: z.string().describe("整条视频的内容拆解；按所选脚本结构的完整步骤逐项核对实际内容、缺失环节和衔接逻辑，不做逐句标签"),
        core_content_logic: z.string().optional().describe("核心内容逻辑"),
        conversion_reason_or_core_purpose: z.string().optional().describe("成交理由／核心目的"),
        viral_element: z.enum(VIRAL_ELEMENTS).describe("必须从八大爆款元素中选择且只选择一个最主要元素：人群、成本、头牌、奇葩猎奇、反差、怀旧、最差、荷尔蒙"),
        viral_elements_analysis: z.string().describe("必须解释为什么选择这个主爆款元素，并引用视频中的具体内容作为判断依据")
      })
    },
    async (data) => {
      const { viral_element, ...material } = data;
      const response = await fetch(
        `${env.FEISHU_WORKER_URL}/records`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-bridge-key": env.BRIDGE_API_KEY
          },
          body: JSON.stringify({
            ...material,
            viral_elements: [viral_element]
          })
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
            text: "成功！素材及拆片分析结果已写入飞书素材库。"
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
