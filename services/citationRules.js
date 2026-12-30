export const DOC_TYPES = {
  BOOK: "book",
  JOURNAL_ARTICLE: "journal_article",
  COLLECTION_ARTICLE: "collection_article",
  NEWSPAPER_ARTICLE: "newspaper_article",
  WEB_ARTICLE: "web_article",
  WECHAT_ARTICLE: "wechat_article",
  CONFERENCE_PAPER: "conference_paper",
  THESIS: "thesis",
  LEGAL_DOCUMENT: "legal_document",
  OFFICIAL_DOCUMENT: "official_document",
  JUDICIAL_CASE: "judicial_case",
  ENGLISH_BOOK: "english_book",
  ENGLISH_ARTICLE: "english_article",
  ENGLISH_CASE: "english_case",
  JAPANESE_BOOK: "japanese_book",
  JAPANESE_ARTICLE: "japanese_article",
  FOREIGN_LANGUAGE: "foreign_language",
  UNKNOWN: "unknown",
};

export const DOC_TYPE_LABELS = {
  [DOC_TYPES.BOOK]: "图书",
  [DOC_TYPES.JOURNAL_ARTICLE]: "期刊文章",
  [DOC_TYPES.COLLECTION_ARTICLE]: "文集/集刊",
  [DOC_TYPES.NEWSPAPER_ARTICLE]: "报纸文章",
  [DOC_TYPES.WEB_ARTICLE]: "网络文献",
  [DOC_TYPES.WECHAT_ARTICLE]: "微信公众号",
  [DOC_TYPES.CONFERENCE_PAPER]: "会议论文",
  [DOC_TYPES.THESIS]: "学位论文",
  [DOC_TYPES.LEGAL_DOCUMENT]: "法律法规",
  [DOC_TYPES.OFFICIAL_DOCUMENT]: "规范性/官方文件",
  [DOC_TYPES.JUDICIAL_CASE]: "司法案例",
  [DOC_TYPES.ENGLISH_BOOK]: "英文图书",
  [DOC_TYPES.ENGLISH_ARTICLE]: "英文文章",
  [DOC_TYPES.ENGLISH_CASE]: "英美案例",
  [DOC_TYPES.JAPANESE_BOOK]: "日文图书",
  [DOC_TYPES.JAPANESE_ARTICLE]: "日文文章",
  [DOC_TYPES.FOREIGN_LANGUAGE]: "外文文献",
  [DOC_TYPES.UNKNOWN]: "待判定",
};

const mapOutsideUrls = (text, formatter) =>
  text
    .split(/(https?:\/\/\S+)/g)
    .map((segment) => (segment.startsWith("http://") || segment.startsWith("https://") ? segment : formatter(segment)))
    .join("");

const ensureTrailingPeriod = (text, punctuation) => {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  if (/[。.!?]$/.test(trimmed)) return trimmed;
  return `${trimmed}${punctuation}`;
};

const normalizeNationalityBrackets = (text) =>
  text.replace(
    /^((?:参见|详见)?\s*)[\[【(（]([^\]】)）\d\s]{1,6})[\]】)）]\s*/,
    "$1〔$2〕",
  );

export const normalizeZhPunctuation = (text) => {
  const normalized = mapOutsideUrls(normalizeNationalityBrackets(text), (segment) =>
    segment
      .replace(/\s*·\s*/g, "·")
      .replace(/\s*([，。；：])\s*/g, "$1")
      .replace(/,/g, "，")
      .replace(/\s*,\s*/g, "，")
      .replace(/\s*:\s*(?=《|“|「|『)/g, "：")
      .replace(/(\d)\s+年/g, "$1年")
      .replace(/年\s+(\d)/g, "年$1")
      .replace(/年\s+第/g, "年第")
      .replace(/(\d)\s+月/g, "$1月")
      .replace(/月\s+(\d)/g, "月$1")
      .replace(/(\d)\s+日/g, "$1日")
      .replace(/第\s+(\d+)/g, "第$1")
      .replace(/(\d)\s+期/g, "$1期")
      .replace(/(\d)\s+号/g, "$1号")
      .replace(/(\d)\s+页/g, "$1页")
      .replace(/GB\/T\s+/g, "GB/T ")
      .replace(/\(\s*/g, "(")
      .replace(/\s*\)/g, ")")
      .replace(/\s{2,}/g, " ")
      .trim(),
  );

  return ensureTrailingPeriod(normalized, "。");
};

const normalizeDocumentNumberBrackets = (text) =>
  text.replace(/([^\s《》()（）,，]{1,12})[\[【(（](\d{2,4})[\]】)）](?=\d+号)/g, "$1〔$2〕");

export const normalizeEnglishSpacing = (text) =>
  ensureTrailingPeriod(
    text
      .replace(/\s+/g, " ")
      .replace(/\s*,\s*/g, ", ")
      .replace(/\s*\(\s*/g, " (")
      .replace(/\s*\)\s*/g, ") ")
      .replace(/\)\s+\./g, ").")
      .replace(/\s+\./g, ".")
      .replace(/, \)/g, ")")
      .replace(/\s{2,}/g, " ")
      .trim(),
    ".",
  );

const normalizeEnglishAuthor = (author) =>
  author
    .replace(/\s+/g, " ")
    .replace(/([A-Z])\.([A-Z][a-z])/g, "$1. $2")
    .replace(/([A-Za-z]),([A-Z])/g, "$1, $2")
    .replace(/\s*,\s*/g, ", ")
    .trim();

const formatZhAuthorList = (rawAuthor) => {
  const cleaned = normalizeNationalityBrackets(rawAuthor.trim());
  if (!/[一-龯]/.test(cleaned)) return cleaned;
  return cleaned
    .replace(/\s*[,，;；]\s*/g, "、")
    .replace(/\s+et\s+al\.?/gi, "等")
    .replace(/\s*·\s*/g, "·")
    .replace(/([\u4e00-\u9fa5])\s+([\u4e00-\u9fa5])/g, "$1、$2");
};

