import assert from 'node:assert/strict';
import {
  auditCitation,
  auditRawCitation,
  detectAiFabrications,
  formatAuditReportMarkdown,
  summarizeAuditBatch,
} from '../services/citationAudit.js';
import { DOC_TYPES } from '../services/citationRules.js';

// 1. Clean canonical citations should pass with zero errors and zero warnings
const cleanCases = [
  {
    original: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
    formatted: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
    docType: DOC_TYPES.BOOK,
  },
  {
    original: '季卫东：《法律程序的意义——对中国法制建设的另一种思考》，载《中国社会科学》1993年第1期，第91页。',
    formatted: '季卫东：《法律程序的意义——对中国法制建设的另一种思考》，载《中国社会科学》1993年第1期，第91页。',
    docType: DOC_TYPES.JOURNAL_ARTICLE,
  },
  {
    original: 'Charles A. Reich, *The New Property*, 73 Yale Law Journal 733, 737-738 (1964).',
    formatted: 'Charles A. Reich, *The New Property*, 73 Yale Law Journal 733, 737-738 (1964).',
    docType: DOC_TYPES.ENGLISH_ARTICLE,
  },
  {
    original: 'William P. Alford, *To Steal a Book Is an Elegant Offense*, Stanford University Press, 1995, p.98-99.',
    formatted: 'William P. Alford, *To Steal a Book Is an Elegant Offense*, Stanford University Press, 1995, p.98-99.',
    docType: DOC_TYPES.ENGLISH_BOOK,
  },
  {
    original: '包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院(1988)浙法民上字7号民事判决书。',
    formatted: '包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院(1988)浙法民上字7号民事判决书。',
    docType: DOC_TYPES.JUDICIAL_CASE,
  },
  {
    original: '《民法典》第1224条第1款。',
    formatted: '《民法典》第1224条第1款。',
    docType: DOC_TYPES.LEGAL_DOCUMENT,
  },
];

for (const c of cleanCases) {
  const res = auditCitation({ ...c, style: 'legal', source: 'rules' });
  assert.equal(res.passed, true, `规范引注不应误报: ${c.formatted} -> ${JSON.stringify(res.issues)}`);
  assert.equal(res.uncertainFields.length, 0);
}

// 2. Author audit checks
{
  const missingAuthor = auditCitation({
    original: '《生成式人工智能的知识产权法律因应》，载《法制博览》2025年第32期，第130页。',
    formatted: '《生成式人工智能的知识产权法律因应》，载《法制博览》2025年第32期，第130页。',
    docType: DOC_TYPES.JOURNAL_ARTICLE,
  });
  assert.ok(missingAuthor.issues.some((i) => i.category === 'author'));
  assert.ok(missingAuthor.uncertainFields.some((f) => f.field === 'author'));

  const badNationality = auditRawCitation('[德]卡尔·拉伦茨：《法学方法论》，陈爱娥译，商务印书馆2003年版，第25页。');
  assert.ok(badNationality.audit.issues.some((i) => i.category === 'author' && i.message.includes('六角括号')));

  const badZhComma = auditRawCitation('申卫星，刘云：《法学研究新范式》，载《法学研究》2020年第5期，第12页。');
  assert.ok(badZhComma.audit.issues.some((i) => i.category === 'author' && i.message.includes('顿号')));

  const zhEtAl = auditRawCitation('张三 et al.：《数据法学研究》，载《法学研究》2023年第2期，第15页。');
  assert.ok(zhEtAl.audit.issues.some((i) => i.category === 'author' && i.message.includes('et al.')));

  const enInitial = auditRawCitation('Charles A.Reich, *The New Property*, 73 Yale Law Journal 733, 737 (1964).');
  assert.ok(enInitial.audit.issues.some((i) => i.category === 'author' && i.message.includes('缩写点号')));
}

// 3. Year audit checks
{
  const missingYear = auditCitation({
    original: '王名扬：《美国行政法》，中国法制出版社，第18页。',
    formatted: '王名扬：《美国行政法》，中国法制出版社，第18页。',
    docType: DOC_TYPES.BOOK,
  });
  assert.ok(missingYear.issues.some((i) => i.category === 'year' && i.severity === 'error'));
  assert.ok(missingYear.uncertainFields.some((f) => f.field === 'year'));

  const badDocBracket = auditRawCitation('《国务院关于在全国建立农村最低生活保障制度的通知》(国发[2007]19号)，第四节。');
  assert.ok(badDocBracket.audit.issues.some((i) => i.category === 'year' && i.severity === 'error'));

  const guidingNoYear = auditRawCitation('荣宝英诉王阳案，最高人民法院指导案例24号。');
  assert.ok(guidingNoYear.audit.issues.some((i) => i.category === 'year'));
}

