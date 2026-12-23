// Turns a PDF file into a report, entirely inside this browser tab.
import * as pdfjs from './vendor/pdf.min.mjs';
import Tesseract from './vendor/tesseract.esm.min.js';
import { parseReport, checkReport, parseNumber } from './report.js';

const vendor = f => new URL(`./vendor/${f}`, import.meta.url).href;
pdfjs.GlobalWorkerOptions.workerSrc = vendor('pdf.worker.min.mjs');

const PT = 300 / 72; // pixels per PDF point: 300 dpi

let ocr;
function getOcr() {
  ocr ??= Tesseract.createWorker('eng', 1, {
    workerPath: vendor('worker.min.js'),
    corePath: vendor('tesseract-core-simd-lstm.wasm.js'),
    langPath: vendor('').replace(/\/$/, ''),
    workerBlobURL: false,
    cacheMethod: 'none', // keep nothing in browser storage
  }).catch(e => { ocr = undefined; throw e; });
  return ocr;
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Table grid lines get read as digits ("|1,711" -> "4,711"), so paint them out first.
function withoutGridLines(source) {
  const { width: w, height: h } = source;
  const canvas = newCanvas(w, h);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0);
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const grey = new Uint8Array(w * h);
  for (let i = 0; i < grey.length; i++) {
    // The brightest channel makes coloured highlights vanish and leaves dark text.
    const g = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    grey[i] = g > 200 ? 255 : g;
  }
  const erase = new Uint8Array(w * h);
  const scan = (outer, inner, step, stride, minRun) => {
    for (let o = 0; o < outer; o++) {
      let run = 0;
      for (let i = 0; i <= inner; i++) {
        const at = o * stride + i * step;
        if (i < inner && grey[at] < 170) { run++; continue; }
        if (run >= minRun) for (let k = 1; k <= run; k++) for (const side of [-stride, 0, stride]) erase[at - k * step + side] = 1;
        run = 0;
      }
    }
  };
  scan(h, w, 1, w, 21 * PT);
  scan(w, h, w, 1, 13.5 * PT);
  for (let i = 0; i < grey.length; i++) {
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = erase[i] ? 255 : grey[i];
    px[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

async function ocrWords(canvas) {
  const worker = await getOcr();
  await worker.setParameters({ tessedit_pageseg_mode: '6', tessedit_char_whitelist: '' });
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false });
  return (data.blocks ?? []).flatMap(b => b.paragraphs).flatMap(p => p.lines).flatMap(l => l.words)
    .map(w => ({ text: w.text, ...w.bbox }));
}

// Read one table cell again on its own. Returns null if the cell is blank, or its text.
async function readCell(pages, report, row, c) {
  const page = pages.find(p => row.y >= p.top && row.y < p.top + p.clean.height);
  const canvas = page.clean;
  const left = Math.round(c ? report.rights[c - 1] + 3 * PT : report.left);
  const right = Math.round(report.rights[c] + 3 * PT);
  const half = Math.round(4.6 * PT);
  const top = Math.max(0, Math.round(row.y - page.top - half));
  const w = right - left, h = half * 2;
  const px = canvas.getContext('2d').getImageData(left, top, w, h).data;
  let ink = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] < 128) ink++;
  if (ink < 40) return null;
  const crop = newCanvas(w * 2 + 80, h * 2 + 80);
  const ctx = crop.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.drawImage(canvas, left, top, w, h, 40, 40, w * 2, h * 2);
  const worker = await getOcr();
  await worker.setParameters({ tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789,()-' });
  return (await worker.recognize(crop)).data.text.trim();
}

// Re-read cells that were unreadable or missed, then cells in sums that do not add up.
// A changed number is kept only if it makes more of the report's own sums work.
async function repair(pages, report) {
  const done = new Set();
  const retry = async (cell, row, c, unread) => {
    done.add(cell);
    const text = await readCell(pages, report, row, c);
    const old = cell.value, next = text === null ? 0 : parseNumber(text);
    if (next === null || next === old) return;
    const before = checkReport(report).length;
    cell.value = next;
    if (!unread && checkReport(report).length >= before) cell.value = old;
  };
  for (const row of report.rows)
    for (const [c, cell] of row.cells.entries())
      if (cell.value === null || !cell.raw) await retry(cell, row, c, true);
  for (;;) {
    // Most suspicious first: the cell that appears in the most failed sums.
    const suspects = new Map();
    for (const f of checkReport(report)) for (const [row, c] of f.cells) {
      const cell = row.cells[c];
      if (!done.has(cell)) suspects.set(cell, { row, c, n: (suspects.get(cell)?.n ?? 0) + 1 });
    }
    if (!suspects.size) return;
    const [cell, { row, c }] = [...suspects].reduce((a, b) => b[1].n > a[1].n ? b : a);
    await retry(cell, row, c, false);
  }
}

function preview(canvas) {
  const small = newCanvas(1600, Math.round(canvas.height * 1600 / canvas.width));
  const ctx = small.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, small.width, small.height);
  return small;
}

export async function readPdf(file, onProgress = () => {}) {
  onProgress('Opening the PDF');
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'This PDF is locked with a password. Please choose an unlocked copy.' : 'This file could not be opened as a PDF.');
  }
  try {
    if (pdf.numPages > 8) throw new Error(`This PDF has ${pdf.numPages} pages. Please choose the single report, not the whole board packet.`);
    const pages = [], words = [];
    let top = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      onProgress(`Reading page ${n} of ${pdf.numPages}`);
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: PT });
      const canvas = newCanvas(Math.round(viewport.width), Math.round(viewport.height));
      await page.render({ canvas, viewport }).promise;
      // Some PDFs carry real text. Use it when present; otherwise recognise the picture.
      const { items } = await page.getTextContent();
      let found = items.filter(i => i.str?.trim()).flatMap(i => {
        const [x, y] = viewport.convertToViewportPoint(i.transform[4], i.transform[5]);
        const perChar = i.width * PT / i.str.length;
        return [...i.str.matchAll(/\S+/g)].map(m => ({
          text: m[0], x0: x + m.index * perChar, x1: x + (m.index + m[0].length) * perChar, y0: y - i.height * PT, y1: y,
        }));
      });
      let clean = null;
      if (found.length < 30) {
        clean = withoutGridLines(canvas);
        found = await ocrWords(clean);
      }
      for (const w of found) words.push({ ...w, y0: w.y0 + top, y1: w.y1 + top });
      pages.push({ top, clean, preview: preview(canvas) });
      top += canvas.height;
    }
    if (!words.length) throw new Error('No text could be found in this PDF.');
    const report = parseReport(words, PT);
    if (pages.every(p => p.clean)) {
      onProgress('Checking that the numbers add up');
      await repair(pages, report);
    }
    report.file = file.name;
    report.pages = pages.map(p => p.preview);
    return report;
  } finally {
    await pdf.loadingTask.destroy();
  }
}
