// Run with: node --test tests/
// All figures here are invented. Never put real report figures in this public repo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, parseReport, checkReport } from '../docs/report.js';
import { explain } from '../docs/insights.js';

// Lay text out like the PDF: labels on the left, numbers right-aligned in columns.
function page(title, heads, rows, colWidth = 40) {
  const words = [];
  const put = (text, x1, y) => words.push({ text, x0: x1 - text.length * 4, x1, y0: y, y1: y + 8 });
  const label = (text, y) => { let x = 10; for (const t of text.split(' ')) { put(t, x + t.length * 4, y); x += t.length * 4 + 3; } };
  title.forEach((t, i) => label(t, i * 14));
  const right = i => 260 + (i + 1) * colWidth;
  heads.forEach((t, i) => put(t, right(i) - 10, 60));
  const show = n => n < 0 ? `(${(-n).toLocaleString('en-US')})` : n.toLocaleString('en-US');
  rows.forEach(([name, ...cells], r) => { label(name, 80 + r * 14); cells.forEach((n, i) => n !== null && put(show(n), right(i), 80 + r * 14)); });
  return words;
}

const actuals = (month, program) => page(['Test Charity', `Budget v Actual as of ${month}/28/30`],
  ['Actuals', 'Budget', 'Actuals', 'Budget', 'Budget', '2030'], [
    ['Total 4000 Direct Contribution Revenue', 5000, 5000, 60000, 50000, 10000, 100000],
    ['Total 5000 Revenue-Government Agencies', 9000, 10000, 80000, 100000, -20000, 120000],
    ['Total 5900 In Kind Revenue', null, 0, null, 0, 0, 0],
    ['Total Revenue', 14000, 15000, 140000, 150000, -10000, 220000],
    ['Total 7200 Salaries', 10000, 10000, 100000, 100000, 0, 120000],
    ['Total 7700 Program Expenses', 6000, 1000, program, 10000, program - 10000, 12000],
    ['Total Expenses', 16000, 11000, 100000 + program, 110000, program - 10000, 132000],
    ['Net Operating Revenue', -2000, 4000, 40000 - program, 40000, -program, 88000],
  ]);

const twelve = n => [...Array(12).fill(n), n * 12];
const budget = (year, pay) => page(['Test Charity', `${year} Proposed Budget`], ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Total'], [
  ['4010 Gifts', ...twelve(1)], // detail lines are ignored
  ['Total 4000 Contributions', ...twelve(4000)],
  ['Total 5000 Revenue-Government Agencies', ...twelve(6000)],
  ['TOTAL REVENUE', ...twelve(10000)],
  ['Total 7200 Salaries', ...twelve(pay)],
  ['TOTAL EXPENSES', ...twelve(pay)],
  ['NET OPERATING REVENUE', ...twelve(10000 - pay)],
]);

test('numbers: brackets, dashes and misreads', () => {
  assert.equal(parseNumber('(5,588)'), -5588);
  assert.equal(parseNumber('-1706.85'), -1707);
  assert.equal(parseNumber('$1,470'), 1470);
  assert.equal(parseNumber('-'), 0);
  for (const bad of ['22,/27', '72,1783', '(500', '1,330,5591,283']) assert.equal(parseNumber(bad), null, bad);
});

test('Budget v Actual: sums pass, and a misread digit is caught', () => {
  const r = parseReport(actuals(9, 30000), 1);
  assert.deepEqual([r.type, r.org, r.year, r.month], ['actuals', 'Test Charity', 2030, 9]);
  assert.deepEqual(checkReport(r), []);
  r.rows[1].cells[2].value = 30000;
  assert.ok(checkReport(r).some(f => f.cells.some(([row, c]) => row === r.rows[1] && c === 2)));
});

test('Budget v Actual: findings and the trend since an earlier report', () => {
  const view = explain(parseReport(actuals(9, 30000), 1), [parseReport(actuals(7, 20000), 1)]);
  const program = view.findings.find(f => f.title.startsWith('Program costs'));
  assert.equal(program.level, 'act');
  assert.match(program.title, /over the budget for the whole year/);
  assert.match(program.text, /250%.*3 months to go.*grown by \$10,000 since the July report/);
  assert.equal(view.findings.find(f => f.title.startsWith('Government contracts')).level, 'act');
  assert.match(view.headline, /\$10,000 more came in/);
});

test('yearly budget: a planned loss is raised, and last year is compared', () => {
  const now = parseReport(budget(2031, 11000), 1), last = parseReport(budget(2030, 9000), 1);
  assert.deepEqual(checkReport(now), []);
  assert.equal(now.rows.length, 6);
  const { findings } = explain(now, [last]);
  assert.match(findings[0].title, /spend \$12,000 more than it brings in/);
  assert.ok(findings.some(f => /Staff pay and benefits: \$24,000 more/.test(f.title)));
});

test('other documents are refused with a clear message', () => {
  assert.throws(() => parseReport(page(['Meeting minutes', 'June'], ['a'], [['Hello there', 1]]), 1), /does not look like/);
});
