import { cleanInputLine, detectCitationRule, DOC_TYPES } from './citationRules.js';

export const AUDIT_CATEGORY_LABELS = {
  author: '作者',
  year: '年份',
  page: '页码',
  journal: '刊名与来源',
  italic: '斜体规则',
  punctuation: '标点与格式',
  case_law: '案例与法规',
  uncertainty: '字段不确定',
  fabrication: '疑似补全',
};

const CURRENT_YEAR = new Date().getFullYear();

const stripUrls = (text) => String(text || '').replace(/https?:\/\/\S+/g, ' ');

const hasChinese = (text) => /[\u4e00-\u9fff]/.test(text);

const addIssue = (issues, category, severity, message, suggestion) => {
  if (issues.some((item) => item.category === category && item.message === message)) return;
  issues.push({
    category,
    categoryLabel: AUDIT_CATEGORY_LABELS[category] || category,
    severity,
    message,
    ...(suggestion ? { suggestion } : {}),
  });
};

const addUncertain = (uncertainFields, field, label, reason) => {
  if (uncertainFields.some((item) => item.field === field && item.label === label)) return;
  uncertainFields.push({ field, label, reason });
};

/**
 * Detect whether an AI-generated citation introduced numbers/fields (years, issues, pages, case numbers)
 * that were not present in the original input, guarding against hallucinated bibliographic metadata.
 */
export const detectAiFabrications = (original, formatted) => {
  const findings = [];
  if (!original || !formatted) return findings;

  const origClean = stripUrls(original);
  const fmtClean = stripUrls(formatted);

  // 1. Check 4-digit years (1800 - currentYear + 1)
  const origYears = new Set(origClean.match(/\b(1[89]\d{2}|20\d{2})\b/g) || []);
  const fmtYears = fmtClean.match(/\b(1[89]\d{2}|20\d{2})\b/g) || [];
  const addedYears = [...new Set(fmtYears.filter((y) => !origYears.has(y)))];
  if (addedYears.length) {
    findings.push({
      field: 'year',
      label: '年份',
      message: `输出中出现原文未包含的年份（${addedYears.join('、')}），疑似 AI 自行补全，请核对原文。`,
      suggestion: '删除未经核实的年份或对照原始文献补录。',
    });
  }

  // 2. Check journal issue numbers: 第X期
  const origDigits = new Set(origClean.match(/\d+/g) || []);
  const fmtIssues = [...fmtClean.matchAll(/第(\d+)期/g)].map((m) => m[1]);
  const addedIssues = [...new Set(fmtIssues.filter((n) => !origDigits.has(n) && !origDigits.has(n.padStart(2, '0'))))];
  if (addedIssues.length) {
    findings.push({
      field: 'issue',
      label: '期号',
      message: `输出中新增了原文未出现的期号（第${addedIssues.join('、')}期），疑似 AI 自行补全。`,
      suggestion: '请对照原刊目录核实期号。',
    });
  }

  // 3. Check page numbers: 第X页 / p.X / pp.X
  const fmtPages = [
    ...[...fmtClean.matchAll(/第(\d+)(?:-\d+)?页/g)].map((m) => m[1]),
    ...[...fmtClean.matchAll(/\bpp?\.\s*(\d+)(?:-\d+)?/gi)].map((m) => m[1]),
  ];
  const addedPages = [...new Set(fmtPages.filter((n) => !origDigits.has(n)))];
  if (addedPages.length) {
    findings.push({
      field: 'page',
      label: '页码',
      message: `输出中新增了原文未出现的页码（${addedPages.join('、')}），疑似 AI 自行补全。`,
      suggestion: '引文页码必须由作者对照原文确认，切勿采信猜测值。',
    });
  }

  // 4. Check Chinese publisher introduced when original had none
  const origHasPub = /(出版社|印书馆|书局|书店)/.test(origClean);
  const fmtPubMatch = fmtClean.match(/([^，,。:\s：]+(?:出版社|印书馆|书局|书店))/);
  if (!origHasPub && fmtPubMatch) {
    findings.push({
      field: 'publisher',
      label: '出版社',
      message: `输出中新增了原文未提供的出版机构（${fmtPubMatch[1]}），请核实是否准确。`,
      suggestion: '如无法确认出版机构，应留空待补而非由模型补全。',
    });
  }

  return findings;
};

