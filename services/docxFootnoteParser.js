const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

const utf8Decoder = new TextDecoder('utf-8');

const readU16 = (bytes, offset) => bytes[offset] | (bytes[offset + 1] << 8);
const readU32 = (bytes, offset) =>
  (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;

const inflateRaw = async (compressed) => {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  }
  throw new Error('当前运行环境不支持 deflate-raw 解压，请使用现代浏览器或 Node.js 18+。');
};

const extractZipEntries = async (buffer, targetNames) => {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 22) {
    throw new Error('文件体积过小，不是有效的 Word (.docx) 文档。');
  }

  // Scan backwards for End of Central Directory record
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (readU32(bytes, i) === EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('无法解析文档结构，请确认上传的是标准 .docx 文件（不支持旧版 .doc）。');
  }

  const totalEntries = readU16(bytes, eocdOffset + 10);
  const cdOffset = readU32(bytes, eocdOffset + 16);

  const wanted = new Set(targetNames);
  const found = new Map();
  let hasWordDoc = false;

  let ptr = cdOffset;
  for (let i = 0; i < totalEntries && ptr + 46 <= bytes.length; i += 1) {
    if (readU32(bytes, ptr) !== CD_SIG) break;
    const method = readU16(bytes, ptr + 10);
    const compressedSize = readU32(bytes, ptr + 20);
    const nameLen = readU16(bytes, ptr + 28);
    const extraLen = readU16(bytes, ptr + 30);
    const commentLen = readU16(bytes, ptr + 32);
    const localHeaderOffset = readU32(bytes, ptr + 42);

    const name = utf8Decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (name === 'word/document.xml' || name === '[Content_Types].xml') {
      hasWordDoc = true;
    }

    if (!wanted.has(name)) continue;

    if (localHeaderOffset + 30 > bytes.length || readU32(bytes, localHeaderOffset) !== LFH_SIG) {
      throw new Error(`文档内部条目 ${name} 损坏。`);
    }
    const localNameLen = readU16(bytes, localHeaderOffset + 26);
    const localExtraLen = readU16(bytes, localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let rawBytes;
    if (method === 0) {
      rawBytes = dataSlice;
    } else if (method === 8) {
      rawBytes = await inflateRaw(dataSlice);
    } else {
      throw new Error(`不支持的压缩方式 (${method})，请用 Word 重新保存为标准 .docx 后再试。`);
    }

    found.set(name, utf8Decoder.decode(rawBytes));
  }

  if (!hasWordDoc && found.size === 0) {
    throw new Error('该压缩包不是有效的 Word (.docx) 文档。');
  }

  return found;
};

const decodeXmlEntities = (str) =>
  str
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

const isItalicRunProps = (rPrXml) => {
  if (!rPrXml) return false;
  const match = rPrXml.match(/<w:i(?:\s+[^>]*)?\/?>/);
  if (!match) return false;
  const tag = match[0];
  if (/w:val\s*=\s*["'](?:0|false|off)["']/i.test(tag)) return false;
  return true;
};

const extractParagraphText = (pXml) => {
  const segments = [];
  const runRegex = /<w:r(?:\s+[^>]*)?>([\s\S]*?)<\/w:r>/g;
  let match;

  while ((match = runRegex.exec(pXml)) !== null) {
    const runInner = match[1];
    if (/<w:(?:footnoteRef|endnoteRef)\b/.test(runInner)) continue;

    const rPrMatch = runInner.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    const italic = isItalicRunProps(rPrMatch ? rPrMatch[1] : '');

    let runText = '';
    const tokenRegex = /<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br|cr)(?:\s+[^>]*)?\/>/g;
    let tok;
    while ((tok = tokenRegex.exec(runInner)) !== null) {
      if (tok[1] !== undefined) {
        runText += decodeXmlEntities(tok[1]);
      } else if (tok[2] === 'tab') {
        runText += ' ';
      } else if (tok[2] === 'br' || tok[2] === 'cr') {
        runText += '\n';
      }
    }

    if (!runText) continue;

    const prev = segments[segments.length - 1];
    if (prev && prev.italic === italic) {
      prev.text += runText;
    } else {
      segments.push({ text: runText, italic });
    }
  }

  return segments
    .map(({ text, italic }) => {
      if (!italic || !text.trim()) return text;
      const lead = text.match(/^\s*/)?.[0] || '';
      const trail = text.match(/\s*$/)?.[0] || '';
      const core = text.trim();
      return `${lead}*${core}*${trail}`;
    })
    .join('')
    .replace(/[ \t]+/g, ' ')
    .trim();
};

const parseNotesXml = (xml, tagName, sourceType) => {
  if (!xml) return [];
  const results = [];
  const noteRegex = new RegExp(`<w:${tagName}\\b([^>]*)>([\\s\\S]*?)<\\/w:${tagName}>`, 'g');
  let match;
  let seq = 0;

  while ((match = noteRegex.exec(xml)) !== null) {
    const attrs = match[1] || '';
    const inner = match[2] || '';

    const typeMatch = attrs.match(/w:type\s*=\s*["']([^"']+)["']/);
    if (typeMatch && ['separator', 'continuationSeparator', 'continuationNotice'].includes(typeMatch[1])) {
      continue;
    }

    const idMatch = attrs.match(/w:id\s*=\s*["'](-?\d+)["']/);
    const id = idMatch ? Number(idMatch[1]) : seq + 1;
    if (id <= 0 && !typeMatch) {
      // Word uses id -1 and 0 for separator/continuationSeparator even when w:type is omitted
      continue;
    }

    const paragraphs = [];
    const pRegex = /<w:p(?:\s+[^>]*)?>([\s\S]*?)<\/w:p>/g;
    let pMatch;
    while ((pMatch = pRegex.exec(inner)) !== null) {
      const pText = extractParagraphText(pMatch[1]);
      if (pText) paragraphs.push(pText);
    }

    const combined = paragraphs.join('\n').trim();
    if (!combined) continue;

    seq += 1;
    results.push({
      id,
      number: seq,
      source: sourceType,
      text: combined,
    });
  }

  return results;
};

/**
 * Parse footnotes and endnotes from a Word (.docx) binary buffer.
 * Preserves italic runs as Markdown *...* so italic citation rules can be audited directly.
 */
export const parseDocxFootnotes = async (arrayBuffer) => {
  const entries = await extractZipEntries(arrayBuffer, ['word/footnotes.xml', 'word/endnotes.xml']);
  const footnotes = parseNotesXml(entries.get('word/footnotes.xml'), 'footnote', 'footnote');
  const endnotes = parseNotesXml(entries.get('word/endnotes.xml'), 'endnote', 'endnote');
  const all = [...footnotes, ...endnotes];

  return {
    footnotes,
    endnotes,
    all,
    stats: {
      footnoteCount: footnotes.length,
      endnoteCount: endnotes.length,
      totalCount: all.length,
    },
  };
};
