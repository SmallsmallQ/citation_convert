import { GoogleGenAI, Type } from "@google/genai";
import {
  CLASSIFICATION_SYSTEM_INSTRUCTION,
  DOC_TYPE_LABELS,
  FORMATTER_SYSTEM_INSTRUCTION,
  GB7714_STYLE_RULES,
  LEGAL_MANUAL_SUMMARY,
  SOCIAL_SCIENCE_STYLE_RULES,
  STYLE_LABELS,
} from "../constants";
import {
  AIProvider,
  CitationAuditResult,
  CitationDocType,
  CitationStyle,
  CustomApiSettings,
  TargetLanguage,
  UncertainField,
} from "../types";
import { auditCitation } from "./citationAudit.js";
import {
  basicNormalizeFallback,
  detectCitationRule,
  DOC_TYPE_LABELS as RULE_DOC_TYPE_LABELS,
  formatCitationByRules,
  splitInputLines,
} from "./citationRules.js";
import { fetchPublicationRank, shouldLookupPublicationRank } from "./easyScholarService";
import { resolveApiPath } from "./apiBase";

type ConfidenceLevel = "high" | "medium" | "low";
type DetectedLanguage = "zh" | "en" | "ja" | "fr" | "de" | "it" | "ru" | "other";

interface JsonGenerationOptions {
  prompt: string;
  systemInstruction: string;
  schema?: any;
  apiSettings?: Partial<CustomApiSettings>;
}

interface HeuristicClassification {
  index: string;
  original: string;
  language: DetectedLanguage;
  heuristicDocType: CitationDocType;
  heuristicDocTypeLabel: string;
  heuristicConfidence: ConfidenceLevel;
  heuristicReason: string;
  heuristicPubName: string;
}

interface ClassifiedCitation {
  index: string;
  original: string;
  language: DetectedLanguage;
  docType: CitationDocType;
  docTypeLabel: string;
  confidence: ConfidenceLevel;
  pubName: string;
}

interface FormattedCitation {
  index: string;
  original: string;
  text: string;
  level?: string;
  pubName: string;
  docType: CitationDocType;
  docTypeLabel: string;
  source: "rules" | "ai" | "fallback";
  aiUncertainFields?: UncertainField[];
}

export interface CitationProcessResult {
  text: string;
  level?: string;
  pubName: string;
  docType: CitationDocType;
  docTypeLabel: string;
  source: "rules" | "ai" | "fallback";
  warnings: string[];
  audit: CitationAuditResult;
  uncertainFields: UncertainField[];
  rankDetail: {
    tags: Array<{ label: string; value: string; type: string }>;
    isNegative?: boolean;
  };
}

export interface BatchProcessResponse {
  items: CitationProcessResult[];
  aiNotice?: string;
}

const geminiClassificationSchema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      index: { type: Type.STRING },
      language: { type: Type.STRING },
      docType: { type: Type.STRING },
      docTypeLabel: { type: Type.STRING },
      confidence: { type: Type.STRING },
      pubName: { type: Type.STRING },
    },
    required: ["index", "docType", "pubName"],
  },
};

const geminiFormattingSchema = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      index: { type: Type.STRING },
      text: { type: Type.STRING },
      level: { type: Type.STRING },
      pubName: { type: Type.STRING },
      docType: { type: Type.STRING },
      docTypeLabel: { type: Type.STRING },
      uncertainFields: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            field: { type: Type.STRING },
            label: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ["field", "reason"],
        },
      },
    },
    required: ["index", "text", "pubName", "docType"],
  },
};

const isCitationDocType = (value: string): value is CitationDocType =>
  Object.values(CitationDocType).includes(value as CitationDocType);

const normalizeConfidence = (value?: string): ConfidenceLevel => {
  if (value === "high" || value === "medium" || value === "low") return value;
  return "low";
};

const normalizeLanguage = (value?: string): DetectedLanguage => {
  if (!value) return "other";
  if (["zh", "en", "ja", "fr", "de", "it", "ru", "other"].includes(value)) {
    return value as DetectedLanguage;
  }
  return "other";
};

