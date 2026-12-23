// Screen only: takes PDFs, shows what insights.js says. Nothing is stored or sent.
import { readPdf } from './reader.js';
import { checkReport } from './report.js';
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

  const view = explain(current, reports.filter(r => r !== current));
  const problems = checkReport(current);
  $('report').replaceChildren(...[
    current.org && h('p', { class: 'muted org' }, cleanName(current.org)),
    h('h2', {}, view.title),
    h('p', { class: 'headline' }, h('b', {}, view.headline), view.detail && ` ${view.detail}`),
    scoreboard(view),
    problems.length
      ? h('p', { class: 'check warn', role: 'alert' }, h('b', {}, '⚠ Some numbers may be wrong. '),
        `${problems.length} total${problems.length > 1 ? 's' : ''} in this report did not add up. Check this page against the PDF before you rely on it.`)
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
  ].flat().filter(Boolean));
  // Only the first look at a report moves. Resizing does not replay it.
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
