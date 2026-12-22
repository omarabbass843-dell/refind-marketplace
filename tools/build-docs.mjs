// Turns docs/service-docs/*.md into Word and PDF files in docs/service-docs/final.
//   node tools/build-docs.mjs            stops if a {{PLACEHOLDER}} is still in the text
//   node tools/build-docs.mjs --draft    builds anyway
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AlignmentType, BorderStyle, Document, ExternalHyperlink, Footer, HeadingLevel, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { marked } from 'marked';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'docs/service-docs');
const final = path.join(src, 'final');
const draft = process.argv.includes('--draft');
fs.mkdirSync(final, { recursive: true });
const files = fs.readdirSync(src).filter((f) => /^\d\d-.*\.md$/.test(f)).sort();

const problems = [];
for (const f of files) {
  const text = fs.readFileSync(path.join(src, f), 'utf8');
  for (const p of new Set(text.match(/\{\{[A-Z0-9_]+\}\}/g) ?? [])) problems.push(f + ': fill in ' + p);
  for (const m of text.matchAll(/!\[[^\]]*\]\((screenshots\/[^)]+)\)/g)) if (!fs.existsSync(path.join(src, m[1]))) problems.push(f + ': missing ' + m[1]);
}
if (problems.length) {
  console.log(problems.join('\n'));
  if (!draft) { console.log('Not built. Fix the lines above, or use --draft.'); process.exit(1); }
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const chart = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 });
await chart.setContent('<body style="margin:0;background:#fff"><div id="box" style="display:inline-block;background:#fff;padding:8px"></div></body>');
await chart.addScriptTag({ path: path.join(path.dirname(require.resolve('mermaid/package.json')), 'dist/mermaid.min.js') });
await chart.evaluate(() => window.mermaid.initialize({ startOnLoad: false, theme: 'neutral', flowchart: { useMaxWidth: false }, sequence: { useMaxWidth: false } }));
async function drawing(code) {
  await chart.evaluate(async (c) => {
    const { svg } = await window.mermaid.render('d' + Math.random().toString(36).slice(2), c);
    document.getElementById('box').innerHTML = svg;
  }, code);
  return chart.locator('#box').screenshot();
}
const pngSize = (b) => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) });

// ---- Word ----
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function runs(tokens = [], style = {}) {
  return tokens.flatMap((t) => {
    if (t.type === 'strong') return runs(t.tokens, { ...style, bold: true });
    if (t.type === 'em') return runs(t.tokens, { ...style, italics: true });
    if (t.type === 'codespan') return [new TextRun({ ...style, text: unescape(t.text), font: 'Consolas', size: (style.size ?? 21) - 2 })];
    if (t.type === 'link') return [new ExternalHyperlink({ link: t.href, children: runs(t.tokens, { ...style, color: '1F4E99', underline: {} }) })];
    if (t.type === 'br') return [new TextRun({ break: 1 })];
    if (t.type === 'html') return [];
    if (t.tokens) return runs(t.tokens, style);
    return [new TextRun({ ...style, text: unescape(t.text ?? t.raw) })];
  });
}
const picture = (data, maxW = 600, maxH = 620) => {
  const s = pngSize(data);
  const k = Math.min(maxW / s.width, maxH / s.height, 0.75);
  return new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 120, after: 120 }, children: [new ImageRun({ type: 'png', data, transformation: { width: Math.round(s.width * k), height: Math.round(s.height * k) } })] });
};
const line = { style: BorderStyle.SINGLE, size: 4, color: 'B8BEC8' };
const PAGE = 9400;
function table(t) {
  // Wider columns for longer text, so paths and prices do not wrap letter by letter.
  const cells = [t.header, ...t.rows];
  const need = t.header.map((_, i) => Math.min(46, Math.max(9, ...cells.map((r) => r[i].text.length * 0.8))));
  const sum = need.reduce((a, b) => a + b, 0);
  const widths = need.map((n) => Math.round((n / sum) * PAGE));
  const row = (list, head) => new TableRow({ tableHeader: head, cantSplit: true, children: list.map((c, i) => new TableCell({
    width: { size: widths[i], type: WidthType.DXA },
    margins: { top: 50, bottom: 50, left: 90, right: 90 },
    shading: head ? { type: ShadingType.CLEAR, fill: 'E8EDF5' } : undefined,
    children: [new Paragraph({ children: runs(c.tokens, { size: 18, bold: head || undefined }) })],
  })) });
  return new Table({ width: { size: PAGE, type: WidthType.DXA }, columnWidths: widths, borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line }, rows: [row(t.header, true), ...t.rows.map((r) => row(r, false))] });
}
const LEVEL = { 1: HeadingLevel.HEADING_1, 2: HeadingLevel.HEADING_2, 3: HeadingLevel.HEADING_3, 4: HeadingLevel.HEADING_4 };
let lists = 0;
function blocks(tokens, art, depth = 0) {
  const result = [];
  tokens.forEach((t, n) => {
    if (t.type === 'heading') result.push(new Paragraph({ heading: LEVEL[t.depth], keepNext: true, children: runs(t.tokens, {}) }));
    else if (t.type === 'paragraph' && t.tokens.length === 1 && t.tokens[0].type === 'image') {
      const file = path.join(src, t.tokens[0].href);
      if (fs.existsSync(file)) {
        result.push(picture(fs.readFileSync(file)));
        result.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: [new TextRun({ text: t.tokens[0].text, italics: true, size: 18, color: '5A6270' })] }));
      }
    } else if (t.type === 'paragraph' || t.type === 'text') result.push(new Paragraph({ spacing: { after: 140 }, children: runs(t.tokens ?? [t]) }));
    else if (t.type === 'code' && t.lang === 'mermaid') result.push(picture(art.get(t.text)));
    else if (t.type === 'code') {
      const text = t.text.split('\n');
      text.forEach((l, i) => result.push(new Paragraph({ spacing: { before: i ? 0 : 60, after: i === text.length - 1 ? 160 : 0 }, shading: { type: ShadingType.CLEAR, fill: 'F4F5F7' }, children: [new TextRun({ text: l || ' ', font: 'Consolas', size: 17 })] })));
    } else if (t.type === 'table') { result.push(table(t)); result.push(new Paragraph({ spacing: { after: 100 }, children: [] })); }
    else if (t.type === 'list') {
      const instance = ++lists;
      for (const item of t.items) {
        const parts = blocks(item.tokens.filter((x) => !['text', 'paragraph'].includes(x.type)), art, depth + 1);
        const first = item.tokens.filter((x) => ['text', 'paragraph'].includes(x.type));
        first.forEach((x, i) => result.push(new Paragraph({ spacing: { after: 70 }, ...(i === 0 ? (t.ordered ? { numbering: { reference: 'num', level: depth, instance } } : { bullet: { level: depth } }) : { indent: { left: 720 * (depth + 1) } }), children: runs(x.tokens) })));
        result.push(...parts);
      }
    }
  });
  return result;
}
const heading = (size, color, before, after) => ({ run: { size, bold: true, color, font: 'Calibri' }, paragraph: { spacing: { before, after } } });
async function word(tokens, art, title) {
  const doc = new Document({
    title,
    styles: { default: { document: { run: { font: 'Calibri', size: 21 } }, heading1: { ...heading(44, '1F3864', 0, 120), paragraph: { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 120 } } }, heading2: heading(30, '1F3864', 320, 120), heading3: heading(25, '2F5496', 240, 90), heading4: heading(22, '2F5496', 200, 70) } },
    numbering: { config: [{ reference: 'num', levels: [0, 1, 2].map((level) => ({ level, format: LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1250, bottom: 1250, left: 1250, right: 1250 } } },
      footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], size: 18 })] })] }) },
      children: blocks(tokens, art),
    }],
  });
  return Packer.toBuffer(doc);
}