// 4. Page audit checks
{
  const cnkiRange = auditCitation({
    original: '申卫星,刘云.法学研究新范式[J].法学研究,2020(05):3-23.',
    formatted: '申卫星、刘云：《法学研究新范式》，载《法学研究》2020年第5期，第3-23页。',
    docType: DOC_TYPES.JOURNAL_ARTICLE,
  });
  assert.ok(cnkiRange.issues.some((i) => i.category === 'page' && i.message.includes('起止页码区间')));
  assert.ok(cnkiRange.uncertainFields.some((f) => f.field === 'locator'));

  const invertedPage = auditCitation({
    original: '王名扬：《美国行政法》，中国法制出版社1995年版，第25-18页。',
    formatted: '王名扬：《美国行政法》，中国法制出版社1995年版，第25-18页。',
    docType: DOC_TYPES.BOOK,
  });
  assert.ok(invertedPage.issues.some((i) => i.category === 'page' && i.severity === 'error'));

  const zhUsingP = auditCitation({
    original: '王名扬：《美国行政法》，中国法制出版社1995年版，p.18。',
    formatted: '王名扬：《美国行政法》，中国法制出版社1995年版，p.18。',
    docType: DOC_TYPES.BOOK,
  });
  assert.ok(zhUsingP.issues.some((i) => i.category === 'page' && i.message.includes('p.')));
}

// 5. Journal & source audit checks
{
  const bookWithCity = auditCitation({
    original: '王名扬：《美国行政法》，北京：中国法制出版社1995年版，第18页。',
    formatted: '王名扬：《美国行政法》，北京：中国法制出版社1995年版，第18页。',
    docType: DOC_TYPES.BOOK,
  });
  assert.ok(bookWithCity.issues.some((i) => i.category === 'journal' && i.message.includes('出版地')));

  const firstEdition = auditCitation({
    original: '王名扬：《美国行政法》(第1版)，中国法制出版社1995年版，第18页。',
    formatted: '王名扬：《美国行政法》(第1版)，中国法制出版社1995年版，第18页。',
    docType: DOC_TYPES.BOOK,
  });
  assert.ok(firstEdition.issues.some((i) => i.category === 'journal' && i.message.includes('第一版')));

  const thesisNoDegree = auditCitation({
    original: '李松锋：《游走在上帝与凯撒之间》，中国政法大学2013年学位论文，第30页。',
    formatted: '李松锋：《游走在上帝与凯撒之间》，中国政法大学2013年学位论文，第30页。',
    docType: DOC_TYPES.THESIS,
  });
  assert.ok(thesisNoDegree.issues.some((i) => i.category === 'journal' && i.message.includes('学位级别')));
  assert.ok(thesisNoDegree.uncertainFields.some((f) => f.field === 'degree'));
}

// 6. Italic rules audit checks
{
  const missingEnItalic = auditCitation({
    original: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733, 737-738 (1964).',
    formatted: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733, 737-738 (1964).',
    docType: DOC_TYPES.ENGLISH_ARTICLE,
    style: 'legal',
  });
  assert.ok(missingEnItalic.issues.some((i) => i.category === 'italic' && i.severity === 'error'));

  const unclosedItalic = auditCitation({
    original: 'Charles A. Reich, *The New Property, 73 Yale Law Journal 733 (1964).',
    formatted: 'Charles A. Reich, *The New Property, 73 Yale Law Journal 733 (1964).',
    docType: DOC_TYPES.ENGLISH_ARTICLE,
    style: 'legal',
  });
  assert.ok(unclosedItalic.issues.some((i) => i.category === 'italic' && i.message.includes('未成对闭合')));

  const zhItalic = auditCitation({
    original: '王名扬：《*美国行政法*》，中国法制出版社1995年版，第18页。',
    formatted: '王名扬：《*美国行政法*》，中国法制出版社1995年版，第18页。',
    docType: DOC_TYPES.BOOK,
    style: 'legal',
  });
  assert.ok(zhItalic.issues.some((i) => i.category === 'italic' && i.message.includes('中文引注')));

  const gbItalic = auditCitation({
    original: 'Reich C A. *The New Property*[J]. Yale Law Journal, 1964, 73: 733.',
    formatted: 'Reich C A. *The New Property*[J]. Yale Law Journal, 1964, 73: 733.',
    docType: DOC_TYPES.ENGLISH_ARTICLE,
    style: 'gb7714',
  });
  assert.ok(gbItalic.issues.some((i) => i.category === 'italic' && i.message.includes('GB/T 7714')));
}

