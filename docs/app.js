// Screen only: takes PDFs, shows what insights.js says. Nothing is stored or sent.
import { readPdf } from './reader.js';
import { COLUMNS, checkReport, parseNumber } from './report.js';
import { explain } from './insights.js';
import { h, icon, CHARTS, bulletKey, gauge, mini, animate } from './charts.js';

const $ = id => document.getElementById(id);

let reports = [];
let current = null;
let motion = null;

const ORDER = ['actuals', 'cash', 'budget'];
const same = (a, b) => a.type === b.type && a.year === b.year && a.month === b.month;

async function open(files) {
  $('status').replaceChildren();
  const fresh = !reports.length;
  let first = null;
  for (const file of files) {
    const line = h('li', {}, `${file.name}: waiting`);
    $('status').append(line);
    try {
      const report = await readPdf(file, step => { line.textContent = `${file.name}: ${step}…`; });
      explain(report); // fail here, on this file, if it cannot be explained
      reports = [...reports.filter(r => !same(r, report)), report]
        .sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type) || b.year - a.year || (b.month ?? 0) - (a.month ?? 0));
      first ??= report;
      line.remove();
    } catch (e) {
      console.error(e);
      line.className = 'error';
      line.setAttribute('role', 'alert');
      line.textContent = `${file.name}: ${e.message}`;
    }
  }
  if (!first) return;
  current = fresh ? reports[0] : reports.find(r => r.type === first.type);
  render();
  $('report').focus();
}

function render() {
  $('tip').hidden = true;
  $('upload').classList.toggle('compact', reports.length > 0);
  $('print').hidden = $('clear').hidden = false;
  $('drop').querySelector('strong').textContent = 'Add another PDF';
  $('tabs').hidden = $('report').hidden = false;
  $('tabs').replaceChildren(...reports.map(r => h('button', {
    type: 'button', role: 'tab', 'aria-selected': r === current, 'aria-controls': 'report', tabindex: r === current ? 0 : -1,
    onclick: () => { current = r; render(); },
    onkeydown: e => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      current = reports[(reports.indexOf(current) + step + reports.length) % reports.length];
      render();
      $('tabs').querySelector('[aria-selected=true]').focus();
    },
  }, explain(r, reports.filter(o => o !== r)).tab)));

  const opened = new Set([...$('report').querySelectorAll('.more details[open]')].map(d => d.id));
  const view = explain(current, reports.filter(r => r !== current));
  const problems = checkReport(current);
  $('report').replaceChildren(...[
    current.org && h('p', { class: 'muted org' }, cleanName(current.org)),
    h('h2', {}, view.title),
    h('p', { class: 'headline' }, h('b', {}, view.headline), view.detail && ` ${view.detail}`),
    scoreboard(view),
    problems.length
      ? h('p', { class: 'check warn', role: 'alert' }, h('b', {}, '⚠ Some numbers may be wrong. '),
        `${problems.length} total${problems.length > 1 ? 's' : ''} in this report did not add up. Compare the highlighted cells with the PDF and correct them before you rely on this page. `,
        h('a', { href: '#numbers', onclick: () => { $('numbers').open = true; } }, 'Check the numbers'))
      : h('p', { class: 'check muted' }, '✓ The numbers were read from the PDF, and its totals add up.'),
    view.gauge && gauge(view.gauge),
    h('dl', { class: 'tiles' }, view.tiles.map(t => h('div', {},
      h('dt', {}, h('span', { class: `badge ${t.color ? `b-${t.color}` : ''}` }, icon(t.icon)), t.label),
      h('dd', { class: 'value' }, t.value),
      t.visual && h('dd', {}, mini(t.visual)),
      t.status && h('dd', { class: t.tone ? `t-${t.tone}` : 'muted' }, t.tone && icon(t.tone === 'good' ? 'check' : 'alert'), t.status),
      t.note && h('dd', { class: 'muted' }, t.note)))),
    view.key === 'bullet' && bulletKey(),
    findings(view),
    view.charts.map(c => h('section', { class: 'chart' }, h('h3', {}, c.title), c.note && h('p', { class: 'muted' }, c.note), CHARTS[c.kind](c))),
    h('div', { class: 'more' },
      h('details', { id: 'numbers', open: opened.has('numbers') ? '' : null }, h('summary', {}, 'All the numbers'),
        h('p', { class: 'muted' }, 'You can correct a number here if it does not match the PDF. The page updates at once. The PDF itself does not change.'), numbers(problems)),
      h('details', { id: 'original', open: opened.has('original') ? '' : null }, h('summary', {}, 'The original PDF'), current.pages),
      h('details', { id: 'words', open: opened.has('words') ? '' : null }, h('summary', {}, 'What the words mean'), h('dl', { class: 'words' }, WORDS.map(([t, d]) => [h('dt', {}, t), h('dd', {}, d)])))),
  ].flat().filter(Boolean));
  // Only the first look at a report moves. Corrections and resizing do not replay it.
  motion?.disconnect();
  motion = current.shown ? null : animate($('report'));
  current.shown = true;
}