const getDocTypeLabel = (docType: CitationDocType) => DOC_TYPE_LABELS[docType] || RULE_DOC_TYPE_LABELS[docType];

const stripCodeFence = (content: string) => content.replace(/```json|```/g, "").trim();

const parseJsonArray = (content: string): any[] => {
  const cleaned = stripCodeFence(content);
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  const jsonText = start >= 0 && end >= start ? cleaned.slice(start, end + 1) : cleaned;
  const parsed = JSON.parse(jsonText);

  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.citations)) return parsed.citations;
  if (Array.isArray(parsed?.data)) return parsed.data;
  if (Array.isArray(parsed?.results)) return parsed.results;

  return [];
};

const callGeminiJson = async ({ prompt, systemInstruction, schema, apiSettings }: JsonGenerationOptions) => {
  const apiKey = apiSettings?.geminiKey?.trim() || process.env.API_KEY || "";
  if (!apiKey) {
    throw new Error("Gemini API Key 未配置。可在右上角“接口设置”填入密钥，或切换为纯本地引擎。");
  }
  const ai = new GoogleGenAI({ apiKey });
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: prompt,
    config: {
      systemInstruction,
      temperature: 0.1,
      responseMimeType: "application/json",
      ...(schema ? { responseSchema: schema } : {}),
    },
  });

  return parseJsonArray(response.text || "[]");
};

const callDeepSeekJson = async ({ prompt, systemInstruction, apiSettings }: JsonGenerationOptions) => {
  const jsonPrompt = `${prompt}

请只返回合法 JSON 对象，格式为 {"results":[...]}。不要返回 Markdown、解释文字或代码块。`;

  const customKey = apiSettings?.deepseekKey?.trim();
  const endpoint = customKey
    ? "https://api.deepseek.com/chat/completions"
    : resolveApiPath("api/deepseek/chat/completions");

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (customKey) {
    headers.Authorization = `Bearer ${customKey}`;
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: "deepseek-chat",
      messages: [
        { role: "system", content: systemInstruction },
        { role: "user", content: jsonPrompt },
      ],
      temperature: 0.1,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `DeepSeek 请求失败 (${response.status})`);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content || "[]";
  return parseJsonArray(content);
};

const generateJson = async (provider: AIProvider, options: JsonGenerationOptions) => {
  if (provider === AIProvider.DEEPSEEK) {
    return callDeepSeekJson(options);
  }
  return callGeminiJson(options);
};

const buildClassificationPrompt = (entries: HeuristicClassification[]) => {
  const docTypeGuide = Object.entries(DOC_TYPE_LABELS)
    .map(([value, label]) => `- ${value}: ${label}`)
    .join("\n");

  return `
请根据《法学引注手册（第二版）》判断每条输入最可能的文献类型。

可选类型：
${docTypeGuide}

判别要点：
- 图书要有书名、出版社、年份等出版信息。
- 期刊文章通常有“载《刊名》年份第x期”或 [J]。
- 文集/集刊文章通常有“载某某主编：《某文集》”或“第x卷/第x辑”。
- 报纸文章通常含具体年月日和“第x版”。
- 网络文献通常有网站名、日期、URL 或访问日期。
- 微信公众号文章单列为 wechat_article。
- 法律文件、规范性文件、官方文件、司法案例需要与一般文章区分。
- 英文文献至少区分 english_book / english_article / english_case。
- 日文图书、日文文章分别识别。

输入 JSON：
${JSON.stringify(entries, null, 2)}

输出要求：
- 只返回 JSON 数组。
- 顺序与输入一致。
- 每项保留 index。
- docType 只能填写上方枚举值。
- docTypeLabel 用简短中文名称。
- confidence 只能填写 high / medium / low。
- pubName 尽量提取最核心来源名称；没有就填空字符串。
- 如果模型与 heuristic 不一致，可以纠正，但不要无理由改动。
`;
};

