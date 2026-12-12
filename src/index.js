import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import { env } from "cloudflare:workers";

const SCRIPT_STRUCTURES = [
  "解题型", "推荐型", "揭秘型", "案例型", "成果展示五步式",
  "火车节模型", "探秘六步式", "挑战七步式", "送温暖玩法", "总分总",
  "反证法", "五段式（许美达）", "对立式", "递进式",
  "平凡英雄三段论", "苦难经历四阶段", "多段式情绪线",
  "4P法则", "三类产品脚本", "欲扬先抑"
];

const VIRAL_ELEMENTS = ["人群", "成本", "头牌", "奇葩猎奇", "反差", "怀旧", "最差", "荷尔蒙"];
const CATEGORY = ["教知识", "晒过程", "聊观点", "讲故事"];
const MATCH_STATUS = ["完整匹配", "部分匹配", "变形使用", "未出现"];

const evidenceSchema = z.string().min(1).describe(
  "必须是原始文案中连续、逐字一致的摘录；没有对应原文时填“无”，不得编造或改写原文。"
);

const structureStepSchema = z.object({
  step_name: z.string().min(1).describe("该脚本结构的理论步骤名称"),
  theoretical_function: z.string().min(1).describe("该理论步骤本身承担的功能"),
  original_evidence: evidenceSchema,
  match_status: z.enum(MATCH_STATUS).describe("该理论步骤在视频中的实际匹配情况"),
  video_function: z.string().min(1).describe("视频中对应内容实际承担的作用；未出现时解释缺失影响")
});

const borrowedStepSchema = z.object({
  step_name: z.string().min(1).describe("实际借用的辅助结构步骤"),
  original_evidence: z.string().min(1).describe("必须引用原始文案中的连续原句"),
  borrowed_function: z.string().min(1).describe("借用该步骤在本视频中完成什么任务")
});