// Some of these PDFs cut off the tail of the letter y, so it reads as v.
const cleanName = s => s.replace(/\bBav\b/g, 'Bay').replace(/orv\b/g, 'ory');

const LEVELS = [['act', 'alert', 'Discuss at this meeting'], ['watch', 'eye', 'Keep an eye on'], ['good', 'check', 'Going well']];

// Traffic-light counts at the top, linked to the cards below.
function scoreboard(view) {
  return h('ul', { class: 'score' }, LEVELS.map(([level, sign, title]) => {
    const n = view.findings.filter(f => f.level === level).length;
    return n > 0 && h('li', {}, h('a', { class: level, href: `#${level}` }, icon(sign), h('b', {}, n), title.replace(' at this meeting', '')));
  }));
}

function findings(view) {
  const info = view.findings.filter(f => f.level === 'info');
  return h('section', {},
    LEVELS.map(([level, sign, title]) => {
      const items = view.findings.filter(f => f.level === level);
      return items.length > 0 && [
        h('h3', { id: level, class: `level ${level}` }, icon(sign), title),
        h('div', { class: 'cards' }, items.map(f => h('article', { class: `card ${level}` },
          h('h4', {}, icon(f.icon), f.name),
          h('p', { class: 'figure' }, h('b', {}, f.figure), ' ', f.note),
          mini(f.visual),
          (f.badge || f.trend) && h('p', { class: 'chips' }, f.badge && h('span', {}, f.badge), f.trend && h('span', {}, icon(f.trend.icon), f.trend.text)),
          h('p', { class: 'ask' }, icon('ask'), f.ask),
          h('details', {}, h('summary', {}, 'Explain this'), h('p', {}, f.text))))),
      ];
    }),
    info.length > 0 && [h('h3', { class: 'level' }, icon('info'), 'Good to know'),
      info.map(f => h('details', {}, h('summary', {}, f.title), h('p', {}, f.text), f.ask && h('p', { class: 'ask' }, icon('ask'), f.ask)))],
    view.rule && h('p', { class: 'check muted' }, `Why these items? ${view.rule}`));
}

// ------------------------------------------------------------------- numbers

function numbers(problems) {
  const suspect = new Set(problems.flatMap(p => p.cells.map(([r, c]) => r.cells[c])));
  const heads = COLUMNS[current.type];
  const plain = n => n < 0 ? `(${(-n).toLocaleString('en-US')})` : n.toLocaleString('en-US');
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Line in the report'), heads.map(c => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, current.rows.map(r => h('tr', { class: /^(revenue|expense|net|cashEnd|cashTotal)/.test(r.kind) ? 'sum' : null },
      h('th', { scope: 'row' }, [r.code, r.label].filter(Boolean).join(' ')),
      r.cells.map((cell, c) => h('td', {}, h('input', {
        value: cell.value === null ? '' : plain(cell.value), 'aria-label': `${r.label}, ${heads[c]}`, class: suspect.has(cell) ? 'suspect' : null, inputmode: 'text',
        onchange: e => {
          const n = parseNumber(e.target.value);
          if (n === null) { e.target.value = cell.value === null ? '' : plain(cell.value); return; }
          cell.value = n;
          render();
        },
      }))))))));
}

const WORDS = [
  ['Budget', 'The plan for what will come in and go out, agreed before the year starts.'],
  ['Actual', 'What really came in or went out.'],
  ['Year to date (YTD)', 'From January 1 up to the date of the report.'],
  ['Over / (Under)', 'The difference between actual and budget. A number in brackets, like (5,000), is below zero.'],
  ['Net operating revenue', 'Money in minus money out for day-to-day work. Above zero means more came in than went out.'],
  ['Net revenue', 'The same, plus gains or losses from investments and the endowment.'],
  ['Cash basis', 'Money is counted on the day it is received or paid. A budget report often counts it when it is earned or owed, so the two can differ.'],
  ['Reserves', 'Savings the organization keeps for hard times.'],
  ['Endowment', 'Money given to be kept and invested. Often only part of it can be spent.'],
  ['Restricted funds', 'Gifts that may only be used for the purpose the donor chose.'],
  ['In-kind', 'A gift of goods or services instead of money.'],
];

// ------------------------------------------------------------------- events

let busy = false;
const take = async files => {
  if (busy || !files.length) return;
  busy = true;
  $('file').disabled = true;
  try { await open([...files]); } finally { busy = false; $('file').disabled = false; $('file').value = ''; }
};
$('file').addEventListener('change', e => take(e.target.files));
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('over'); });
addEventListener('dragleave', () => $('drop').classList.remove('over'));
addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('over'); take(e.dataTransfer.files); });
$('print').addEventListener('click', () => print());
$('clear').addEventListener('click', () => location.reload());

// The flow picture has a narrow version for phones.
let narrow = innerWidth < 640;
addEventListener('resize', () => { if (current && narrow !== (narrow = innerWidth < 640)) render(); });
for (const el of document.querySelectorAll('[data-icon]')) el.prepend(icon(el.dataset.icon));