const getStyleRules = (style: CitationStyle) => {
  if (style === CitationStyle.SOCIAL_SCIENCE) return SOCIAL_SCIENCE_STYLE_RULES;
  if (style === CitationStyle.GB7714) return GB7714_STYLE_RULES;
  return "";
};

const buildFormattingPrompt = (
  entries: ClassifiedCitation[],
  style: CitationStyle,
  lang: TargetLanguage,
) => `
目标样式：${STYLE_LABELS[style]}
界面语言参数：${lang}

${LEGAL_MANUAL_SUMMARY}
${getStyleRules(style)}

现在请按照“已识别的文献类型”逐条生成最终引注。

输入 JSON：
${JSON.stringify(entries, null, 2)}

输出要求：
- 只返回 JSON 数组，顺序与输入一致。
- 每项字段：
  - index: 与输入一致
  - text: 最终引注字符串
  - level: 可留空字符串；除非存在明显风险提示，不要自行添加评价
  - pubName: 最终用于来源识别的名称；没有就填空字符串
  - docType: 复写输入中的 docType
  - docTypeLabel: 复写或规范化后的中文类型名
  - uncertainFields: 数组，列出原文缺失或无法确认的文献字段，每项含 { "field": "字段英文键", "label": "中文名", "reason": "不确定原因" }；全部字段明确时返回空数组 []
- 严禁编造或补全作者、刊名、法院、案号、文号、页码、年份、期号或出版社；缺失字段宁可原样保留或用 [待补：字段名] 占位，并在 uncertainFields 中写明。
- 微信公众号文章默认不附链接，除非输入本身明确保留且链接并不冗长。
- 规范性文件文号中的年份统一用〔〕。
- 裁判文书统一写成“法院名称 + 案号 + 文书类型”。
- 如果输入已经很接近手册格式，只做必要校正。
`;

const mergeClassifications = (entries: HeuristicClassification[], aiResults: any[]): ClassifiedCitation[] => {
  const aiByIndex = new Map<string, any>();
  aiResults.forEach((item) => {
    if (item && typeof item.index === "string") {
      aiByIndex.set(item.index, item);
    }
  });

  return entries.map((entry) => {
    const ai = aiByIndex.get(entry.index);
    const docType = isCitationDocType(ai?.docType) ? ai.docType : entry.heuristicDocType;
    const pubName = typeof ai?.pubName === "string" && ai.pubName.trim() ? ai.pubName.trim() : entry.heuristicPubName;
    const language = typeof ai?.language === "string" ? normalizeLanguage(ai.language) : entry.language;

    return {
      index: entry.index,
      original: entry.original,
      language,
      docType,
      docTypeLabel: typeof ai?.docTypeLabel === "string" && ai.docTypeLabel.trim() ? ai.docTypeLabel.trim() : getDocTypeLabel(docType),
      confidence: normalizeConfidence(ai?.confidence || entry.heuristicConfidence),
      pubName,
    };
  });
};

const mergeFormattedResults = (entries: ClassifiedCitation[], aiResults: any[]): FormattedCitation[] => {
  const aiByIndex = new Map<string, any>();
  aiResults.forEach((item) => {
    if (item && typeof item.index === "string") {
      aiByIndex.set(item.index, item);
    }
  });

  return entries.map((entry) => {
    const ai = aiByIndex.get(entry.index);
    const text = typeof ai?.text === "string" && ai.text.trim() ? ai.text.trim() : "";
    const pubName = typeof ai?.pubName === "string" && ai.pubName.trim() ? ai.pubName.trim() : entry.pubName;
    const docType = isCitationDocType(ai?.docType) ? ai.docType : entry.docType;

    const aiUncertainFields: UncertainField[] = Array.isArray(ai?.uncertainFields)
      ? ai.uncertainFields
          .filter((item: any) => item && typeof item.field === "string" && typeof item.reason === "string")
          .map((item: any) => ({
            field: item.field.trim(),
            label: typeof item.label === "string" && item.label.trim() ? item.label.trim() : item.field.trim(),
            reason: item.reason.trim(),
          }))
      : [];

    return {
      index: entry.index,
      original: entry.original,
      text,
      source: "ai" as const,
      level: typeof ai?.level === "string" ? ai.level.trim() : "",
      pubName,
      docType,
      docTypeLabel:
        typeof ai?.docTypeLabel === "string" && ai.docTypeLabel.trim()
          ? ai.docTypeLabel.trim()
          : entry.docTypeLabel,
      aiUncertainFields,
    };
  });
};