/**
 * Audit a single legal citation across author, year, page, journal/source, italic rules,
 * punctuation, case/statute conventions, field uncertainty, and AI fabrication checks.
 * @param {{ original?: string; formatted?: string; docType?: string; style?: string; source?: string; aiUncertainFields?: Array<{ field: string; label?: string; reason: string }> }} params
 */
export const auditCitation = ({
  original = '',
  formatted = '',
  docType = DOC_TYPES.UNKNOWN,
  style = 'legal',
  source = 'rules',
  aiUncertainFields = [],
}) => {
  const issues = [];
  const uncertainFields = [];
  const text = String(formatted || '').trim();
  const raw = String(original || '').trim();
  const textNoUrl = stripUrls(text);

  // Merge AI-reported uncertain fields first
  if (Array.isArray(aiUncertainFields)) {
    for (const item of aiUncertainFields) {
      if (item && typeof item.field === 'string' && typeof item.reason === 'string') {
        const label = typeof item.label === 'string' && item.label.trim() ? item.label.trim() : item.field;
        addUncertain(uncertainFields, item.field, label, item.reason.trim());
      }
    }
  }

  // Extract explicit [待补：...] placeholders
  for (const match of text.matchAll(/[\[【]待补[：:]\s*([^\]】]+)[\]】]/g)) {
    const label = match[1].trim();
    addUncertain(uncertainFields, `placeholder:${label}`, label, `原文缺少「${label}」，已保留占位待人工补充`);
  }

  if (source === 'ai') {
    const fabrications = detectAiFabrications(raw, text);
    for (const fab of fabrications) {
      addIssue(issues, 'fabrication', 'error', fab.message, fab.suggestion);
      addUncertain(uncertainFields, fab.field, fab.label, fab.message);
    }
  }

  if (source === 'fallback') {
    addIssue(
      issues,
      'uncertainty',
      'warning',
      '未能匹配确定性规则或 AI 接口不可用，仅执行基础标点清理，请人工核对体例。',
      '请根据《法学引注手册（第二版）》检查字段顺序与标点。',
    );
    addUncertain(uncertainFields, 'format', '完整体例', '未经过完整规则解析，字段结构待核对');
  }

  if (docType === DOC_TYPES.UNKNOWN) {
    addUncertain(uncertainFields, 'docType', '文献类型', '未能高置信度识别文献类型，请人工确认所属体例');
    addIssue(
      issues,
      'uncertainty',
      'warning',
      '文献类型无法确定，可能缺少关键出版或来源字段。',
      '请补充刊名、出版社、案号或网址等来源标识。',
    );
  }

  if (!text) {
    return buildResult(issues, uncertainFields);
  }

  const isAuthoredZh = [
    DOC_TYPES.BOOK,
    DOC_TYPES.JOURNAL_ARTICLE,
    DOC_TYPES.COLLECTION_ARTICLE,
    DOC_TYPES.NEWSPAPER_ARTICLE,
    DOC_TYPES.THESIS,
    DOC_TYPES.CONFERENCE_PAPER,
  ].includes(docType);

  const isEnglish = [
    DOC_TYPES.ENGLISH_BOOK,
    DOC_TYPES.ENGLISH_ARTICLE,
    DOC_TYPES.ENGLISH_CASE,
  ].includes(docType);

  // 1. Author checks
  if (isAuthoredZh && /^《/.test(text)) {
    addIssue(
      issues,
      'author',
      'warning',
      '未检测到作者姓名（以书名号开头），请核对原文是否存在作者或编者。',
      '除无署名文章或法规外，应补齐作者或编者姓名。',
    );
    addUncertain(uncertainFields, 'author', '作者', '原文未提供作者或编者信息');
  }

  if (/^(?:参见|详见)?\s*[\[【(（]([^\]】)）\d\s]{1,6})[\]】)）]/.test(text)) {
    addIssue(
      issues,
      'author',
      'warning',
      '外文作者国籍应使用六角括号〔〕，而非方括号或圆括号。',
      '例如改为「〔德〕」「〔美〕」。',
    );
  }

  if (isAuthoredZh && hasChinese(text)) {
    const authorSegment = text.split(/[：:]/)[0] || '';
    if (authorSegment && !authorSegment.includes('《')) {
      if (/\bet\s+al\.?/i.test(authorSegment)) {
        addIssue(
          issues,
          'author',
          'warning',
          '中文文献作者处不应使用“et al.”，应改为中文“等”。',
          '例如改为「张三、李四等」。',
        );
      }
      if (style === 'legal' && /[,，;；]/.test(authorSegment)) {
        addIssue(
          issues,
          'author',
          'warning',
          '中文多作者之间应使用顿号“、”分隔，而非逗号或分号。',
          '例如改为「申卫星、刘云」。',
        );
      }
    }
  }

  if (isEnglish && /\b[A-Z]\.[A-Z][a-z]+/.test(textNoUrl)) {
    addIssue(
      issues,
      'author',
      'warning',
      '英文人名缩写点号后缺少空格（如 A.Reich）。',
      '缩写点号后应留一个半角空格，如 Charles A. Reich。',
    );
  }

  // 2. Year & Date checks
  const yearRequiredTypes = [
    DOC_TYPES.BOOK,
    DOC_TYPES.JOURNAL_ARTICLE,
    DOC_TYPES.COLLECTION_ARTICLE,
    DOC_TYPES.NEWSPAPER_ARTICLE,
    DOC_TYPES.THESIS,
    DOC_TYPES.ENGLISH_BOOK,
    DOC_TYPES.ENGLISH_ARTICLE,
  ];
  const yearsInText = textNoUrl.match(/(?:^|[^\d])(1[89]\d{2}|20\d{2})(?:[^\d]|$)/g) || [];
  if (yearRequiredTypes.includes(docType) && yearsInText.length === 0) {
    addIssue(
      issues,
      'year',
      'error',
      '缺少出版或发表年份，无法满足法学引注基本要素要求。',
      '请核对原文补充 4 位年份，切勿凭印象估算。',
    );
    addUncertain(uncertainFields, 'year', '出版/发表年份', '未检测到有效 4 位年份');
  }

  for (const m of textNoUrl.matchAll(/(?:^|[^\d])((?:1[0-7]|2[1-9])\d{2})(?:年|年版|\))/g)) {
    const y = Number(m[1]);
    if (y > CURRENT_YEAR + 1 || y < 1800) {
      addIssue(
        issues,
        'year',
        'warning',
        `检测到异常年份「${y}」，请核对是否存在录入错误。`,
      );
    }
  }

  if (/([^\s《》()（）,，]{1,12})[\[【(（](\d{2,4})[\]】)）](?=\d+号)/.test(textNoUrl)) {
    addIssue(
      issues,
      'year',
      'error',
      '规范性文件发文字号中的年份应使用六角括号〔〕。',
      '例如改为「国发〔2007〕19号」。',
    );
  }

  if (docType === DOC_TYPES.NEWSPAPER_ARTICLE && !/\d{4}年\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}/.test(textNoUrl)) {
    addIssue(
      issues,
      'year',
      'warning',
      '报纸文章应标明具体出版年月日（如 2024年10月12日）。',
    );
    addUncertain(uncertainFields, 'date', '报纸出版日期', '缺少完整的年、月、日信息');
  }

  if (docType === DOC_TYPES.JUDICIAL_CASE && /指导案例\d+号/.test(textNoUrl) && !/\(\d{4}年\)|（\d{4}年）/.test(textNoUrl)) {
    addIssue(
      issues,
      'year',
      'warning',
      '指导性案例建议注明发布年份，例如「最高人民法院指导案例24号(2014年)」。',
    );
    addUncertain(uncertainFields, 'year', '指导案例发布年份', '未注明指导性案例发布年份');
  }

  // 3. Page checks
  const isOverviewRef = /序|导论|前言|总序|目录|参见|详见/.test(textNoUrl);
  if (style === 'legal') {
    if (/\[J(?:\s*\/\s*OL)?\]/i.test(raw) && /第\d+-\d+页/.test(textNoUrl)) {
      addIssue(
        issues,
        'page',
        'warning',
        '原文献含期刊起止页码区间；法学脚注援引特定观点时请改为具体引文所在页。',
        '例如将「第3-23页」改为实际引用的「第12页」。',
      );
      addUncertain(uncertainFields, 'locator', '具体引文页码', '原文为文章起止页码区间，未能确定实际引文页');
    } else if (
      [DOC_TYPES.BOOK, DOC_TYPES.JOURNAL_ARTICLE, DOC_TYPES.COLLECTION_ARTICLE, DOC_TYPES.THESIS].includes(docType) &&
      !/第[\d\-—~,，、]+页/.test(textNoUrl) &&
      !isOverviewRef
    ) {
      addIssue(
        issues,
        'page',
        'warning',
        '未检测到具体引文页码（如“第18页”），若非概括性参见请补充定位页。',
      );
      addUncertain(uncertainFields, 'locator', '引文页码', '原文未提供具体引用页码');
    }
  }

  // Inverted page range check (e.g., 第25-18页 or p. 99-90)
  for (const m of textNoUrl.matchAll(/(?:第|\bpp?\.\s*)(\d+)\s*[-—–]\s*(\d+)/gi)) {
    const start = Number(m[1]);
    const end = Number(m[2]);
    if (start > end) {
      addIssue(
        issues,
        'page',
        'error',
        `页码区间起始页（${start}）大于结束页（${end}），请核对页码。`,
      );
    }
  }

  if (isAuthoredZh && hasChinese(textNoUrl) && /\bpp?\.\s*\d+/i.test(textNoUrl)) {
    addIssue(
      issues,
      'page',
      'warning',
      '中文文献页码应写为“第x页”，不宜混用英文“p.”或“pp.”。',
    );
  }

  if (isEnglish && /\bpp\.\s*\d+(?!\s*[-—–]\s*\d+)\b/i.test(textNoUrl)) {
    addIssue(
      issues,
      'page',
      'warning',
      '单页引用应使用“p.”而非复数“pp.”。',
    );
  }

  // 4. Journal & source checks
  if (style === 'legal' && docType === DOC_TYPES.JOURNAL_ARTICLE) {
    if (!/载《[^》]+》/.test(textNoUrl)) {
      addIssue(
        issues,
        'journal',
        'error',
        '中文期刊文章缺少规范的期刊名称标注（应为“载《刊名》”）。',
      );
      addUncertain(uncertainFields, 'journal', '期刊名称', '未能识别规范的《刊名》');
    }
    if (!/第\s*\d+\s*期/.test(textNoUrl)) {
      addIssue(
        issues,
        'journal',
        'warning',
        '中文期刊文章缺少期号（如“2020年第5期”）。',
      );
      addUncertain(uncertainFields, 'issue', '期刊期号', '原文未提供期刊期号');
    }
  }

  if (style === 'legal' && docType === DOC_TYPES.BOOK) {
    if (/(?:北京|上海|天津|重庆|广州|武汉|南京|杭州|成都|西安|长沙|沈阳|长春|厦门|台北)[：:]\s*[^，,]+(?:出版社|印书馆|书局|书店)/.test(textNoUrl)) {
      addIssue(
        issues,
        'journal',
        'warning',
        '《法学引注手册（第二版）》中文图书不标注出版地，请去掉出版社前的城市名。',
      );
    }
    if (/[（(]第?[1一]版[)）]/.test(textNoUrl)) {
      addIssue(
        issues,
        'journal',
        'warning',
        '图书第一版无须注明版次，可直接删除“第1版”。',
      );
    }
  }

  if (docType === DOC_TYPES.THESIS && hasChinese(textNoUrl) && !/博士|硕士/.test(textNoUrl)) {
    addIssue(
      issues,
      'journal',
      'warning',
      '学位论文未注明学位级别，请核对补充“博士”或“硕士”学位论文。',
    );
    addUncertain(uncertainFields, 'degree', '学位级别', '原文未标明博士或硕士学位');
  }

  // 5. Italic rules
  const starCount = (textNoUrl.match(/\*/g) || []).length;
  if (starCount % 2 !== 0) {
    addIssue(
      issues,
      'italic',
      'error',
      '斜体标记 `*` 未成对闭合，导出至 Word 时会导致后续文字格式错乱。',
    );
  }

  if (style === 'legal') {
    if ([DOC_TYPES.ENGLISH_ARTICLE, DOC_TYPES.ENGLISH_BOOK].includes(docType) && !/\*[^*]+\*/.test(textNoUrl)) {
      addIssue(
        issues,
        'italic',
        'error',
        '《法学引注手册》要求英文文章标题与书名使用斜体（`*标题*`）。',
        '请用 `*...*` 标出英文篇名或书名，复制至 Word 时将自动转为斜体。',
      );
    }
    if (hasChinese(textNoUrl) && !isEnglish && docType !== DOC_TYPES.FOREIGN_LANGUAGE && /\*[^*]+\*/.test(textNoUrl)) {
      addIssue(
        issues,
        'italic',
        'warning',
        '中文引注一般不使用斜体，书名与篇名应使用书名号《》。',
      );
    }
  } else if (style === 'social_science') {
    if (docType === DOC_TYPES.ENGLISH_ARTICLE && !/\*[^*]+\*/.test(textNoUrl)) {
      addIssue(
        issues,
        'italic',
        'warning',
        '《中国社会科学》体例要求外文期刊名称使用斜体、文章名使用引号。',
      );
    }
  } else if (style === 'gb7714') {
    if (/\*[^*]+\*/.test(textNoUrl)) {
      addIssue(
        issues,
        'italic',
        'warning',
        'GB/T 7714-2015 顺序编码制一般不使用斜体标记。',
      );
    }
  }

  // 6. Punctuation & Case/Statute rules
  if (style === 'legal' && hasChinese(textNoUrl) && !isEnglish) {
    if (!/[。.!?]$/.test(text)) {
      addIssue(
        issues,
        'punctuation',
        'warning',
        '引注末尾缺少句号“。”。',
      );
    }
    if (/,/.test(textNoUrl) && !/https?:\/\//.test(text) && !/[『「]/.test(textNoUrl)) {
      addIssue(
        issues,
        'punctuation',
        'warning',
        '中文引注中混用了英文半角逗号“,”，应统一为中文全角逗号“，”。',
      );
    }
  }

  if (docType === DOC_TYPES.LEGAL_DOCUMENT && /第[一二三四五六七八九十百千万零〇]+条/.test(textNoUrl)) {
    addIssue(
      issues,
      'case_law',
      'warning',
      '法律条文序数应使用阿拉伯数字（如“第1224条”），而非汉字数字。',
    );
  }

  if (docType === DOC_TYPES.JUDICIAL_CASE) {
    if (/法院[^，,()（）]*?(?:判决书|裁定书|决定书)[，,]\s*[（(]\d{4}[)）]/.test(textNoUrl)) {
      addIssue(
        issues,
        'case_law',
        'error',
        '裁判文书顺序有误，应统一写为“法院名称 + 案号 + 文书类型”。',
        '例如「浙江省高级人民法院(1988)浙法民上字7号民事判决书」。',
      );
    } else if (
      !/指导案例|公报|人民法院案例库/.test(textNoUrl) &&
      !/[（(]\d{4}[)）].*(?:判决书|裁定书|决定书|调解书)/.test(textNoUrl)
    ) {
      addIssue(
        issues,
        'case_law',
        'warning',
        '一般裁判文书请核对是否完整包含“法院名称 + 案号 + 文书类型”。',
      );
      addUncertain(uncertainFields, 'caseInfo', '裁判文书要素', '缺少完整的法院、案号或文书类型信息');
    }
  }

  if (docType === DOC_TYPES.WECHAT_ARTICLE && /https?:\/\/mp\.weixin\.qq\.com\//.test(text)) {
    addIssue(
      issues,
      'punctuation',
      'warning',
      '《法学引注手册（第二版）》规定微信公众号文章默认不再附冗长网页链接。',
    );
  }

  if (/(?:同上注|同前注|同上[，,。]|(?:\bibid\.|\bsupra\b|\bop\.\s*cit\.))/i.test(textNoUrl)) {
    addIssue(
      issues,
      'punctuation',
      'warning',
      '检测到“同上注/同前注/ibid./supra”等缩略引用；如采用完整引注体例，建议保留完整文献信息并注明具体页码。',
    );
  }

  return buildResult(issues, uncertainFields);
};