// 7. Case, statute & repeat-citation checks
{
  const reversedCase = auditRawCitation('包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院民事判决书，(1988)浙法民上字7号。');
  assert.ok(reversedCase.audit.issues.some((i) => i.category === 'case_law' && i.severity === 'error'));

  const zhNumeralLaw = auditCitation({
    original: '《民法典》第一千二百二十四条。',
    formatted: '《民法典》第一千二百二十四条。',
    docType: DOC_TYPES.LEGAL_DOCUMENT,
  });
  assert.ok(zhNumeralLaw.issues.some((i) => i.category === 'case_law' && i.message.includes('阿拉伯数字')));

  const ibidRef = auditRawCitation('同上注，第25页。');
  assert.ok(ibidRef.audit.issues.some((i) => i.category === 'punctuation' && i.message.includes('同上注')));
}

// 8. AI fabrication detection & explicit uncertainty placeholders
{
  const fabs = detectAiFabrications(
    '王名扬：《美国行政法》',
    '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
  );
  assert.ok(fabs.some((f) => f.field === 'year'));
  assert.ok(fabs.some((f) => f.field === 'page'));
  assert.ok(fabs.some((f) => f.field === 'publisher'));

  const aiAudit = auditCitation({
    original: '张三：关于数据产权的若干思考，《法学研究》',
    formatted: '张三：《关于数据产权的若干思考》，载《法学研究》2024年第3期，第45页。',
    docType: DOC_TYPES.JOURNAL_ARTICLE,
    source: 'ai',
  });
  assert.ok(aiAudit.issues.some((i) => i.category === 'fabrication' && i.severity === 'error'));
  assert.ok(aiAudit.uncertainFields.some((f) => f.field === 'year'));
  assert.ok(aiAudit.uncertainFields.some((f) => f.field === 'issue'));
  assert.ok(aiAudit.uncertainFields.some((f) => f.field === 'page'));

  const placeholderAudit = auditCitation({
    original: '张三：《论数据产权》',
    formatted: '张三：《论数据产权》，[待补：刊名与年份]，[待补：引文页码]。',
    docType: DOC_TYPES.JOURNAL_ARTICLE,
    source: 'ai',
  });
  assert.ok(placeholderAudit.uncertainFields.some((f) => f.label === '刊名与年份'));
  assert.ok(placeholderAudit.uncertainFields.some((f) => f.label === '引文页码'));
}

// 9. Batch summary & Markdown audit report generation
{
  const items = [
    {
      footnoteNumber: 1,
      original: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
      formatted: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
      audit: auditCitation({
        original: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
        formatted: '王名扬：《美国行政法》，中国法制出版社1995年版，第18页。',
        docType: DOC_TYPES.BOOK,
      }),
    },
    {
      footnoteNumber: 2,
      original: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733 (1964).',
      formatted: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733 (1964).',
      audit: auditCitation({
        original: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733 (1964).',
        formatted: 'Charles A. Reich, The New Property, 73 Yale Law Journal 733 (1964).',
        docType: DOC_TYPES.ENGLISH_ARTICLE,
      }),
    },
  ];
  const summary = summarizeAuditBatch(items);
  assert.equal(summary.total, 2);
  assert.equal(summary.cleanItems, 1);
  assert.equal(summary.issueItems, 1);
  assert.equal(summary.totalErrors, 1);

  const md = formatAuditReportMarkdown(items);
  assert.ok(md.includes('# 法学论文引注审计报告'));
  assert.ok(md.includes('注 1'));
  assert.ok(md.includes('注 2'));
  assert.ok(md.includes('斜体规则'));
}

console.log('引注审计与防幻觉验证通过：作者、年份、页码、刊名、斜体、案例法规、不确定字段与 AI 幻觉检测全部正常。');