const classifyCitations = async (
  lines: string[],
  provider: AIProvider,
  apiSettings?: Partial<CustomApiSettings>,
): Promise<ClassifiedCitation[]> => {
  const heuristics: HeuristicClassification[] = lines.map((line, index) => {
    const guess = detectCitationRule(line);
    return {
      index: String(index),
      original: line,
      language: normalizeLanguage(guess.language),
      heuristicDocType: guess.docType as CitationDocType,
      heuristicDocTypeLabel: guess.docTypeLabel,
      heuristicConfidence: normalizeConfidence(guess.confidence),
      heuristicReason: guess.reason,
      heuristicPubName: guess.pubName || "",
    };
  });

  if (provider === AIProvider.LOCAL_ONLY) {
    return heuristics.map((entry) => ({
      index: entry.index,
      original: entry.original,
      language: entry.language,
      docType: entry.heuristicDocType,
      docTypeLabel: entry.heuristicDocTypeLabel,
      confidence: entry.heuristicConfidence,
      pubName: entry.heuristicPubName,
    }));
  }

  try {
    const uncertain = heuristics.filter((entry) => entry.heuristicConfidence !== "high");
    const aiResults = uncertain.length
      ? await generateJson(provider, {
          prompt: buildClassificationPrompt(uncertain),
          systemInstruction: CLASSIFICATION_SYSTEM_INSTRUCTION,
          schema: provider === AIProvider.GEMINI ? geminiClassificationSchema : undefined,
          apiSettings,
        })
      : [];

    return mergeClassifications(heuristics, aiResults);
  } catch (error) {
    console.warn("Classification fallback to local heuristics:", error);
    return heuristics.map((entry) => ({
      index: entry.index,
      original: entry.original,
      language: entry.language,
      docType: entry.heuristicDocType,
      docTypeLabel: entry.heuristicDocTypeLabel,
      confidence: entry.heuristicConfidence,
      pubName: entry.heuristicPubName,
    }));
  }
};