function validateAnalysisQuality(data) {
  const errors = [];
  const original = data.original_copy;

  const assertQuote = (quote, label) => {
    if (typeof quote !== "string" || !quote.trim() || !original.includes(quote)) {
      errors.push(label + "必须是原始文案中的连续逐字摘录，当前引用无法在原文中找到。");
    }
  };

  data.opening_hook_analysis.original_quotes.forEach((quote, index) => {
    assertQuote(quote, "开头钩子原文第" + (index + 1) + "处");
  });

  data.primary_structure_analysis.theoretical_steps.forEach(step => {
    if (step.match_status === "未出现") {
      if (step.original_evidence.trim() !== "无") {
        errors.push("主要结构理论步骤“" + step.step_name + "”标记为未出现时，原文依据必须填写“无”。");
      }
    } else {
      assertQuote(step.original_evidence, "主要结构步骤“" + step.step_name + "”");
    }
  });

  const selectedAuxiliary = data.auxiliary_script_structures.slice().sort();
  const analyzedAuxiliary = data.auxiliary_structure_analyses.map(item => item.structure).sort();
  if (JSON.stringify(selectedAuxiliary) !== JSON.stringify(analyzedAuxiliary)) {
    errors.push("辅助脚本结构选择列表与辅助结构分析列表不一致；每个选中的辅助结构都必须有分析，不能多填或漏填。");
  }
  if (new Set(data.auxiliary_script_structures).size !== data.auxiliary_script_structures.length) {
    errors.push("辅助脚本结构存在重复项，请去重。");
  }
  if (data.auxiliary_script_structures.length === 0) {
    if (!data.no_auxiliary_structure_reason || !data.no_auxiliary_structure_reason.trim()) {
      errors.push("没有辅助脚本结构时，必须填写至少40字的判断理由。");
    }
  } else if (data.no_auxiliary_structure_reason) {
    errors.push("已经选择辅助脚本结构时，不应再填写“没有辅助结构”的理由。");
  }

  data.auxiliary_structure_analyses.forEach(analysis => {
    analysis.borrowed_steps.forEach(step => {
      assertQuote(step.original_evidence, "辅助结构“" + analysis.structure + "”步骤“" + step.step_name + "”");
    });
  });

  const sequences = data.content_segments.map(segment => segment.sequence);
  if (new Set(sequences).size !== sequences.length) {
    errors.push("内容拆解段落编号重复，请按视频顺序使用唯一编号。");
  }
  if (sequences.some((value, index) => index > 0 && value <= sequences[index - 1])) {
    errors.push("内容拆解段落必须按视频实际顺序递增编号。");
  }

  data.content_segments.forEach(segment => {
    segment.original_evidence.forEach((quote, index) => {
      assertQuote(quote, "第" + segment.sequence + "段原文依据第" + (index + 1) + "处");
    });
  });

  if (data.primary_script_structure === "4P法则") {
    const steps = data.primary_structure_analysis.theoretical_steps;
    const required = [
      { labels: ["People", "人群"], name: "People/人群" },
      { labels: ["Problem", "问题"], name: "Problem/问题" },
      { labels: ["Product", "产品"], name: "Product/产品" },
      { labels: ["Promotion", "推广"], name: "Promotion/推广" }
    ];
    required.forEach(component => {
      const found = steps.some(step =>
        component.labels.some(label => step.step_name.toLowerCase().includes(label.toLowerCase())) &&
        step.match_status !== "未出现" &&
        original.includes(step.original_evidence)
      );
      if (!found) {
        errors.push("选择4P法则时，必须逐项证明" + component.name + "在视频中实际出现并提供原文依据；不能只因存在带货目的而选择。");
      }
    });
  }

  if (data.viral_element) {
    if (data.viral_element_analysis.evidence.length === 0) {
      errors.push("选择了主爆款元素，必须提供至少一处原文证据。");
    }
    if (!data.viral_element_analysis.why_primary ||
        !data.viral_element_analysis.why_primary.trim()) {
      errors.push("选择主爆款元素时，必须写清楚为什么它是主元素以及它如何发挥作用（至少80字）。");
    }
    if (data.viral_element_analysis.supporting_mechanisms.length === 0) {
      errors.push("选择主爆款元素时，必须说明其他表达机制为何只是辅助；没有则说明不存在。");
    }
    data.viral_element_analysis.evidence.forEach((quote, index) => {
      assertQuote(quote, "主爆款元素原文依据第" + (index + 1) + "处");
    });
    if (data.viral_element_analysis.no_clear_primary_reason) {
      errors.push("已选择主爆款元素时，不应填写“没有明确主元素”的理由。");
    }
  } else {
    if (!data.viral_element_analysis.no_clear_primary_reason ||
        !data.viral_element_analysis.no_clear_primary_reason.trim()) {
      errors.push("没有选择主爆款元素时，必须填写至少40字的原因，说明为什么原文不足以支持任何一个主元素。");
    }
    if (data.viral_element_analysis.evidence.length > 0) {
      errors.push("主爆款元素为null时，不应提交某个元素的主证据。");
    }
  }

  if (errors.length) {
    throw new Error("分析质量校验未通过，素材未写入飞书：\n- " + errors.join("\n- "));
  }
}

function formatOpeningHook(hook) {
  return [
    "原文依据：" + hook.original_quotes.map(quote => "「" + quote + "」").join("；"),
    "钩子类型：" + hook.hook_type,
    "吸引机制：" + hook.attraction_mechanism,
    "目标观众心理：" + hook.target_audience_psychology,
    "开头作用：" + hook.opening_function
  ].join("\n\n");
}

