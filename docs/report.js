// Pure logic: words on a page -> report -> arithmetic checks.
// No browser APIs here, so `node --test` can run it.

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map(m => m.slice(0, 3));

// The three kinds of report and the number columns each one has, left to right.
export const COLUMNS = {
  actuals: ['Month actual', 'Month budget', 'Year-to-date actual', 'Year-to-date budget', 'Over / (under)', 'Full-year budget'],
  budget: [...SHORT, 'Total'],
  cash: [...SHORT, 'Next Jan', 'Next Feb', 'Next Mar', 'Total'],
};

const NUMBER = /^\(?-?\$?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?\)?$/;

// Returns null when the text is not a clean number, so callers can read it again.
export function parseNumber(text) {
  const t = text.replace(/[\s|\[\]{}]/g, '').replace(/^[.…_]+(?=[\d($-])/, '');
  if (!/\d/.test(t)) return 0; // accountants print zero as a dash
  if (!NUMBER.test(t) || t.startsWith('(') !== t.endsWith(')')) return null;
  const n = Math.round(Number(t.replace(/[^\d.]/g, '')));
  return n && /^\(|-/.test(t) ? -n : n;
}

// Words are {text, x0, x1, y0, y1}. Same line = vertical centres close together.
function groupLines(words) {
  const heights = words.map(w => w.y1 - w.y0).sort((a, b) => a - b);
  const tolerance = heights[heights.length >> 1] * 0.6;
  const lines = [];
  for (const w of [...words].sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1)) {
    const y = (w.y0 + w.y1) / 2;
    const line = lines.at(-1);
    if (line && y - line.y < tolerance) {
      line.words.push(w);
      line.y = line.words.reduce((s, v) => s + (v.y0 + v.y1) / 2, 0) / line.words.length;
    } else lines.push({ y, words: [w] });
  }
  for (const l of lines) {
    l.words.sort((a, b) => a.x0 - b.x0);
    l.text = l.words.map(w => w.text).join(' ');
  }
  return lines;
}

function identify(lines) {
  const text = lines.map(l => l.text);
  const find = re => text.findIndex(t => re.test(t));
  let at = find(/budget\s+v\S*\s+actuals?/i);
  if (at >= 0) {
    const date = text.join('\n').match(/as\s+of\s+(\d{1,2})\/(\d{1,2})\/(\d{2,4})/i);
    if (!date) throw new Error('This looks like a “Budget v Actual” report, but its “as of” date could not be read.');
    const [, month, day, yy] = date.map(Number);
    if (month < 1 || month > 12 || day < 1 || day > 31) throw new Error(`The report date could not be read (found “${date[0]}”).`);
    return { type: 'actuals', at, year: yy < 100 ? 2000 + yy : yy, month, day };
  }
  for (const [type, re] of [['cash', /\b(20\d\d)\b.*cash\s*flow/i], ['budget', /\b(20\d\d)\b.*budget/i]]) {
    at = find(re);
    if (at >= 0) return { type, at, year: Number(text[at].match(re)[1]) };
  }
  throw new Error('This does not look like a “Budget v Actual”, “Cash Flow” or yearly “Budget” report. None of those titles was found at the top.');
}

// Numbers are right-aligned, so each column is a cluster of right edges.
function findColumns(words, left, pt) {
  const nums = words.filter(w => w.x0 >= left && /^[($-]*\d[\d,.]*\)?$/.test(w.text)).sort((a, b) => a.x1 - b.x1);
  const clusters = [];
  for (const w of nums) {
    const c = clusters.at(-1);
    if (c && w.x1 - c.at(-1).x1 < 6 * pt) c.push(w);
    else clusters.push([w]);
  }
  return clusters.filter(c => c.length >= 5).map(c => c[c.length >> 1].x1);
}

const code = label => label.match(/^(?:Total\s+)?([4-9]\d{3})\b/i)?.[1];

// What a row means. `seen` holds the kinds found so far, since some labels repeat.
function rowKind(type, label, seen, hasNumbers) {
  const total = label.match(/^total\s+([4-9]\d{3})\b/i)?.[1];
  if (type === 'actuals') {
    const c = code(label);
    if (c) return c < '7000' ? 'income' : c < '9000' ? 'cost' : 'other';
  } else {
    if (total && hasNumbers) return total >= '7000' ? 'cost' : type === 'budget' ? 'income' : null;
    if (type === 'cash') {
      if (/^total donated/i.test(label) || /^total earned/i.test(label)) return 'income';
      if (/^total other revenue/i.test(label)) return seen.has('expense') ? 'netOther' : 'income';
      if (/^actual cash total/i.test(label)) return 'cashTotal';
      if (/^actual cash/i.test(label)) return 'cashPart';
    }
    if (/^projected beginning/i.test(label)) return 'cashStart';
    if (/^projected ending/i.test(label)) return 'cashEnd';
    if (seen.has('cashStart')) return seen.has('cashEnd') || !hasNumbers || /^net revenue/i.test(label) ? null : 'cashExtra';
  }
  if (/^total revenue/i.test(label)) return 'revenue';
  if (/^total expenses/i.test(label)) return 'expense';
  if (/^net operating/i.test(label)) return 'netOperating';
  if (/^net other/i.test(label)) return 'netOther';
  if (/^net revenue/i.test(label)) return 'net';
  return null;
}

// words: all pages stacked in one tall column. pt: pixels per PDF point.
export function parseReport(words, pt) {
  const lines = groupLines(words);
  const id = identify(lines);
  const columns = COLUMNS[id.type].length;

  const heading = id.type === 'actuals' ? /^actuals$/i : new RegExp(`^(${SHORT.join('|')})$`, 'i');
  const headings = lines.map(l => l.words.filter(w => heading.test(w.text))).find(ws => ws.length >= (id.type === 'actuals' ? 2 : 6));
  if (!headings) throw new Error('The column headings could not be found. The report layout may have changed.');
  const left = headings[0].x0 - 10 * pt;
  const rights = findColumns(words, left, pt);
  if (rights.length !== columns) throw new Error(`Expected ${columns} columns of numbers but found ${rights.length}. The report layout may have changed.`);
  const columnOf = w => rights.reduce((best, r, i) => Math.abs(w.x1 - r) < Math.abs(w.x1 - rights[best]) ? i : best, 0);

  const rows = [], seen = new Set();
  let wrapped = null; // a label whose numbers sit on the next line
  for (const line of lines) {
    let label = line.words.filter(w => w.x0 < left).map(w => w.text).join(' ').replace(/^[^a-z\d]+|[|_]/gi, '').trim();
    const numbers = line.words.filter(w => w.x0 >= left && /[\d()-]/.test(w.text) && !/[a-z]/i.test(w.text));
    if (wrapped && numbers.length && !code(label) && !/^(total|net)\b/i.test(label)) label = `${wrapped} ${label}`.trim();
    wrapped = /^total\s+\d{4}/i.test(label) && !numbers.length ? label : null;
    const kind = rowKind(id.type, label, seen, numbers.length > 0);
    if (!kind) continue;
    seen.add(kind);
    const cells = rights.map(() => ({ raw: '', value: 0 }));
    for (const w of numbers) cells[columnOf(w)].raw += w.text;
    for (const c of cells) if (c.raw) c.value = parseNumber(c.raw);
    // Side notes are printed to the right of the bank balance rows.
    if (kind.startsWith('cash')) cells.length = 12;
    rows.push({ code: code(label), kind, label: label.replace(/^Total\s+(?=\d)/i, '').replace(/^\d{4}\s*/, ''), cells, y: line.y });
  }
  for (const [k, name] of [['revenue', 'Total Revenue'], ['expense', 'Total Expenses'], ['netOperating', 'Net Operating Revenue']])
    if (!seen.has(k)) throw new Error(`The “${name}” row could not be found in this report.`);

  return { ...id, org: lines[id.at - 1]?.text ?? '', rows, rights, left };
}

// Every number takes part in at least one sum. Small gaps are rounding.
// Each failure lists the cells involved, as [row, column] pairs.
export function checkReport(report) {
  const by = k => report.rows.filter(r => r.kind === k);
  const failed = [];
  // terms: [[row, sign], ...] must add up to `result` in the given column
  const sum = (terms, result, c, tolerance, what) => {
    const v = r => r.cells[c].value ?? NaN;
    const gap = terms.reduce((s, [r, sign]) => s + sign * v(r), 0) - v(result);
    if (!(Math.abs(gap) <= tolerance)) failed.push({ what, cells: [...terms.map(([r]) => [r, c]), [result, c]] });
  };
  const plus = rows => rows.map(r => [r, 1]);
  const [revenue] = by('revenue'), [expense] = by('expense'), [operating] = by('netOperating');
  const [other] = by('netOther'), [net] = by('net');
  const [start] = by('cashStart'), [end] = by('cashEnd'), [cashTotal] = by('cashTotal');

  COLUMNS[report.type].forEach((_, c) => {
    sum(plus(by('income')), revenue, c, 5, 'Income lines do not add up to total revenue');
    sum(plus(by('cost')), expense, c, 5, 'Cost lines do not add up to total expenses');
    sum([[revenue, 1], [expense, -1]], operating, c, 2, 'Revenue minus expenses does not equal net operating revenue');
    if (net && other) sum([[operating, 1], [other, 1]], net, c, 2, 'Net revenue does not add up');
    if (report.type === 'actuals' && other) sum(plus(by('other')), other, c, 5, 'Other lines do not add up to net other revenue');
    if (start && end && net && c < 12) sum([[start, 1], [net, 1], ...plus(by('cashExtra'))], end, c, 3, 'Ending cash does not add up');
    if (cashTotal && c < 12) sum(plus(by('cashPart')), cashTotal, c, 3, 'Actual cash does not add up');
  });
  for (const r of report.rows) {
    const v = r.cells.map(c => c.value ?? NaN);
    if (r.kind.startsWith('cash')) continue;
    const gap = report.type === 'actuals' ? v[2] - v[3] - v[4] : v.slice(0, -1).reduce((a, b) => a + b, 0) - v.at(-1);
    const cols = report.type === 'actuals' ? [2, 3, 4] : v.map((_, i) => i);
    if (!(Math.abs(gap) <= (report.type === 'actuals' ? 2 : 9)))
      failed.push({ what: report.type === 'actuals' ? `${r.label}: actual minus budget does not equal the difference shown` : `${r.label}: the months do not add up to the total`, cells: cols.map(c => [r, c]) });
  }
  return failed;
}