// ---- PDF ----
const CSS = `body{font:10.5pt/1.45 Calibri,Carlito,Arial,sans-serif;color:#1c1f24}h1{text-align:center;color:#1f3864;font-size:23pt;margin:0 0 6pt}h2{color:#1f3864;font-size:15pt;margin:18pt 0 6pt}h3{color:#2f5496;font-size:12.5pt;margin:13pt 0 5pt}h4{color:#2f5496;font-size:11pt}h2,h3,h4{break-after:avoid}
table{border-collapse:collapse;width:100%;font-size:8.7pt;margin:6pt 0 10pt}th,td{border:1px solid #b8bec8;padding:3pt 5pt;text-align:left;vertical-align:top;overflow-wrap:break-word}td code{overflow-wrap:anywhere}th{background:#e8edf5}tr{break-inside:avoid}thead{display:table-header-group}
code{font:8.7pt Consolas,'DejaVu Sans Mono',monospace}pre{background:#f4f5f7;padding:6pt;white-space:pre-wrap;overflow-wrap:anywhere;font-size:8.3pt}img{display:block;margin:6pt auto;max-width:100%;max-height:150mm}figure{margin:8pt 0;break-inside:avoid;text-align:center}figcaption{font-style:italic;font-size:9pt;color:#5a6270}`;
const paper = await browser.newPage();
for (const f of files) {
  const text = fs.readFileSync(path.join(src, f), 'utf8').replace(/<!--[\s\S]*?-->\n*/g, '');
  const tokens = marked.lexer(text);
  const art = new Map();
  for (const t of tokens) if (t.type === 'code' && t.lang === 'mermaid') art.set(t.text, await drawing(t.text));
  const name = f.slice(0, 2) + ' ' + tokens.find((t) => t.type === 'heading').text;
  fs.writeFileSync(path.join(final, name + '.docx'), await word(tokens, art, name));

  let html = marked.parser(tokens);
  html = html.replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, (_, c) => {
    const data = art.get(unescape(c).replace(/\n$/, ''));
    return `<figure><img style="width:${pngSize(data).width / 2.4}px" src="data:image/png;base64,${data.toString('base64')}"></figure>`;
  });
  html = html.replace(/<p><img src="(screenshots\/[^"]+)" alt="([^"]*)"><\/p>/g, (_, s, alt) => {
    const file = path.join(src, s);
    return fs.existsSync(file) ? `<figure><img src="data:image/png;base64,${fs.readFileSync(file).toString('base64')}"><figcaption>${alt}</figcaption></figure>` : '';
  });
  const page = path.join(final, '.page.html');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><title>${name}</title><style>${CSS}</style>${html}`);
  await paper.goto(pathToFileURL(page).href);
  await paper.pdf({ path: path.join(final, name + '.pdf'), format: 'A4', printBackground: true, margin: { top: '20mm', bottom: '18mm', left: '19mm', right: '19mm' }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font-size:8px"><span class="pageNumber"></span></div>' });
  fs.rmSync(page);
  console.log('built ' + name + ' (.docx and .pdf)');
}
await browser.close();