function formatContentBreakdown(data) {
  const lines = [];

  lines.push("## 主要脚本结构判断依据");
  lines.push("主要脚本结构：" + data.primary_script_structure);
  lines.push("### 理论步骤与原文匹配");
  data.primary_structure_analysis.theoretical_steps.forEach((step, index) => {
    lines.push(
      (index + 1) + ". " + step.step_name + "\n" +
      "理论功能：" + step.theoretical_function + "\n" +
      "原文依据：" + (step.original_evidence === "无" ? "无" : "「" + step.original_evidence + "」") + "\n" +
      "匹配程度：" + step.match_status + "\n" +
      "视频中的实际作用：" + step.video_function
    );
  });
  lines.push("整体匹配判断：" + data.primary_structure_analysis.overall_match);
  lines.push("缺失或变形步骤：" + data.primary_structure_analysis.missing_or_transformed_steps);

  lines.push("\n## 辅助脚本结构判断依据");
  if (data.auxiliary_script_structures.length === 0) {
    lines.push("辅助脚本结构：无\n判断理由：" + data.no_auxiliary_structure_reason);
  } else {
    data.auxiliary_structure_analyses.forEach(analysis => {
      lines.push("### " + analysis.structure);
      analysis.borrowed_steps.forEach((step, index) => {
        lines.push(
          (index + 1) + ". 借用步骤：" + step.step_name + "\n" +
          "原文依据：「" + step.original_evidence + "」\n" +
          "借用作用：" + step.borrowed_function
        );
      });
      lines.push("辅助贡献：" + analysis.contribution);
    });
  }

  lines.push("\n## 内容拆解");
  data.content_segments.forEach(segment => {
    lines.push(
      "### 第" + segment.sequence + "段\n" +
      "原文依据：" + segment.original_evidence.map(quote => "「" + quote + "」").join("；") + "\n" +
      "段落作用：" + segment.segment_role + "\n" +
      "创作目的：" + segment.creative_intent + "\n" +
      "表达技巧：" + segment.expression_technique + "\n" +
      "观众心理：" + segment.audience_psychology + "\n" +
      "整体贡献：" + segment.overall_contribution
    );
  });

  lines.push("\n## 核心内容逻辑");
  lines.push(data.core_content_logic);
  lines.push("\n## 成交理由／核心目的");
  lines.push(data.conversion_reason_or_core_purpose);

  lines.push("\n## 可迁移创作方法");
  data.transferable_methods.forEach((method, index) => {
    lines.push(
      "### 方法" + (index + 1) + "：" + method.method_name + "\n" +
      "方法原理：" + method.principle + "\n" +
      "创作公式：" + method.formula + "\n" +
      "适用场景：" + method.application_scenarios + "\n" +
      "使用边界：" + method.boundaries
    );
  });

  return lines.join("\n\n");
}

function formatViralAnalysis(viralElement, analysis) {
  if (!viralElement) {
    return [
      "主爆款元素：无明确主元素",
      "判断理由：" + analysis.no_clear_primary_reason,
      "辅助表达机制：" + analysis.supporting_mechanisms.join("；")
    ].join("\n\n");
  }

  return [
    "唯一主爆款元素：" + viralElement,
    "原文证据：" + analysis.evidence.map(quote => "「" + quote + "」").join("；"),
    "选择理由与作用：" + analysis.why_primary,
    "其他辅助表达机制：" + analysis.supporting_mechanisms.join("；")
  ].join("\n\n");
}