const buildResult = (issues, uncertainFields) => {
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  return {
    passed: errorCount === 0 && warningCount === 0 && uncertainFields.length === 0,
    errorCount,
    warningCount,
    issues,
    uncertainFields,
  };
};

export const auditRawCitation = (raw, style = 'legal') => {
  const cleaned = cleanInputLine(String(raw || ''));
  const detected = detectCitationRule(cleaned);
  const audit = auditCitation({
    original: cleaned,
    formatted: cleaned,
    docType: detected.docType,
    style,
    source: 'rules',
  });
  return {
    ...detected,
    text: cleaned,
    audit,
    warnings: audit.issues.map((i) => i.message),
    uncertainFields: audit.uncertainFields,
  };
};

export const summarizeAuditBatch = (items = []) => {
  const byCategory = {};
  let totalErrors = 0;
  let totalWarnings = 0;
  let uncertainItems = 0;
  let cleanItems = 0;

  for (const item of items) {
    const audit = item?.audit;
    if (!audit) continue;
    totalErrors += audit.errorCount || 0;
    totalWarnings += audit.warningCount || 0;
    if (audit.uncertainFields?.length) uncertainItems += 1;
    if (audit.passed) cleanItems += 1;

    for (const issue of audit.issues || []) {
      byCategory[issue.category] = (byCategory[issue.category] || 0) + 1;
    }
  }

  return {
    total: items.length,
    cleanItems,
    issueItems: items.length - cleanItems,
    totalErrors,
    totalWarnings,
    uncertainItems,
    byCategory,
  };
};