const formatGbZhAuthorList = (rawAuthor) =>
  rawAuthor
    .replace(/^((?:参见|详见)\s*)/, "")
    .replace(/〔([^〕]+)〕/g, "[$1]")
    .split(/[、,，;；]\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(", ");

const normalizePageRange = (pages) =>
  pages
    .trim()
    .replace(/^第/, "")
    .replace(/页$/, "")
    .replace(/[—–~～]/g, "-")
    .trim();

const extractQuotedContainer = (text) => {
  const match = text.match(/载《([^》]+)》/);
  if (match?.[1]) return match[1].trim();
  const gbJournal = text.match(/\[J(?:\s*\/\s*OL)?\][.。]?\s*([^,，.。]+?)\s*[,，]\s*\d{4}/i);
  if (gbJournal?.[1]) return gbJournal[1].trim();
  const gbPaper = text.match(/\[N\][.。]?\s*([^,，.。]+?)\s*[,，]\s*\d{4}/i);
  return gbPaper?.[1]?.trim() || "";
};

const extractEnglishJournal = (text) => {
  const gbMatch = normalizeEnglishSpacing(text).match(/\[J\]\.?\s*(?<journal>.+?),\s*\d{4},\s*\d+/i);
  if (gbMatch?.groups?.journal) return gbMatch.groups.journal.trim();

  const legalMatch = normalizeEnglishSpacing(text).match(/,\s*\d+(?:\(\d+\))?\s+(?<journal>[A-Z][A-Za-z.&' -]+?)\s+\d+(?:,\s*\d+(?:-\d+)?)?\s*\(\d{4}\)/);
  return legalMatch?.groups?.journal?.trim() || "";
};

const extractPublisher = (text) => {
  const match = text.match(/([^，,。:\s：]+(?:出版社|印书馆|书局|书店))/);
  return match?.[1]?.trim() || "";
};

const extractWebsiteName = (text) => {
  const match = text.match(/载([^，,0-9]+?)(?:\d{4}年|\d{1,2}月|https?:\/\/)/);
  return match?.[1]?.trim() || "";
};

const extractWechatAccount = (text) => {
  const match = text.match(/(?:微信公众(?:号)?[“"]?)([^”"，,]+)(?:[”"])?/);
  return match?.[1]?.trim() || "";
};

const extractInstitution = (text) => {
  const match = text.match(/([^，,.。:：\s]+大学)\d{4}年(?:博士|硕士)?学位论文/);
  if (match?.[1]) return match[1].trim();
  const gbThesis = text.match(/\[D\][.。]?\s*(?:[^:：,，]+[:：]\s*)?([^,，:：.。]+(?:大学|学院|研究院|研究所))/i);
  return gbThesis?.[1]?.trim() || "";
};

const isOfficialDocumentText = (text) =>
  /国发[\[〔【(（]\d{2,4}[\]〕】)）]|法释[\[〔【(（]\d{2,4}[\]〕】)）]|法发[\[〔【(（]\d{2,4}[\]〕】)）]|GB\/T|已废止|审议稿|讨论稿/.test(text) ||
  /《[^》]*(?:通知|决定|意见|报告|白皮书|批复|说明|草案)[^》]*》/.test(text) ||
  /^(?:[^：:]{1,40}[：:])?《[^》]+》[，,]?\d{4}年\d{1,2}月\d{1,2}日发布/.test(text);

export const cleanInputLine = (line) =>
  line
    .replace(/^〔\d+〕\s*/, "")
    .replace(/^\[\d+\]\s*/, "")
    .replace(/^【\d+】\s*/, "")
    .replace(/^\(\d+\)\s*/, "")
    .replace(/^（\d+）\s*/, "")
    .replace(/^[①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳]\s*/, "")
    .replace(/^\d+[.、)\]]\s*/, "")
    .trim();

export const splitInputLines = (input) =>
  input
    .split(/\r?\n/)
    .map(cleanInputLine)
    .filter(Boolean);

export const detectLanguage = (text) => {
  if (/[ぁ-ゟ゠-ヿ]/.test(text) || /[一-龯]+.*[『「』」]/.test(text)) return "ja";
  if (/[А-Яа-яЁё]/.test(text)) return "ru";
  if (/[À-ÿ]/.test(text) && !/[一-龯]/.test(text)) return "fr";
  if (/[A-Za-z]/.test(text) && !/[一-龯]/.test(text)) return "en";
  if (/[一-龯]/.test(text)) return "zh";
  return "other";
};

// Parse CNKI / GB/T 7714 Chinese structured citations
const parseCnkiJournal = (text) => {
  if (!/[一-龯]/.test(text) || !/\[J(?:\s*\/\s*OL)?\]/i.test(text)) return null;
  const match = text.match(
    /^(?<prefix>(?:参见|详见)\s*)?(?<author>[^.。]+?)\s*[.。]\s*(?<title>[^[\]]+?)\s*\[J(?:\s*\/\s*OL)?\][.。]?\s*(?<journal>[^,，.。]+?)\s*[,，]\s*(?<year>\d{4})\s*(?:[,，]\s*(?<vol>\d+)?\s*)?\(\s*0*(?<issue>[A-Za-z0-9-]+)\s*\)(?:\s*[:：]\s*(?<pages>[\d\-—–~]+))?/i,
  );
  if (!match?.groups) return null;
  return {
    prefix: match.groups.prefix ? match.groups.prefix.trim() : "",
    author: formatZhAuthorList(match.groups.author),
    rawAuthor: match.groups.author.trim(),
    title: match.groups.title.trim().replace(/^《|》$/g, ""),
    journal: match.groups.journal.trim().replace(/^《|》$/g, ""),
    year: match.groups.year,
    vol: match.groups.vol || "",
    issue: match.groups.issue,
    pages: match.groups.pages ? normalizePageRange(match.groups.pages) : "",
  };
};

const parseCnkiBook = (text) => {
  if (!/[一-龯]/.test(text) || !/\[M(?:\s*\/\s*OL)?\]/i.test(text)) return null;
  const match = text.match(
    /^(?<prefix>(?:参见|详见)\s*)?(?<author>[^.。]+?)\s*[.。]\s*(?<title>[^[\]]+?)\s*\[M(?:\s*\/\s*OL)?\][.。]?\s*(?<rest>.+)$/i,
  );
  if (!match?.groups) return null;

  const rest = match.groups.rest.trim();
  const yearMatch = rest.match(/(?<publisher>[^:：,，.。]+(?:出版社|印书馆|书局|书店|出版公司))\s*[,，]\s*(?<year>\d{4})(?:\s*[:：]\s*(?<pages>[\d\-—–~]+))?/);
  if (!yearMatch?.groups) return null;

  const beforePub = rest.slice(0, yearMatch.index).trim();
  const editionMatch = beforePub.match(/(?:第?\s*(?<ed>\d+)\s*版)/);
  const translatorMatch = beforePub.match(/(?<trans>[^.。,，:：]+?)\s*[,，]?\s*译/);

  let translator = "";
  if (translatorMatch?.groups?.trans) {
    translator = `${formatZhAuthorList(translatorMatch.groups.trans)}译`;
  }

  return {
    prefix: match.groups.prefix ? match.groups.prefix.trim() : "",
    author: formatZhAuthorList(match.groups.author),
    rawAuthor: match.groups.author.trim(),
    title: match.groups.title.trim().replace(/^《|》$/g, ""),
    edition: editionMatch?.groups?.ed && editionMatch.groups.ed !== "1" ? `第${editionMatch.groups.ed}版` : "",
    translator,
    publisher: yearMatch.groups.publisher.trim(),
    year: yearMatch.groups.year,
    pages: yearMatch.groups.pages ? normalizePageRange(yearMatch.groups.pages) : "",
  };
};

const parseCnkiThesis = (text) => {
  if (!/[一-龯]/.test(text) || !/\[D\]/i.test(text)) return null;
  const match = text.match(
    /^(?<prefix>(?:参见|详见)\s*)?(?<author>[^.。]+?)\s*[.。]\s*(?<title>[^[\]]+?)\s*\[D\][.。]?\s*(?:[^:：,，]+[:：]\s*)?(?<school>[^,，:：.。]+?)\s*[,，]\s*(?<year>\d{4})(?:\s*[:：]\s*(?<pages>[\d\-—–~]+))?/i,
  );
  if (!match?.groups) return null;
  const rawSchool = match.groups.school.trim();
  const degreeMatch = rawSchool.match(/^(?<inst>.+?)(?<deg>博士|硕士)(?:学位)?论文$/);
  return {
    prefix: match.groups.prefix ? match.groups.prefix.trim() : "",
    author: formatZhAuthorList(match.groups.author),
    title: match.groups.title.trim().replace(/^《|》$/g, ""),
    school: degreeMatch?.groups?.inst ? degreeMatch.groups.inst.trim() : rawSchool,
    degree: degreeMatch?.groups?.deg ? `${degreeMatch.groups.deg}学位论文` : "学位论文",
    year: match.groups.year,
    pages: match.groups.pages ? normalizePageRange(match.groups.pages) : "",
  };
};

const parseCnkiNewspaper = (text) => {
  if (!/[一-龯]/.test(text) || !/\[N\]/i.test(text)) return null;
  const match = text.match(
    /^(?<prefix>(?:参见|详见)\s*)?(?<author>[^.。]+?)\s*[.。]\s*(?<title>[^[\]]+?)\s*\[N\][.。]?\s*(?<paper>[^,，.。]+?)\s*[,，]\s*(?<year>\d{4})[-/.年](?<month>\d{1,2})[-/.月](?<day>\d{1,2})日?(?:\s*\(\s*0*(?<board>[A-Za-z0-9]+)\s*\))?/i,
  );
  if (!match?.groups) return null;
  const boardRaw = match.groups.board || "";
  const boardText = boardRaw ? (/^\d+$/.test(boardRaw) ? `第${Number(boardRaw)}版` : `第${boardRaw}版`) : "";
  return {
    prefix: match.groups.prefix ? match.groups.prefix.trim() : "",
    author: formatZhAuthorList(match.groups.author),
    title: match.groups.title.trim().replace(/^《|》$/g, ""),
    paper: match.groups.paper.trim().replace(/^《|》$/g, ""),
    year: match.groups.year,
    month: String(Number(match.groups.month)),
    day: String(Number(match.groups.day)),
    board: boardText,
  };
};

const parseCnkiCollection = (text) => {
  if (!/[一-龯]/.test(text) || !/\[(?:C|A)\]\s*\/\//i.test(text)) return null;
  const match = text.match(
    /^(?<prefix>(?:参见|详见)\s*)?(?<author>[^.。]+?)\s*[.。]\s*(?<title>[^[\]]+?)\s*\[(?:C|A)\]\s*\/\/\s*(?<editor>[^.。:：]+?)\s*[.。]\s*(?<collection>[^.。:：]+?)(?:\s*[:：]\s*第?(?<vol>\d+)(?<unit>卷|辑))?\s*[.。]\s*(?:[^:：,，]+[:：]\s*)?(?<publisher>[^,，:：.。]+(?:出版社|印书馆|书局|书店))\s*[,，]\s*(?<year>\d{4})(?:\s*[:：]\s*(?<pages>[\d\-—–~]+))?/i,
  );
  if (!match?.groups) return null;
  const editorClean = formatZhAuthorList(match.groups.editor.replace(/主编$/, ""));
  return {
    prefix: match.groups.prefix ? match.groups.prefix.trim() : "",
    author: formatZhAuthorList(match.groups.author),
    title: match.groups.title.trim().replace(/^《|》$/g, ""),
    editor: editorClean,
    collection: match.groups.collection.trim().replace(/^《|》$/g, ""),
    volText: match.groups.vol ? `第${match.groups.vol}${match.groups.unit || "卷"}` : "",
    publisher: match.groups.publisher.trim(),
    year: match.groups.year,
    pages: match.groups.pages ? normalizePageRange(match.groups.pages) : "",
  };
};

export const detectCitationRule = (raw) => {
  const text = cleanInputLine(raw);
  const language = detectLanguage(text);

  const makeResult = (docType, confidence, reason, pubName = "") => ({
    original: text,
    language,
    docType,
    docTypeLabel: DOC_TYPE_LABELS[docType],
    confidence,
    reason,
    pubName,
  });

  if (
    /指导案例|人民法院案例库|诉(?!讼法).+案|载《最高人民法院公报》/.test(text) ||
    /.+法院[^，,。]*?(?:判决书|裁定书|决定书|裁判书)/.test(text)
  ) {
    return makeResult(DOC_TYPES.JUDICIAL_CASE, "high", "命中案例/裁判文书显性线索", "");
  }

  if (
    language === "en" &&
    !/https?:\/\//i.test(text) &&
    /[A-Za-z].{0,80}\bv\.\s*[A-Z]/.test(text)
  ) {
    return makeResult(DOC_TYPES.ENGLISH_CASE, "high", "命中英美案例 v. 线索", "");
  }

  if (/博士学位论文|硕士学位论文|学位论文|\[D\]|dissertation|thesis/i.test(text)) {
    return makeResult(DOC_TYPES.THESIS, "high", "命中学位论文显性线索", extractInstitution(text));
  }

  if (/会议论文|研讨会|论坛|年会论文|于北京|于上海|于广州/.test(text)) {
    return makeResult(DOC_TYPES.CONFERENCE_PAPER, "high", "命中会议论文显性线索", "");
  }

  if (/微信公众(?:号)?|公众号/.test(text)) {
    return makeResult(DOC_TYPES.WECHAT_ARTICLE, "high", "命中微信公众号显性线索", extractWechatAccount(text));
  }

  if (isOfficialDocumentText(text)) {
    return makeResult(DOC_TYPES.OFFICIAL_DOCUMENT, "high", "命中规范性/官方文件显性线索", "");
  }

  if ((/https?:\/\/|网址|访问。?$|访问$/.test(text)) && !/\[J(?:\s*\/\s*OL)?\]/i.test(text)) {
    return makeResult(DOC_TYPES.WEB_ARTICLE, "high", "命中 URL 或访问日期线索", extractWebsiteName(text));
  }

  if (
    /《.+?》(?:[（(][^()（）]*[)）])?第\d+条/.test(text) ||
    (/法律|条例|办法|规定|民法典|刑法|诉讼法/.test(text) && /第\d+条/.test(text))
  ) {
    return makeResult(DOC_TYPES.LEGAL_DOCUMENT, "high", "命中法律文件与条文线索", "");
  }

  if (/载《.+》\d{4}年\d{1,2}月\d{1,2}日，?第?\d*版?/.test(text) || parseCnkiNewspaper(text)) {
    return makeResult(DOC_TYPES.NEWSPAPER_ARTICLE, "high", "命中报纸文章格式", extractQuotedContainer(text));
  }

  if (
    /载.+主编：《.+》/.test(text) ||
    /载《.+》第\d+(?:卷|辑)/.test(text) ||
    (/论丛/.test(text) && /载/.test(text)) ||
    parseCnkiCollection(text)
  ) {
    return makeResult(DOC_TYPES.COLLECTION_ARTICLE, "high", "命中文集/集刊析出文献格式", extractQuotedContainer(text));
  }

  if (/载《.+》\d{4}年\s*第\s*\d+\s*期/.test(text) || parseCnkiJournal(text)) {
    return makeResult(DOC_TYPES.JOURNAL_ARTICLE, "high", "命中中文期刊文章格式", extractQuotedContainer(text));
  }

  if (/(?:出版社|印书馆|书局|书店)\d{4}年版/.test(text) || /《.+》\((第?\d+版|第\d+版)\)/.test(text) || parseCnkiBook(text)) {
    return makeResult(DOC_TYPES.BOOK, "high", "命中中文图书格式", extractPublisher(text));
  }

  if (language === "ja" && /「.+」/.test(text)) {
    return makeResult(DOC_TYPES.JAPANESE_ARTICLE, "high", "命中日文文章标题符号", "");
  }

  if (language === "ja" && /『.+』/.test(text)) {
    return makeResult(DOC_TYPES.JAPANESE_BOOK, "high", "命中日文图书书名号", "");
  }

  if (language === "en" && /,\s*\d+(?:\(\d+\))?\s+[A-Z][A-Za-z.&' -]+?\s+\d+(?:,\s*\d+(?:-\d+)?)?\s*\(\d{4}\)/.test(normalizeEnglishSpacing(text))) {
    return makeResult(DOC_TYPES.ENGLISH_ARTICLE, "high", "命中英文学术期刊卷页格式", extractEnglishJournal(text));
  }

  if (language === "en" && /\[J\]\.?\s*.+?,\s*\d{4},\s*\d+\s*(?:\(\d+\))?\s*:\s*\d+/i.test(normalizeEnglishSpacing(text))) {
    return makeResult(DOC_TYPES.ENGLISH_ARTICLE, "high", "命中英文 GB/T 期刊格式", extractEnglishJournal(text));
  }

  if (language === "en" && /(Press|Publishing|University Press|Pub\.)[, ]+\d{4}/i.test(text)) {
    return makeResult(DOC_TYPES.ENGLISH_BOOK, "medium", "命中英文图书出版信息", "");
  }

  if (language !== "zh" && language !== "en" && language !== "ja") {
    return makeResult(DOC_TYPES.FOREIGN_LANGUAGE, "medium", "识别为其他外文文献", "");
  }

  return makeResult(DOC_TYPES.UNKNOWN, "low", "未命中显性线索，需模型补判", "");
};

const formatChineseBook = (text) => {
  const cnki = parseCnkiBook(text);
  if (cnki) {
    const edPart = cnki.edition ? `(${cnki.edition})` : "";
    const transPart = cnki.translator ? `${cnki.translator}，` : "";
    const pagePart = cnki.pages ? `，第${cnki.pages}页` : "";
    return normalizeZhPunctuation(`${cnki.prefix}${cnki.author}：《${cnki.title}》${edPart}，${transPart}${cnki.publisher}${cnki.year}年版${pagePart}`);
  }

  const match = text.match(/^(?<author>.+?)[：:](?<title>《.+?》(?:\([^)]*版\))?)[，,]?(?<rest>.+)$/);
  if (!match?.groups?.author || !/(?:出版社|印书馆|书局|书店)\d{4}年版/.test(match.groups.rest)) return null;
  return normalizeZhPunctuation(`${match.groups.author}：${match.groups.title}，${match.groups.rest}`);
};

const formatChineseJournal = (text) => {
  const cnki = parseCnkiJournal(text);
  if (cnki) {
    const pagePart = cnki.pages ? `，第${cnki.pages}页` : "";
    return normalizeZhPunctuation(`${cnki.prefix}${cnki.author}：《${cnki.title}》，载《${cnki.journal}》${cnki.year}年第${cnki.issue}期${pagePart}`);
  }

  const match = text.match(/^(?<author>.+?)[：:](?<title>《.+?》)[，,]?载《(?<container>[^》]+)》(?<rest>.+)$/);
  if (match?.groups?.author && /\d{4}年\s*第\s*\d+\s*期/.test(match.groups.rest)) {
    return normalizeZhPunctuation(`${match.groups.author}：${match.groups.title}，载《${match.groups.container}》${match.groups.rest}`);
  }

  const noAuthorMatch = text.match(/^《?(?<title>[^《》：:，,]+)》[，,]?载《(?<container>[^》]+)》(?<rest>.+)$/);
  if (noAuthorMatch?.groups?.title && /\d{4}年\s*第\s*\d+\s*期/.test(noAuthorMatch.groups.rest)) {
    return normalizeZhPunctuation(`《${noAuthorMatch.groups.title}》，载《${noAuthorMatch.groups.container}》${noAuthorMatch.groups.rest}`);
  }

  return null;
};

const formatCollectionArticle = (text) => {
  const cnki = parseCnkiCollection(text);
  if (cnki) {
    const pagePart = cnki.pages ? `，第${cnki.pages}页` : "";
    return normalizeZhPunctuation(
      `${cnki.prefix}${cnki.author}：《${cnki.title}》，载${cnki.editor}主编：《${cnki.collection}》${cnki.volText}，${cnki.publisher}${cnki.year}年版${pagePart}`,
    );
  }

  const match = text.match(/^(?<author>.+?)[：:](?<title>《.+?》)[，,]?载(?<container>.+)$/);
  if (!match?.groups?.author || !(/主编：《/.test(match.groups.container) || /第\d+卷/.test(match.groups.container) || /第\d+辑/.test(match.groups.container))) {
    return null;
  }
  return normalizeZhPunctuation(`${match.groups.author}：${match.groups.title}，载${match.groups.container}`);
};

const formatNewspaperArticle = (text) => {
  const cnki = parseCnkiNewspaper(text);
  if (cnki) {
    const boardPart = cnki.board ? `，${cnki.board}` : "";
    return normalizeZhPunctuation(`${cnki.prefix}${cnki.author}：《${cnki.title}》，载《${cnki.paper}》${cnki.year}年${cnki.month}月${cnki.day}日${boardPart}`);
  }

  const match = text.match(/^(?<author>.+?)[：:](?<title>《.+?》)[，,]?载《(?<paper>[^》]+)》(?<date>\d{4}年\d{1,2}月\d{1,2}日)[，,]?(?<rest>第?\d+版.*)?$/);
  if (!match?.groups?.author) return null;
  const rest = match.groups.rest ? `，${match.groups.rest}` : "";
  return normalizeZhPunctuation(`${match.groups.author}：${match.groups.title}，载《${match.groups.paper}》${match.groups.date}${rest}`);
};

const formatWebArticle = (text) => {
  if (/微信公众(?:号)?|公众号/.test(text)) return null;
  if (!/https?:\/\/|访问/.test(text)) return null;

  const authored = text.match(/^(?<author>.+?)[：:](?<title>《.+?》)[，,]?载(?<rest>.+)$/);
  if (authored?.groups?.author) {
    return normalizeZhPunctuation(`${authored.groups.author}：${authored.groups.title}，载${authored.groups.rest}`);
  }

  return normalizeZhPunctuation(text);
};

const formatWechatArticle = (text) => {
  if (!/微信公众(?:号)?|公众号/.test(text)) return null;
  const stripped = text.replace(/[，,]?\s*https?:\/\/mp\.weixin\.qq\.com\/\S+/g, "");
  const authored = stripped.match(/^(?<author>.+?)[：:](?<title>《.+?》)[，,]?载(?<rest>.+)$/);
  if (authored?.groups?.author) {
    return normalizeZhPunctuation(`${authored.groups.author}：${authored.groups.title}，载${authored.groups.rest}`);
  }
  return normalizeZhPunctuation(stripped);
};

const formatConferencePaper = (text) => {
  if (!/会议论文|研讨会|论坛|年会论文/.test(text)) return null;
  return normalizeZhPunctuation(text.replace(/([?？])(，|。)/g, "$1"));
};

const formatThesis = (text) => {
  const cnki = parseCnkiThesis(text);
  if (cnki) {
    const pagePart = cnki.pages ? `，第${cnki.pages}页` : "";
    return normalizeZhPunctuation(`${cnki.prefix}${cnki.author}：《${cnki.title}》，${cnki.school}${cnki.year}年${cnki.degree}${pagePart}`);
  }
  if (!/博士学位论文|硕士学位论文|学位论文/.test(text)) return null;
  return normalizeZhPunctuation(text);
};

const formatLegalDocument = (text) => {
  if (!/《.+?》(?:[（(][^()（）]*[)）])?第\d+条/.test(text)) return null;
  return normalizeZhPunctuation(normalizeDocumentNumberBrackets(text));
};

const formatOfficialDocument = (text) => {
  if (!isOfficialDocumentText(text) && !/会议通过|〔\d{2,4}〕|\[\d{2,4}\]/.test(text)) {
    return null;
  }
  return normalizeZhPunctuation(normalizeDocumentNumberBrackets(text));
};

const formatJudicialCase = (text) => {
  if (
    !/诉(?!讼法).+案|指导案例|人民法院案例库|载《最高人民法院公报》/.test(text) &&
    !/.+法院[^，,。]*?(?:判决书|裁定书|决定书|裁判书)/.test(text)
  ) {
    return null;
  }
  if (/载《最高人民法院公报》\d{4}年第\d+期/.test(text)) {
    return normalizeZhPunctuation(text);
  }
  if (/人民法院案例库\s*\d{4}-\d{2}-\d-\d{3}-\d{3}/.test(text)) {
    return normalizeZhPunctuation(text.replace(/人民法院案例库\s+/, "人民法院案例库"));
  }
  if (/指导案例\d+号\(\d{4}年\)/.test(text)) {
    return normalizeZhPunctuation(text);
  }
  const reordered = text.replace(
    /^(?<caseName>.+?案)[，,](?<court>.+?法院)(?<docType>[^，,()（）]*?(?:判决书|裁定书|决定书))[，,]\s*(?<caseNo>[（(]\d{4}[)）][^，,。]+)[。.]?$/u,
    "$<caseName>，$<court>$<caseNo>$<docType>",
  );
  return normalizeZhPunctuation(normalizeDocumentNumberBrackets(reordered));
};

const formatEnglishArticle = (text, style = "legal") => {
  const normalized = normalizeEnglishSpacing(text).replace(/\*([^*]+)\*/g, "$1");
  const match = normalized.match(/^(?<author>.+?), (?<title>.+?), (?<volume>\d+(?:\(\d+\))?) (?<journal>.+?) (?<page>\d+)(?<pin>, \d+(?:-\d+)?)? \((?<year>\d{4})\)\.?$/);
  if (match?.groups?.author) {
    const pin = match.groups.pin || "";
    const author = normalizeEnglishAuthor(match.groups.author);
    const title = match.groups.title.trim().replace(/^["“]|["”]$/g, "");
    const journal = match.groups.journal.trim();
    if (style === "social_science") {
      const pinPages = pin ? pin.replace(/^,\s*/, "") : match.groups.page;
      const pageLabel = pinPages.includes("-") ? "pp." : "p.";
      return `${author}, "${title}," *${journal}*, vol. ${match.groups.volume}, ${match.groups.year}, ${pageLabel} ${pinPages}.`;
    }
    if (style === "gb7714") {
      const pages = pin ? `${match.groups.page}-${pin.replace(/^,\s*/, "")}` : match.groups.page;
      return `${author}. ${title}[J]. ${journal}, ${match.groups.year}, ${match.groups.volume}: ${pages}.`;
    }
    return `${author}, *${title}*, ${match.groups.volume} ${journal} ${match.groups.page}${pin} (${match.groups.year}).`;
  }

  const gbMatch = normalized.match(/^(?<before>.+?)\[J\]\.?\s*(?<journal>.+?),\s*(?<year>\d{4}),\s*(?<volume>\d+)\s*(?<issue>\(\d+\))?\s*:\s*(?<pages>\d+(?:-\d+)?)\.?$/i);
  if (!gbMatch?.groups?.before) return null;

  const before = gbMatch.groups.before.trim();
  const etAlSplit = before.match(/^(?<author>.+?\bet al\.)\s*(?<title>.+)$/i);
  const dotSplit = !etAlSplit ? before.match(/^(?<author>[^.]+)\.\s*(?<title>.+)$/) : null;
  const splitGroups = etAlSplit?.groups || dotSplit?.groups;
  if (!splitGroups?.author || !splitGroups.title) return null;

  const author = normalizeEnglishAuthor(splitGroups.author);
  const title = splitGroups.title.trim();
  const journal = gbMatch.groups.journal.trim();
  const issue = gbMatch.groups.issue || "";

  if (style === "gb7714") {
    return `${author.replace(/et al\.$/, "et al")}. ${title}[J]. ${journal}, ${gbMatch.groups.year}, ${gbMatch.groups.volume}${issue}: ${gbMatch.groups.pages}.`;
  }
  if (style === "social_science") {
    return `${author}, "${title}," *${journal}*, ${gbMatch.groups.year}, ${gbMatch.groups.volume}${issue}: ${gbMatch.groups.pages}.`;
  }
  return `${author}, *${title}*, ${journal}, ${gbMatch.groups.year}, ${gbMatch.groups.volume}${issue}: ${gbMatch.groups.pages}.`;
};

const formatEnglishBook = (text, style = "legal") => {
  const normalized = normalizeEnglishSpacing(text).replace(/\*([^*]+)\*/g, "$1");
  const match = normalized.match(/^(?<author>.+?), (?<title>.+?), (?<publisher>.+?), (?<year>\d{4})(?:,\s*(?:pp?\.\s*)?(?<pages>[\d-]+))?\.?$/i);
  if (!match?.groups?.author || !/(Press|Publishing|Pub\.|Publishers|Books|Macmillan|Routledge|Springer|Elsevier|Hart|Clarendon|Sweet & Maxwell)/i.test(match.groups.publisher)) {
    return null;
  }
  const author = normalizeEnglishAuthor(match.groups.author);
  const title = match.groups.title.trim();
  const publisher = match.groups.publisher.trim();
  const pagePart = match.groups.pages ? `, p.${match.groups.pages}` : "";
  if (style === "gb7714") {
    return `${author}. ${title}[M]. ${publisher}, ${match.groups.year}${match.groups.pages ? `: ${match.groups.pages}` : ""}.`;
  }
  return `${author}, *${title}*, ${publisher}, ${match.groups.year}${pagePart}.`;
};

const formatEnglishNews = (text) => {
  const normalized = normalizeEnglishSpacing(text);
  const match = normalized.match(/^(?<author>.+?), (?<title>.+?), (?<container>.+?), (?<date>\d{1,2} [A-Za-z]+ \d{4}), p\.(?<pages>[\w-]+)\.?$/i);
  if (!match?.groups?.author) return null;
  return `${normalizeEnglishAuthor(match.groups.author)}, *${match.groups.title.trim()}*, ${match.groups.container.trim()}, ${match.groups.date}, p.${match.groups.pages}.`;
};

const formatEnglishCase = (text) => {
  if (!/[A-Za-z].{0,80}\bv\.\s*[A-Z]/.test(text) || /https?:\/\//i.test(text)) return null;
  const normalized = normalizeEnglishSpacing(text)
    .replace(/,Inc\./g, ", Inc.")
    .replace(/,Inc\. v\./g, ", Inc. v.")
    .replace(/Inc\.v\./g, "Inc. v.")
    .replace(/Council,Inc\./g, "Council, Inc.")
    .replace(/, Inc\.v\./g, ", Inc. v.")
    .replace(/ v\.([A-Z])/g, " v. $1")
    .replace(/,([A-Z])/g, ", $1")
    .replace(/(\d)\(/g, "$1 (");
  return ensureTrailingPeriod(normalized, ".");
};

const formatJapaneseSource = (text) => {
  if (!/[『「]/.test(text)) return null;
  return ensureTrailingPeriod(text.replace(/\s+/g, " ").trim(), "。");
};

// Format Chinese items into GB/T 7714-2015 locally when structure is unambiguous
const formatChineseGb7714 = (text, docType) => {
  if (docType === DOC_TYPES.JOURNAL_ARTICLE) {
    const cnki = parseCnkiJournal(text);
    if (cnki) {
      const volPart = cnki.vol ? `, ${cnki.vol}(${cnki.issue})` : `(${cnki.issue})`;
      const pagePart = cnki.pages ? `: ${cnki.pages}` : "";
      return `${formatGbZhAuthorList(cnki.rawAuthor)}. ${cnki.title}[J]. ${cnki.journal}, ${cnki.year}${volPart}${pagePart}.`;
    }
    const m = text.match(/^(?:(?:参见|详见)\s*)?(?<author>.+?)[：:]《(?<title>[^》]+)》[，,]?\s*载《(?<journal>[^》]+)》(?<year>\d{4})年\s*第\s*(?<issue>\d+)\s*期(?:[，,]\s*第?(?<pages>[\d\-—–~]+)页?)?/);
    if (m?.groups) {
      const pagePart = m.groups.pages ? `: ${normalizePageRange(m.groups.pages)}` : "";
      return `${formatGbZhAuthorList(m.groups.author)}. ${m.groups.title.trim()}[J]. ${m.groups.journal.trim()}, ${m.groups.year}(${m.groups.issue})${pagePart}.`;
    }
  }

  if (docType === DOC_TYPES.BOOK) {
    const cnki = parseCnkiBook(text);
    if (cnki) {
      const edPart = cnki.edition ? ` ${cnki.edition}.` : "";
      const transPart = cnki.translator ? ` ${cnki.translator}.` : "";
      const pagePart = cnki.pages ? `: ${cnki.pages}` : "";
      return `${formatGbZhAuthorList(cnki.rawAuthor)}. ${cnki.title}[M].${transPart}${edPart} ${cnki.publisher}, ${cnki.year}${pagePart}.`;
    }
    const m = text.match(/^(?:(?:参见|详见)\s*)?(?<author>.+?)[：:]《(?<title>[^》]+)》(?!.*载)(?:\((?<ed>[^)]*版)\))?[，,]\s*(?:(?<trans>[^，,]+译)[，,]\s*)?(?<pub>[^，,\d]+(?:出版社|印书馆|书局|书店))(?<year>\d{4})年版(?:[，,]\s*第?(?<pages>[\d\-—–~]+)页?)?/);
    if (m?.groups) {
      const edPart = m.groups.ed ? ` ${m.groups.ed}.` : "";
      const transPart = m.groups.trans ? ` ${m.groups.trans.trim()}.` : "";
      const pagePart = m.groups.pages ? `: ${normalizePageRange(m.groups.pages)}` : "";
      return `${formatGbZhAuthorList(m.groups.author)}. ${m.groups.title.trim()}[M].${transPart}${edPart} ${m.groups.pub.trim()}, ${m.groups.year}${pagePart}.`;
    }
  }

  if (docType === DOC_TYPES.THESIS) {
    const cnki = parseCnkiThesis(text);
    if (cnki) {
      const pagePart = cnki.pages ? `: ${cnki.pages}` : "";
      return `${formatGbZhAuthorList(cnki.author)}. ${cnki.title}[D]. ${cnki.school}, ${cnki.year}${pagePart}.`;
    }
    const m = text.match(/^(?:(?:参见|详见)\s*)?(?<author>.+?)[：:]《(?<title>[^》]+)》[，,]\s*(?<school>[^，,\d]+?)(?<year>\d{4})年(?:博士|硕士)?学位论文(?:[，,]\s*第?(?<pages>[\d\-—–~]+)页?)?/);
    if (m?.groups) {
      const pagePart = m.groups.pages ? `: ${normalizePageRange(m.groups.pages)}` : "";
      return `${formatGbZhAuthorList(m.groups.author)}. ${m.groups.title.trim()}[D]. ${m.groups.school.trim()}, ${m.groups.year}${pagePart}.`;
    }
  }

  if (docType === DOC_TYPES.NEWSPAPER_ARTICLE) {
    const cnki = parseCnkiNewspaper(text);
    if (cnki) {
      const mm = cnki.month.padStart(2, "0");
      const dd = cnki.day.padStart(2, "0");
      const boardNum = cnki.board.replace(/^第|版$/g, "");
      return `${formatGbZhAuthorList(cnki.author)}. ${cnki.title}[N]. ${cnki.paper}, ${cnki.year}-${mm}-${dd}${boardNum ? `(${boardNum})` : ""}.`;
    }
    const m = text.match(/^(?:(?:参见|详见)\s*)?(?<author>.+?)[：:]《(?<title>[^》]+)》[，,]\s*载《(?<paper>[^》]+)》(?<year>\d{4})年(?<month>\d{1,2})月(?<day>\d{1,2})日(?:[，,]\s*第?(?<board>[A-Za-z0-9]+)版)?/);
    if (m?.groups) {
      const mm = m.groups.month.padStart(2, "0");
      const dd = m.groups.day.padStart(2, "0");
      return `${formatGbZhAuthorList(m.groups.author)}. ${m.groups.title.trim()}[N]. ${m.groups.paper.trim()}, ${m.groups.year}-${mm}-${dd}${m.groups.board ? `(${m.groups.board})` : ""}.`;
    }
  }

  return null;
};

export const getRuleWarnings = (raw, formatted, docType, style = "legal", source = "rules") => {
  const warnings = [];
  if (source === "ai") {
    warnings.push("AI 辅助转换，请结合原文核对出版信息与引用定位。");
  } else if (source === "fallback") {
    warnings.push("AI 接口未配置或暂时不可用，仅执行基础标点清理，请人工核对体例。");
  }

  if (!formatted) return warnings;

  if (style === "legal") {
    if (/\[J(?:\s*\/\s*OL)?\]/i.test(raw) && /第\d+-\d+页/.test(formatted)) {
      warnings.push("原文献含期刊起止页码区间；法学脚注援引特定观点时请改为具体引文所在页。");
    } else if (
      [DOC_TYPES.BOOK, DOC_TYPES.JOURNAL_ARTICLE, DOC_TYPES.COLLECTION_ARTICLE, DOC_TYPES.THESIS].includes(docType) &&
      !/第[\d\-—~,，、]+页/.test(formatted) &&
      !/序|导论|前言|总序|目录/.test(formatted)
    ) {
      warnings.push("未检测到具体引文页码（如“第18页”），若非概括性参见请补充定位页。");
    }

    if (/\[D\]/i.test(raw) && !/博士|硕士/.test(formatted)) {
      warnings.push("GB/T [D] 条目未注明学位级别，请核对补充“博士”或“硕士”学位论文。");
    }

    if (
      docType === DOC_TYPES.JUDICIAL_CASE &&
      !/指导案例|公报|人民法院案例库/.test(formatted) &&
      !/[（(]\d{4}[)）].*(?:判决书|裁定书|决定书|调解书)/.test(formatted)
    ) {
      warnings.push("一般裁判文书请核对是否完整包含“法院名称 + 案号 + 文书类型”。");
    }
  }

  return warnings;
};

export const basicNormalizeFallback = (raw) => {
  const cleaned = cleanInputLine(raw);
  const lang = detectLanguage(cleaned);
  if (lang === "en") return normalizeEnglishSpacing(cleaned);
  if (lang === "zh") return normalizeZhPunctuation(normalizeDocumentNumberBrackets(cleaned));
  return cleaned;
};

export const formatCitationByRules = (raw, style = "legal", explicitDocType = "") => {
  const detected = detectCitationRule(raw);
  const docType = explicitDocType || detected.docType;
  const text = cleanInputLine(raw);

  let formatted = null;

  if (style === "gb7714") {
    if (docType === DOC_TYPES.ENGLISH_ARTICLE) formatted = formatEnglishArticle(text, "gb7714");
    else if (docType === DOC_TYPES.ENGLISH_BOOK) formatted = formatEnglishBook(text, "gb7714");
    else formatted = formatChineseGb7714(text, docType);
  } else if (style === "social_science") {
    const socialFormatterMap = {
      [DOC_TYPES.BOOK]: formatChineseBook,
      [DOC_TYPES.JOURNAL_ARTICLE]: formatChineseJournal,
      [DOC_TYPES.COLLECTION_ARTICLE]: formatCollectionArticle,
      [DOC_TYPES.NEWSPAPER_ARTICLE]: formatNewspaperArticle,
      [DOC_TYPES.WEB_ARTICLE]: formatWebArticle,
      [DOC_TYPES.WECHAT_ARTICLE]: formatWechatArticle,
      [DOC_TYPES.CONFERENCE_PAPER]: formatConferencePaper,
      [DOC_TYPES.THESIS]: formatThesis,
      [DOC_TYPES.LEGAL_DOCUMENT]: formatLegalDocument,
      [DOC_TYPES.OFFICIAL_DOCUMENT]: formatOfficialDocument,
      [DOC_TYPES.JUDICIAL_CASE]: formatJudicialCase,
      [DOC_TYPES.ENGLISH_ARTICLE]: (v) => formatEnglishArticle(v, "social_science"),
      [DOC_TYPES.ENGLISH_BOOK]: (v) => formatEnglishBook(v, "social_science"),
      [DOC_TYPES.JAPANESE_BOOK]: formatJapaneseSource,
      [DOC_TYPES.JAPANESE_ARTICLE]: formatJapaneseSource,
    };
    const fn = socialFormatterMap[docType];
    formatted = fn ? fn(text) : null;
  } else {
    const formatterMap = {
      [DOC_TYPES.BOOK]: formatChineseBook,
      [DOC_TYPES.JOURNAL_ARTICLE]: formatChineseJournal,
      [DOC_TYPES.COLLECTION_ARTICLE]: formatCollectionArticle,
      [DOC_TYPES.NEWSPAPER_ARTICLE]: formatNewspaperArticle,
      [DOC_TYPES.WEB_ARTICLE]: formatWebArticle,
      [DOC_TYPES.WECHAT_ARTICLE]: formatWechatArticle,
      [DOC_TYPES.CONFERENCE_PAPER]: formatConferencePaper,
      [DOC_TYPES.THESIS]: formatThesis,
      [DOC_TYPES.LEGAL_DOCUMENT]: formatLegalDocument,
      [DOC_TYPES.OFFICIAL_DOCUMENT]: formatOfficialDocument,
      [DOC_TYPES.JUDICIAL_CASE]: formatJudicialCase,
      [DOC_TYPES.ENGLISH_ARTICLE]: (value) => formatEnglishArticle(value, "legal") || formatEnglishNews(value),
      [DOC_TYPES.ENGLISH_BOOK]: (value) => formatEnglishBook(value, "legal"),
      [DOC_TYPES.ENGLISH_CASE]: formatEnglishCase,
      [DOC_TYPES.JAPANESE_BOOK]: formatJapaneseSource,
      [DOC_TYPES.JAPANESE_ARTICLE]: formatJapaneseSource,
    };
    const fn = formatterMap[docType];
    formatted = fn ? fn(text) : null;
  }

  return {
    ...detected,
    docType,
    docTypeLabel: DOC_TYPE_LABELS[docType] || detected.docTypeLabel,
    text: formatted || "",
    pubName:
      detected.pubName ||
      extractQuotedContainer(text) ||
      extractEnglishJournal(text) ||
      extractPublisher(text) ||
      extractWebsiteName(text) ||
      extractWechatAccount(text) ||
      extractInstitution(text),
    usedLocalRules: Boolean(formatted),
  };
};