function buildAnalysisDocument(data) {
  const md = [];
  md.push("# " + data.video_title);
  md.push("");
  md.push("- 视频链接：" + (data.video_url || "未提供"));
  md.push("- 内容类别：" + data.category);
  md.push("- 主要脚本结构：" + data.primary_script_structure);
  md.push("- 辅助脚本结构：" + (data.auxiliary_script_structures.length ? data.auxiliary_script_structures.join("、") : "无"));
  md.push("- 拆解日期：" + new Date().toISOString().slice(0, 10));
  md.push("");
  md.push("## 一、原始文案");
  md.push("");
  // Keep the source transcript as a separate, untouched document section.
  md.push(data.original_copy);
  md.push("");
  md.push("## 二、开头钩子分析");
  md.push("");
  md.push("**原文依据**");
  data.opening_hook_analysis.original_quotes.forEach(q => md.push("> " + q));
  md.push("");
  md.push("- **钩子类型：** " + data.opening_hook_analysis.hook_type);
  md.push("- **吸引机制：** " + data.opening_hook_analysis.attraction_mechanism);
  md.push("- **目标观众心理：** " + data.opening_hook_analysis.target_audience_psychology);
  md.push("- **开头作用：** " + data.opening_hook_analysis.opening_function);
  md.push("");
  md.push("## 三、主要脚本结构分析");
  md.push("");
  md.push("**主要结构：** " + data.primary_script_structure);
  md.push("");
  data.primary_structure_analysis.theoretical_steps.forEach((step, i) => {
    md.push("### " + (i + 1) + "．" + step.step_name);
    md.push("");
    md.push("- **理论功能：** " + step.theoretical_function);
    md.push("- **原文依据：** " + (step.original_evidence === "无" ? "无" : "「" + step.original_evidence + "」"));
    md.push("- **匹配程度：** " + step.match_status);
    md.push("- **视频中的实际作用：** " + step.video_function);
    md.push("");
  });
  md.push("**整体匹配判断：** " + data.primary_structure_analysis.overall_match);
  md.push("");
  md.push("**缺失或变形步骤：** " + data.primary_structure_analysis.missing_or_transformed_steps);
  md.push("");
  md.push("## 四、辅助脚本结构分析");
  md.push("");
  if (!data.auxiliary_script_structures.length) {
    md.push("无辅助脚本结构。");
    md.push("");
    md.push(data.no_auxiliary_structure_reason || "未发现有充分原文依据的辅助结构。");
  } else {
    data.auxiliary_structure_analyses.forEach(analysis => {
      md.push("### " + analysis.structure);
      md.push("");
      analysis.borrowed_steps.forEach((step, i) => {
        md.push((i + 1) + "．**" + step.step_name + "**");
        md.push("");
        md.push("> " + step.original_evidence);
        md.push("");
        md.push(step.borrowed_function);
        md.push("");
      });
      md.push("**辅助贡献：** " + analysis.contribution);
      md.push("");
    });
  }
  md.push("## 五、逐段内容拆解");
  md.push("");
  data.content_segments.forEach(segment => {
    md.push("### 第" + segment.sequence + "段");
    md.push("");
    md.push("**原文依据**");
    segment.original_evidence.forEach(q => md.push("> " + q));
    md.push("");
    md.push("- **段落作用：** " + segment.segment_role);
    md.push("- **创作目的：** " + segment.creative_intent);
    md.push("- **表达技巧：** " + segment.expression_technique);
    md.push("- **观众心理：** " + segment.audience_psychology);
    md.push("- **整体贡献：** " + segment.overall_contribution);
    md.push("");
  });
  md.push("## 六、核心内容逻辑");
  md.push("");
  md.push(data.core_content_logic);
  md.push("");
  md.push("## 七、成交理由／核心目的");
  md.push("");
  md.push(data.conversion_reason_or_core_purpose);
  md.push("");
  md.push("## 八、爆款元素分析");
  md.push("");
  md.push("**唯一主爆款元素：** " + (data.viral_element || "无明确主元素"));
  md.push("");
  if (data.viral_element) {
    md.push("**原文证据：**");
    data.viral_element_analysis.evidence.forEach(q => md.push("> " + q));
    md.push("");
    md.push("**选择理由与作用：** " + (data.viral_element_analysis.why_primary || ""));
  } else {
    md.push("**不选择主元素的理由：** " + (data.viral_element_analysis.no_clear_primary_reason || ""));
  }
  md.push("");
  md.push("**其他辅助表达机制：** " + (data.viral_element_analysis.supporting_mechanisms.join("；") || "无"));
  md.push("");
  md.push("## 九、可迁移创作方法");
  md.push("");
  data.transferable_methods.forEach((method, i) => {
    md.push("### 方法" + (i + 1) + "：" + method.method_name);
    md.push("");
    md.push("**方法原理：** " + method.principle);
    md.push("");
    md.push("**创作公式：** " + method.formula);
    md.push("");
    md.push("**适用场景：** " + method.application_scenarios);
    md.push("");
    md.push("**使用边界：** " + method.boundaries);
    md.push("");
  });
  return md.join("\\n");
}

