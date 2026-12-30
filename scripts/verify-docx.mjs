import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { parseDocxFootnotes } from '../services/docxFootnoteParser.js';
import { auditRawCitation } from '../services/citationAudit.js';
import { formatCitationByRules } from '../services/citationRules.js';

// Minimal ZIP builder for deterministic .docx fixtures
const crc32Table = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

const crc32 = (buf) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = crc32Table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
};

const buildZip = (entries) => {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, content, deflate = true } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.from(content, 'utf8');
    const dataBuf = deflate ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const method = deflate ? 8 : 0;
    const crc = crc32(rawBuf);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, dataBuf);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + dataBuf.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralBuf, eocd]);
};

// 1. Synthetic .docx with footnotes (including italic runs, entities, separators) and endnotes
const footnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
  <w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
  <w:footnote w:id="1">
    <w:p>
      <w:r><w:footnoteRef/></w:r>
      <w:r><w:t xml:space="preserve">王名扬：《美国行政法》,中国法制出版社1995年版，第18页。</w:t></w:r>
    </w:p>
  </w:footnote>
  <w:footnote w:id="2">
    <w:p>
      <w:r><w:footnoteRef/></w:r>
      <w:r><w:t xml:space="preserve">Charles A. Reich, </w:t></w:r>
      <w:r><w:rPr><w:i/></w:rPr><w:t>The New </w:t></w:r>
      <w:r><w:rPr><w:i w:val="true"/></w:rPr><w:t>Property</w:t></w:r>
      <w:r><w:rPr><w:i w:val="0"/></w:rPr><w:t>, 73 Yale Law Journal 733, 737-738 (1964).</w:t></w:r>
    </w:p>
  </w:footnote>
  <w:footnote w:id="3">
    <w:p>
      <w:r><w:footnoteRef/></w:r>
      <w:r><w:t>《国务院关于在全国建立农村最低生活保障制度的通知》(国发[2007]19号),第四节。</w:t></w:r>
    </w:p>
  </w:footnote>
</w:footnotes>`;

const endnotesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:endnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:endnote>
  <w:endnote w:id="1">
    <w:p>
      <w:r><w:endnoteRef/></w:r>
      <w:r><w:t>Sweet &amp; Maxwell, Law &amp; Practice (2020).</w:t></w:r>
    </w:p>
  </w:endnote>
</w:endnotes>`;

const docxBuf = buildZip([
  { name: 'word/document.xml', content: '<w:document/>' },
  { name: 'word/footnotes.xml', content: footnotesXml, deflate: true },
  { name: 'word/endnotes.xml', content: endnotesXml, deflate: false },
]);

const parsed = await parseDocxFootnotes(docxBuf);
assert.equal(parsed.stats.footnoteCount, 3);
assert.equal(parsed.stats.endnoteCount, 1);
assert.equal(parsed.stats.totalCount, 4);

assert.equal(parsed.footnotes[0].text, '王名扬：《美国行政法》,中国法制出版社1995年版，第18页。');
assert.equal(
  parsed.footnotes[1].text,
  'Charles A. Reich, *The New Property*, 73 Yale Law Journal 733, 737-738 (1964).',
  '相邻斜体 run 应合并为完整 *...* 标记',
);
assert.equal(parsed.endnotes[0].text, 'Sweet & Maxwell, Law & Practice (2020).');

// End-to-end audit + convert on extracted footnotes
const rawAudit3 = auditRawCitation(parsed.footnotes[2].text, 'legal');
assert.ok(rawAudit3.audit.issues.some((i) => i.category === 'year' && i.severity === 'error'));
const converted3 = formatCitationByRules(parsed.footnotes[2].text, 'legal');
assert.equal(
  converted3.text,
  '《国务院关于在全国建立农村最低生活保障制度的通知》(国发〔2007〕19号)，第四节。',
);

// 2. Real Word file in repo should parse cleanly without throwing
const manualPath = new URL('../法学引注手册（第二版）.docx', import.meta.url);
if (fs.existsSync(manualPath)) {
  const manualBuf = fs.readFileSync(manualPath);
  const manualParsed = await parseDocxFootnotes(manualBuf);
  assert.equal(typeof manualParsed.stats.totalCount, 'number');
}

// 3. Invalid buffer should reject with a clear error message
await assert.rejects(() => parseDocxFootnotes(Buffer.from('not a docx file')), /无法解析|体积过小/);

console.log('Word (.docx) 脚注解析验证通过：ZIP 解压、斜体合并、实体解码、尾注提取及端到端审计转换全部正常。');