export const formatAuditReportMarkdown = (items = []) => {
  const summary = summarizeAuditBatch(items);
  const lines = [
    '# 法学论文引注审计报告',
    '',
    `- 审计总数：${summary.total} 条`,
    `- 规范通过：${summary.cleanItems} 条`,
    `- 存在问题或待确认字段：${summary.issueItems} 条（错误 ${summary.totalErrors} 处，提示 ${summary.totalWarnings} 处，含不确定字段 ${summary.uncertainItems} 条）`,
    '',
  ];

  const categoryEntries = Object.entries(summary.byCategory);
  if (categoryEntries.length) {
    lines.push('## 问题分布', '');
    for (const [cat, count] of categoryEntries.sort((a, b) => b[1] - a[1])) {
      lines.push(`- ${AUDIT_CATEGORY_LABELS[cat] || cat}：${count} 处`);
    }
    lines.push('');
  }

  lines.push('## 逐条审计明细', '');
  items.forEach((item, index) => {
    const prefix = item.footnoteNumber ? `注 ${item.footnoteNumber}` : `第 ${index + 1} 条`;
    const audit = item.audit;
    const status = audit?.passed ? '通过' : `需核对（错误 ${audit?.errorCount || 0} / 提示 ${audit?.warningCount || 0}）`;
    lines.push(`### ${prefix} · ${status}`, '');
    lines.push(`- 转换结果：${item.formatted}`);
    if (item.original && item.original !== item.formatted) {
      lines.push(`- 原始文本：${item.original}`);
    }
    if (audit?.issues?.length) {
      for (const issue of audit.issues) {
        const level = issue.severity === 'error' ? '错误' : '提示';
        lines.push(`- [${level}·${issue.categoryLabel}] ${issue.message}${issue.suggestion ? `（建议：${issue.suggestion}）` : ''}`);
      }
    }
    if (audit?.uncertainFields?.length) {
      const fields = audit.uncertainFields.map((f) => `${f.label}（${f.reason}）`).join('；');
      lines.push(`- [不确定字段] ${fields}`);
    }
    lines.push('');
  });

  return lines.join('\n');
};