function createServer() {
  const server = new McpServer({
    name: "feishu-mcp-bridge",
    version: "1.1.0"
  });

  server.registerTool(
    "save_material_document",
    {
      description: [
        "将短视频原文及完整深度拆片分析归档为一份飞书文档。原始文案必须逐字保留，禁止改写、纠错、删减、重新断句或清洗。",
        "内容类别严格四选一：教知识、晒过程、聊观点、讲故事。",
        "主要脚本结构必须从20种正式结构中选择，并提交理论步骤、逐步原文匹配、匹配程度、缺失或变形步骤。严格依据用户已经定义的结构步骤，不得自行编造理论模型。",
        "辅助脚本结构只记录实际借用的结构；每个辅助结构都必须指出具体借用步骤和原文证据。没有则传空数组，并说明原因。",
        "内容拆解必须逐段提交六个维度：原文依据、段落作用、创作目的、表达技巧、观众心理、整体贡献。",
        "核心内容逻辑必须解释完整因果链、观众认知/情绪变化，以及各说服环节如何汇合到视频目的。",
        "可迁移方法必须提供方法原理、创作公式、适用场景和使用边界。",
        "八大爆款元素最多选择一个最核心元素；没有充分证据时传null，不得为了填字段而凑选。所选元素必须有原文证据。",
        "所有原文证据必须是original_copy中的连续、逐字一致摘录。校验不通过时不得写入飞书。",
        "输入是结构化分析；程序会生成有层级标题、原文独立区块、逐段分析和迁移方法的完整飞书文档正文。归档目标是飞书文档，不是多维表格。"
      ].join(" "),
      inputSchema: z.object({
        video_title: z.string().min(1).describe("视频原始标题，不得擅自改写"),
        video_url: z.string().optional().describe("原始视频链接"),
        original_copy: z.string().min(1).describe("原始视频文案。必须逐字保留，包括标点、时间戳、换行及原有表达，不得加工。"),
        category: z.enum(CATEGORY).describe("内容类别，严格四选一：教知识、晒过程、聊观点、讲故事。带货不是内容类别。"),

        primary_script_structure: z.enum(SCRIPT_STRUCTURES).describe("主要脚本结构，20种正式结构中单选。必须根据整条视频实际表达判断，不能仅凭带货目的选择4P法则。"),
        primary_structure_analysis: z.object({
          theoretical_steps: z.array(structureStepSchema).min(1).describe("按该结构的正式理论顺序逐步列出。每一步都要写理论功能、原文对应、匹配状态和视频实际作用；未出现的步骤原文依据填“无”。"),
          overall_match: z.string().trim().min(1, "主要结构匹配说明不能为空").describe("说明整体匹配程度、结构是否完整、哪些步骤被压缩/变形/调换，以及最终判定理由；要求内容具体，但不以固定字数作为拦截条件"),
          missing_or_transformed_steps: z.string().trim().min(1, "缺失或变形步骤说明不能为空").describe("明确说明缺失步骤、变形步骤或顺序调整；没有则说明没有明显缺失或变形的依据")
        }).describe("主要结构的完整判断依据，不得只提交结构名称"),

        auxiliary_script_structures: z.array(z.enum(SCRIPT_STRUCTURES)).describe("辅助脚本结构列表。只记录确实借用的结构；没有辅助结构时传空数组。"),
        auxiliary_structure_analyses: z.array(z.object({
          structure: z.enum(SCRIPT_STRUCTURES),
          borrowed_steps: z.array(borrowedStepSchema).min(1).describe("该辅助结构在本视频中实际借用的步骤，必须逐项引用原文"),
          contribution: z.string().trim().min(1, "辅助结构贡献说明不能为空").describe("说明辅助结构补充了主要结构的什么功能，以及为什么它只是辅助而非主结构；要求具体说明，不设置固定字数门槛")
        })).describe("每个辅助结构都必须有一份对应分析；没有辅助结构时传空数组。"),
        no_auxiliary_structure_reason: z.string().optional().describe("当辅助脚本结构列表为空时必填，说明为什么没有足够依据判定辅助结构。"),

        opening_hook_analysis: z.object({
          original_quotes: z.array(evidenceSchema).min(1).describe("开头钩子的原文摘录，必须逐字出现在original_copy中"),
          hook_type: z.string().min(1).describe("钩子类型"),
          attraction_mechanism: z.string().trim().min(1, "吸引机制不能为空").describe("它通过什么信息、冲突、情绪或悬念吸引观众；要求具体说明"),
          target_audience_psychology: z.string().trim().min(1, "目标观众心理不能为空").describe("目标观众在开头可能产生的具体心理反应；要求具体说明"),
          opening_function: z.string().trim().min(1, "开头作用不能为空").describe("开头如何为后续内容建立问题、需求或观看理由；要求具体说明")
        }).describe("开头钩子的结构化分析"),

        content_segments: z.array(z.object({
          sequence: z.number().int().positive().describe("按视频实际表达顺序编号，从1开始"),
          original_evidence: z.array(evidenceSchema).min(1).describe("该段落对应的原文连续摘录，必须逐字出现在original_copy中"),
          segment_role: z.string().trim().min(1, "段落作用不能为空").describe("段落在整条视频中的作用；用完整、具体的句子说明，不要只写标签或套话。"),
          creative_intent: z.string().trim().min(1, "创作目的不能为空").describe("创作者为什么在这里安排这段内容；说明具体意图及其针对的观众需求。"),
          expression_technique: z.string().trim().min(1, "表达技巧不能为空").describe("具体指出使用的叙述、对比、举例、证明、情绪或说服技巧，并说明如何呈现。"),
          audience_psychology: z.string().trim().min(1, "观众心理不能为空").describe("说明观众在这一段可能产生的认知、情绪、疑问或行动倾向，避免泛泛而谈。"),
          overall_contribution: z.string().trim().min(1, "整体贡献不能为空").describe("说明该段如何承接前文、推动后文，并对整条视频目标作出贡献。")
        })).min(1).describe("按视频实际表达顺序逐段拆解。每个重要段落必须分别填写六个分析维度，不能把六项合并成一句空泛总结。"),

        core_content_logic: z.string().trim().min(1, "核心内容逻辑不能为空").describe("解释完整内容推进/说服链路、各环节因果关系、观众认知与情绪如何变化、产品功能/事实/故事如何汇合到视频目的。禁止只写“痛点引出产品、介绍功能、促成购买”。不以固定字数作为拦截条件。"),
        conversion_reason_or_core_purpose: z.string().trim().min(1, "成交理由／核心目的不能为空").describe("说明视频真实核心目的、目标用户需求、购买/行动顾虑、信任建立、价值转换和行动动机；非带货视频不得强行写成交。不以固定字数作为拦截条件。"),

        viral_element: z.union([z.enum(VIRAL_ELEMENTS), z.null()]).describe("八大爆款元素中最多选择一个最核心主元素。若没有清晰、充分的原文证据，必须传null，不得凑选。"),
        viral_element_analysis: z.object({
          evidence: z.array(z.string()).describe("选定主元素时必须提供原文证据摘录；传null时留空数组"),
          why_primary: z.string().optional().describe("选择主爆款元素时必填，说明为什么它是最核心主元素，以及它如何吸引/筛选/影响目标观众"),
          supporting_mechanisms: z.array(z.string()).describe("列出其他辅助表达机制；选择主元素时至少提供一项；没有则传空数组。"),
          no_clear_primary_reason: z.string().optional().describe("viral_element为null时必填，解释为什么没有足够依据选出主爆款元素")
        }).describe("爆款元素分析。只允许一个主元素，不将故事、情绪、产品功能等辅助机制凑成多个主元素。"),

        transferable_methods: z.array(z.object({
          method_name: z.string().min(1).describe("可迁移方法名称"),
          principle: z.string().trim().min(1, "迁移方法原理不能为空").describe("说明方法背后的创作原理及其有效原因；用具体完整的表达，不能只写方法名称。"),
          formula: z.string().trim().min(1, "迁移方法公式不能为空").describe("给出可执行的创作公式或操作步骤，确保换一个产品或主题也能照此操作。"),
          application_scenarios: z.string().trim().min(1, "迁移方法适用场景不能为空").describe("说明适用的产品、行业或内容场景，并指出适用原因。"),
          boundaries: z.string().trim().min(1, "迁移方法使用边界不能为空").describe("说明使用条件、不可照搬之处及可能失效的边界，避免把方法机械套用。")
        })).min(1).describe("提炼能迁移到其他产品和行业的方法，不得只是复述原视频内容。")
      })
    },
    async (data) => {
      validateAnalysisQuality(data);

      const payload = {
        title: data.video_title,
        content_markdown: buildAnalysisDocument(data),
        source: "short_video_analysis",
        metadata: {
          video_url: data.video_url || "",
          category: data.category,
          primary_script_structure: data.primary_script_structure,
          auxiliary_script_structures: data.auxiliary_script_structures,
          viral_element: data.viral_element || null
        }
      };

      if (!env.FEISHU_WORKER_URL) {
        throw new Error("飞书写入服务地址 FEISHU_WORKER_URL 未配置；素材未写入。");
      }
      if (!env.BRIDGE_API_KEY) {
        throw new Error("桥接密钥 BRIDGE_API_KEY 未配置；素材未写入。");
      }

      const response = await fetch(env.FEISHU_WORKER_URL + "/documents", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-bridge-key": env.BRIDGE_API_KEY
        },
        body: JSON.stringify(payload)
      });

      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error("飞书写入接口返回了非JSON响应（HTTP " + response.status + "）；请检查下游Worker日志。");
      }

      if (!response.ok || !result.success) {
        throw new Error(result.message || "写入飞书失败（HTTP " + response.status + "）");
      }

      return {
        content: [{
          type: "text",
          text: "文档归档请求已成功。文档标题：" + (result.title || payload.title) + "\\n文档链接：" + (result.document_url || result.url || "下游接口未返回文档链接") + "\\n文档ID：" + (result.document_id || result.doc_id || "下游接口未返回文档ID")
        }]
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
      if (!env.MCP_ACCESS_KEY || auth !== "Bearer " + env.MCP_ACCESS_KEY) {
        return new Response("Unauthorized", { status: 401 });
      }
    }
    return mcpHandler(request, env, ctx);
  }
};