const formatCitations = async (
  entries: ClassifiedCitation[],
  provider: AIProvider,
  lang: TargetLanguage,
  style: CitationStyle,
  apiSettings?: Partial<CustomApiSettings>,
): Promise<{ formatted: FormattedCitation[]; aiNotice?: string }> => {
  const localFormatted = entries.map((entry) => {
    const ruleResult = formatCitationByRules(entry.original, style, entry.docType);
    return {
      index: entry.index,
      original: entry.original,
      text: ruleResult.text,
      level: "",
      pubName: ruleResult.pubName || entry.pubName,
      docType: (ruleResult.docType as CitationDocType) || entry.docType,
      docTypeLabel: ruleResult.docTypeLabel || entry.docTypeLabel,
      usedLocalRules: ruleResult.usedLocalRules,
      source: "rules" as const,
    };
  });

  if (localFormatted.every((entry) => entry.usedLocalRules)) {
    return {
      formatted: localFormatted.map(({ usedLocalRules: _u, ...entry }) => entry),
    };
  }

  if (provider === AIProvider.LOCAL_ONLY) {
    const fallbackCount = localFormatted.filter((e) => !e.usedLocalRules).length;
    return {
      formatted: localFormatted.map(({ usedLocalRules, ...entry }) =>
        usedLocalRules
          ? entry
          : {
              ...entry,
              text: basicNormalizeFallback(entry.original),
              source: "fallback" as const,
            },
      ),
      aiNotice:
        fallbackCount > 0
          ? `当前为纯本地引擎模式，其中 ${fallbackCount} 条复杂文献仅做基础标点规范。如需深度解析可切换 AI 辅助。`
          : undefined,
    };
  }

  try {
    const fallbackEntries = entries.filter((_, index) => !localFormatted[index].usedLocalRules);
    const aiResults = fallbackEntries.length
      ? await generateJson(provider, {
          prompt: buildFormattingPrompt(fallbackEntries, style, lang),
          systemInstruction: FORMATTER_SYSTEM_INSTRUCTION,
          schema: provider === AIProvider.GEMINI ? geminiFormattingSchema : undefined,
          apiSettings,
        })
      : [];

    if (fallbackEntries.length && !aiResults.length) {
      throw new Error("AI 未返回有效的引注转换结果。");
    }

    const merged = mergeFormattedResults(fallbackEntries, aiResults);
    const aiByIndex = new Map(merged.map((entry) => [entry.index, entry]));

    return {
      formatted: localFormatted.map(({ usedLocalRules: _u, ...entry }) => {
        if (entry.text) return entry;
        const aiEntry = aiByIndex.get(entry.index);
        if (aiEntry?.text) return aiEntry;
        return {
          ...entry,
          text: basicNormalizeFallback(entry.original),
          source: "fallback" as const,
        };
      }),
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : "AI 辅助请求失败";
    const localCount = localFormatted.filter((e) => e.usedLocalRules).length;
    const missedCount = localFormatted.length - localCount;

    return {
      formatted: localFormatted.map(({ usedLocalRules, ...entry }) =>
        usedLocalRules
          ? entry
          : {
              ...entry,
              text: basicNormalizeFallback(entry.original),
              source: "fallback" as const,
            },
      ),
      aiNotice:
        localCount > 0
          ? `有 ${missedCount} 条文献只调整了标点，请核对。AI 解析失败（${errMsg}）。`
          : `AI 解析失败（${errMsg}）。本次只调整了标点，请核对。`,
    };
  }
};

export const processCitationBatch = async (
  input: string,
  lang: TargetLanguage,
  style: CitationStyle,
  provider: AIProvider,
  apiSettings?: Partial<CustomApiSettings>,
): Promise<BatchProcessResponse> => {
  const lines = splitInputLines(input);
  if (!lines.length) return { items: [] };

  const classified = await classifyCitations(lines, provider, apiSettings);
  const { formatted, aiNotice } = await formatCitations(classified, provider, lang, style, apiSettings);
  const enableRank = apiSettings?.enableRankLookup !== false;

  const items = await Promise.all(
    formatted.map(async (entry) => {
      const shouldLookup = enableRank && shouldLookupPublicationRank(entry.docType, entry.pubName);
      const official = shouldLookup ? await fetchPublicationRank(entry.pubName) : { tags: [], isNegative: false };
      const audit: CitationAuditResult = auditCitation({
        original: entry.original,
        formatted: entry.text,
        docType: entry.docType,
        style,
        source: entry.source,
        aiUncertainFields: entry.aiUncertainFields,
      });
      const warnings = audit.issues.map((issue) => issue.message);

      return {
        text: entry.text,
        level: entry.level,
        pubName: entry.pubName,
        docType: entry.docType,
        docTypeLabel: entry.docTypeLabel,
        source: entry.source,
        warnings,
        audit,
        uncertainFields: audit.uncertainFields,
        rankDetail: {
          tags: official.tags,
          isNegative: official.isNegative || Boolean(entry.level?.includes("风险") || entry.level?.includes("负面")),
        },
      };
    }),
  );

  return { items, aiNotice };
};

export const processCitation = async (
  input: string,
  lang: TargetLanguage,
  style: CitationStyle,
  provider: AIProvider,
): Promise<CitationProcessResult[]> => {
  const { items } = await processCitationBatch(input, lang, style, provider);
  return items;
};
