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

function validateAnalysisQuality(data) {
  const requiredSections = [
    ["主要脚本结构判断依据", "主要结构必须说明理论步骤、原文对应内容、匹配程度及缺失/变形步骤"],
    ["辅助脚本结构判断依据", "辅助结构必须说明实际借用的步骤及其作用；没有辅助结构时，必须明确写“无”并解释原因"],
    ["内容拆解", "必须按视频实际顺序分析原文依据、段落作用、创作目的、表达技巧、观众心理和整体贡献"],
    ["可迁移创作方法", "必须提炼可迁移的方法、适用场景和使用边界"]
  ];

  const text = data.content_breakdown || "";
  const missing = requiredSections
    .filter(([heading]) => !text.includes(heading))
    .map(([heading, rule]) => `${heading}：${rule}`);

  if (missing.length) {
    throw new Error(
      "分析质量校验未通过，素材未写入飞书。请补全 content_breakdown：\n- " +
      missing.join("\n- ")
    );
  }

  if (data.auxiliary_script_structures.length === 0 &&
      !/辅助脚本结构判断依据[\s\\S]{0,180}(无|不存在|没有)/.test(text)) {
    throw new Error("分析质量校验未通过：没有辅助脚本结构时，必须明确写“无”并说明判断理由。");
  }

  if (data.primary_script_structure === "4P法则" &&
      !/People|Problem|Product|Promotion|人群|问题|产品|推广/i.test(text)) {
    throw new Error("分析质量校验未通过：不能因为视频具有带货目的就默认选择4P法则，必须逐项提供原文依据。");
  }
}

function createServer() {
  const server = new McpServer({
    name: "feishu-mcp-bridge",
    version: "1.0.0"
  });

  server.registerTool(
    "save_material",
    {
      description: "保存短视频原文及深度拆片分析。禁止只输出“推荐型/揭秘型”等标签。必须先判断内容类别，再判断主要和辅助脚本结构；两者都必须解释原文证据、结构步骤、作用及匹配程度。内容拆解必须解释创作目的、表达技巧、观众心理和整体贡献，并提炼可迁移创作方法。原文必须逐字保留。带货目的不得作为默认选择4P法则的理由。爆款元素只选一个最核心元素，并用原文证明。任何质量校验失败均不得写入。",
      inputSchema: z.object({
        video_title: z.string().describe("视频标题"),
        video_url: z.string().optional().describe("视频链接"),
        original_copy: z.string().describe("原始视频文案，必须原样保留，不得改写或纠错"),
        category: z.enum(["教知识", "晒过程", "聊观点", "讲故事"]).describe("内容类别，严格四选一"),
        script_structure: z.string().optional().describe("旧字段兼容：脚本结构；优先传入主要脚本结构"),
        primary_script_structure: z.enum(SCRIPT_STRUCTURES).describe("必填。主要脚本结构，从20种正式结构中选择；必须根据视频实际内容判断，不得只填名称，判断依据写入content_breakdown"),
        auxiliary_script_structures: z.array(z.enum(SCRIPT_STRUCTURES)).describe("必填。辅助脚本结构，可多选；没有则传空数组[]，并在content_breakdown明确写“无”及原因；不得遗漏或为了凑数添加"),
        opening_hook: z.string().min(50).describe("必填且不少于50字：引用开头原文，说明钩子类型、吸引机制、目标观众心理及其对后续内容的作用"),
        content_breakdown: z.string().min(600).describe("必填且不少于600字。必须包含以下四个明确小标题：主要脚本结构判断依据、辅助脚本结构判断依据、内容拆解、可迁移创作方法。主要结构需说明理论步骤、原文对应、匹配程度和缺失/变形步骤；辅助结构需说明借用步骤及作用，没有则明确写无及原因。内容拆解按实际顺序分析原文依据、段落作用、创作目的、表达技巧、观众心理、整体贡献；最后提炼迁移方法和适用边界。禁止只写标签或复述文案。"),
        core_content_logic: z.string().min(120).describe("必填且不少于120字：解释完整内容推进/说服链路、各环节因果关系、观众认知情绪变化，以及功能/证据如何汇合到视频目的；禁止只写概括标签"),
        conversion_reason_or_core_purpose: z.string().min(80).describe("必填且不少于80字：说明真实核心目的、目标用户需求、购买/行动顾虑、信任建立、价值转换和行动动机；非带货视频不得强行写成交"),
        viral_element: z.enum(VIRAL_ELEMENTS).describe("必须从八大爆款元素中选择且只选择一个最主要元素：人群、成本、头牌、奇葩猎奇、反差、怀旧、最差、荷尔蒙"),
        viral_elements_analysis: z.string().min(120).describe("必填且不少于120字：引用具体原文证据，解释为什么它是唯一主爆款元素、如何发挥作用，以及其他表达机制为何只是辅助而非主元素")
      })
    },
    async (data) => {
      validateAnalysisQuality(data);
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
