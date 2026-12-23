// Drawing helpers and charts. Plain HTML and SVG, no chart library.
import { ICONS } from './icons.js';
import { money } from './insights.js';

// Text always goes in as text, never as HTML, because it comes from a file.
export function h(tag, props = {}, ...children) { return build(document.createElement(tag), props, children); }
const s = (tag, props = {}, ...children) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);
function build(el, props, children) {
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') Object.assign(el.style, v);
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter(c => c != null && c !== false && c !== ''));
  return el;
}

export const icon = (name, props = {}) => s('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true', ...props }, (ICONS[name] ?? []).map(([tag, a]) => s(tag, a)));
const legend = items => h('ul', { class: 'legend' }, items.map(([c, t]) => h('li', {}, h('i', { class: `c-${c}` }), t)));
const short = n => `${n < 0 ? '−' : ''}$${Math.abs(n) >= 1e6 ? `${(Math.abs(n) / 1e6).toFixed(1)}M` : Math.abs(n) >= 1000 ? `${Math.round(Math.abs(n) / 1000)}k` : Math.round(Math.abs(n))}`;

function hover(text) {
  const tip = document.getElementById('tip');
  const show = e => {
    const box = e.currentTarget.getBoundingClientRect();
    tip.textContent = text;
    tip.hidden = false;
    tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, box.left + box.width / 2 - tip.offsetWidth / 2))}px`;
    tip.style.top = `${Math.max(8, box.top - tip.offsetHeight - 6)}px`;
  };
  const hide = () => { tip.hidden = true; };
  return { tabindex: 0, role: 'img', 'aria-label': text.replace(/\n/g, ', '), onmouseenter: show, onfocus: show, onmouseleave: hide, onblur: hide };
}

// ------------------------------------------------- small pictures inside cards

const MINI = {
  // Grey track = full-year budget. Bar = so far. Line = plan by now.
  bullet({ actual, plan, year, color }) {
    const max = Math.max(actual, plan, year, 1), at = v => `${Math.max(0, v) / max * 100}%`;
    return h('div', { class: 'bullet', ...hover(`So far: ${money(actual)}\nPlan by now: ${money(plan)}\nFull-year budget: ${money(year)}`) },
      h('i', { class: 'track-year', style: { width: at(year) } }), h('i', { class: `fill c-${color}`, style: { width: at(actual) } }), h('i', { class: 'tick', style: { left: at(plan) } }));
  },
  bars({ rows, color }) {
    const max = Math.max(1, ...rows.map(r => r.value));
    return h('div', { class: 'mini-bars' }, rows.map(r => [h('span', { class: 'who' }, r.icon && icon(r.icon), r.name),
      h('span', { class: 'line' }, h('i', { class: `c-${r.color ?? color}`, style: { width: `${Math.max(0, r.value) / max * 100}%` } })), h('span', { class: 'amount' }, short(r.value))]));
  },
  ring({ share, color }) {
    const around = 2 * Math.PI * 40;
    return s('svg', { viewBox: '0 0 100 100', class: 'ring', role: 'img', 'aria-label': `${Math.round(share * 100)}%` },
      s('circle', { cx: 50, cy: 50, r: 40, class: 'ring-track' }), s('circle', { cx: 50, cy: 50, r: 40, class: `s-${color} share`, 'stroke-dasharray': `${share * around} ${around}`, transform: 'rotate(-90 50 50)' }));
  },
  // Twelve small columns. Months from `from` on are a forecast.
  months({ values, from = 12, color }) {
    const up = Math.max(0, ...values), down = Math.max(0, ...values.map(v => -v)), all = up + down || 1;
    return h('div', { class: 'mini-months' }, values.map((v, i) => h('div', { class: i >= from ? 'pale' : null, ...hover(`${MONTH[i]}${i >= from ? ' (forecast)' : ''}: ${money(v)}`) },
      h('i', { class: `c-${color ?? (v >= 0 ? 'helps' : 'hurts')}`, style: { height: `${Math.abs(v) / all * 100}%`, bottom: `${(v >= 0 ? down : down + v) / all * 100}%` } }), h('span', {}, MONTH[i][0]))));
  },
};
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const mini = v => v && MINI[v.kind](v);

export const bulletKey = () => h('ul', { class: 'legend key' }, h('li', {}, h('i', { class: 'c-in' }), h('i', { class: 'c-out' }), 'So far'), h('li', {}, h('i', { class: 'k-tick' }), 'Plan by now'), h('li', {}, h('i', { class: 'k-year' }), 'Full-year budget'));

// Months of bills covered, on a scale of 0 to 6.
export function gauge({ bank, all, monthly }) {
  const at = v => `${Math.min(6, Math.max(0, v)) / 6 * 100}%`;
  const mark = (v, name, sign, side, flipAt) => h('div', { class: `mark ${side}`, style: { left: at(v) } }, h('span', { class: v > flipAt ? 'flip' : null }, icon(sign), `${name}: ${v.toFixed(1)}`));
  return h('div', { class: 'gauge', role: 'img', 'aria-label': `Bank covers ${bank.toFixed(1)} months of bills. With reserves, ${all.toFixed(1)} months.` },
    mark(bank, 'Bank', 'bank', 'above', 4.5),
    h('div', { class: 'zones' }, h('i', { class: 'z-low' }, 'Low'), h('i', { class: 'z-mid' }, 'Tight'), h('i', { class: 'z-ok' }, 'Common goal: 3 to 6 months')),
    all > bank && mark(all, 'Bank + reserves', 'pig', 'below', 3),
    h('div', { class: 'scale' }, [0, 1, 2, 3, 4, 5, 6].map(n => h('span', { style: { left: at(n) } }, n === 6 ? '6+' : n))),
    h('p', { class: 'muted' }, `Months of bills, at ${money(monthly)} a month`));
}

// ---------------------------------------------------------------- full charts

// Columns that may go above and below zero. body(m, y) returns bars; y gives a % height.
function columns(months, low, high, body, tip) {
  const span = high - low || 1;
  const power = 10 ** Math.floor(Math.log10(span / 4));
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(x => x * 4 >= span);
  const top = Math.ceil(high / step) * step, bottom = Math.floor(low / step) * step;
  const y = v => v / (top - bottom) * 100;
  const ticks = Array.from({ length: Math.round((top - bottom) / step) + 1 }, (_, i) => bottom + i * step);
  return h('div', { class: 'plot' },
    h('div', { class: 'ticks', 'aria-hidden': 'true' }, ticks.map(t => h('span', { style: { bottom: `${y(t - bottom)}%` } }, short(t)))),
    h('div', { class: 'cols' }, ticks.map(t => h('div', { class: `grid${t === 0 ? ' zero' : ''}`, style: { bottom: `${y(t - bottom)}%` } })),
      months.map(m => h('div', { class: `col${m.forecast ? ' pale' : ''}`, ...hover(tip(m)) }, body(m, y, y(-bottom))))),
    h('div', { class: 'names', 'aria-hidden': 'true' }, months.map(m => h('span', {}, m.name.slice(0, 3)))));
}

const POTS = [['bank', 'Bank'], ['reserves', 'Reserves'], ['endowment', 'Endowment']];

export const CHARTS = {
  // Income ribbons run into one block; cost ribbons and what is left run out of it.
  flow({ income, costs }) {
    const small = innerWidth < 640, W = small ? 360 : 960, label = small ? 118 : 250, hub = small ? 10 : 18;
    const tidy = rows => rows.filter(r => r.value > 0).sort((a, b) => b.value - a.value);
    const left = tidy(income), right = tidy(costs);
    const sum = rows => rows.reduce((t, r) => t + r.value, 0);
    const gap = sum(left) - sum(right);
    if (gap > 0) right.push({ name: 'Left over', icon: 'pig', value: gap, color: 'kept' });
    if (gap < 0) left.push({ name: 'From savings', icon: 'pig', value: -gap, color: 'hurts' });
    const all = Math.max(1, sum(left)), slot = small ? 44 : 38, bars = small ? 230 : 300;
    // Each row is as tall as its share, but never shorter than its label.
    const place = rows => { let y = 0; const out = rows.map(r => { const size = Math.max(2, r.value / all * bars), room = Math.max(slot, size + 8); const o = { ...r, size, y: y + (room - size) / 2, mid: y + room / 2 }; y += room; return o; }); return [out, y]; };
    const [L, lh] = place(left), [R, rh] = place(right);
    const H = Math.max(lh, rh, bars), hubTop = (H - bars) / 2, mid = (W - hub) / 2;
    const side = (rows, height, isLeft) => {
      let at = hubTop;
      const off = (H - height) / 2, edge = isLeft ? label : W - label, inner = isLeft ? mid : mid + hub;
      return rows.map(r => {
        const y = r.y + off, hubY = at, size = r.value / all * bars, bend = (edge + inner) / 2, color = r.color ?? (isLeft ? 'in' : 'out');
        at += size;
        const pad = small ? 10 : 42, textX = isLeft ? edge - pad : edge + pad, m = r.mid + off, anchor = isLeft ? 'end' : 'start';
        const lines = small && r.name.length > 16 ? r.name.replace(/^(.{1,16})\s(.*)$/, '$1\n$2').split('\n') : [r.name];
        return s('g', { class: `ribbon ${isLeft ? 'inflow' : 'outflow'}`, ...hover(`${r.name}\n${money(r.value)}\n${Math.round(r.value / all * 100)}% of all money in`) },
          s('path', { class: `f-${color} band`, d: `M${edge},${y}C${bend},${y} ${bend},${hubY} ${inner},${hubY}V${hubY + size}C${bend},${hubY + size} ${bend},${y + r.size} ${edge},${y + r.size}Z` }),
          s('rect', { class: `f-${color}`, x: isLeft ? edge - 5 : edge, y, width: 5, height: r.size, rx: 1 }),
          !small && icon(r.icon, { x: isLeft ? edge - 34 : edge + 12, y: m - 11, width: 22, height: 22 }),
          s('text', { x: textX, y: m - (lines.length > 1 ? 8 : 2), 'text-anchor': anchor }, lines.map((t, i) => s('tspan', { x: textX, dy: i ? 12 : 0 }, t)), s('tspan', { x: textX, dy: small ? 12 : 16, class: 'amount' }, `${short(r.value)} · ${r.value / all < 0.01 ? '<1' : Math.round(r.value / all * 100)}%`)));
      });
    };
    return h('div', {}, h('div', { class: 'flow-heads' }, h('b', {}, icon('in'), 'Money in'), h('b', {}, 'Money out', icon('out'))),
      h('p', { class: 'muted small-note' }, 'Thicker bands mean more money. Percentages are shares of all money in.'),
      s('svg', { viewBox: `0 0 ${W} ${H}`, class: `flow${small ? ' small' : ''}`, role: 'group', 'aria-label': 'Money flow from income to costs' },
        side(L, lh, true), side(R, rh, false), s('rect', { class: 'hub', x: mid, y: hubTop, width: hub, height: bars, rx: 3 })));
  },

  gap({ groups, up, down, same }) {
    const max = Math.max(1, ...groups.flatMap(g => g.rows.map(r => Math.abs(r.diff))));
    return h('div', {}, legend([['helps', 'Helps the bottom line'], ['hurts', 'Hurts the bottom line']]),
      groups.map(g => [h('h4', { class: 'bar-group' }, icon(g.name === 'Money in' ? 'in' : 'out'), g.name), g.rows.map(r => {
        const over = r.diff >= 0;
        return h('div', { class: 'bar-row', ...hover(`${r.name}${r.about ? `\n${r.about}` : ''}\n${money(r.now)} compared with ${money(r.then)}`) },
          h('div', { class: 'who' }, icon(r.icon), r.name),
          h('div', { class: 'track mid' }, r.diff !== 0 && h('i', { class: `${over ? 'right' : 'left'} c-${r.helps ? 'helps' : 'hurts'}`, style: { width: `${Math.abs(r.diff) / max * 50}%`, [over ? 'left' : 'right']: '50%' } })),
          h('div', { class: 'num' }, r.diff === 0 ? same : [h('b', {}, money(Math.abs(r.diff))), ` ${over ? up : down}`]));
      })]));
  },

  // One small line chart per category, all on the same scale so they can be compared.
  trend({ lines }) {
    const max = Math.max(...lines.flatMap(l => l.points.map(p => Math.abs(p.gap)))), last = Math.max(...lines.flatMap(l => l.points.map(p => p.month)));
    const x = m => 8 + m / last * 184, y = g => 50 - g / max * 40;
    return h('div', {}, legend([['helps', 'Helps the bottom line'], ['hurts', 'Hurts the bottom line']]), h('div', { class: 'trends' }, lines.map(l => {
      const color = l.helps ? 'helps' : 'hurts';
      return h('figure', hover(`${l.name}, gap from plan\n${l.points.slice(1).map(p => `${MONTH[p.month - 1]}: ${p.gap >= 0 ? '+' : ''}${money(p.gap)}`).join('\n')}`),
        h('figcaption', {}, icon(l.icon), l.name),
        s('svg', { viewBox: '0 0 200 100', 'aria-hidden': 'true' }, s('line', { x1: 8, x2: 192, y1: 50, y2: 50, class: 'base' }),
          s('polyline', { pathLength: 1, class: `s-${color}`, points: l.points.map(p => `${x(p.month)},${y(p.gap)}`).join(' ') }),
          l.points.slice(1).map(p => s('circle', { class: `f-${color} dot`, cx: x(p.month), cy: y(p.gap), r: 4.5 }))),
        h('div', { class: 'ends' }, h('span', {}, 'Jan'), h('b', {}, `${l.diff > 0 ? '+' : ''}${short(l.diff)}`), h('span', {}, MONTH[last - 1])));
    })));
  },

  net({ months }) {
    const rows = months.map(m => ({ ...m, net: m.in - m.out }));
    return h('div', {}, legend([['helps', 'More in than out'], ['hurts', 'More out than in']].concat(rows.some(m => m.forecast) ? [['pale', 'Forecast']] : [])),
      columns(rows, Math.min(0, ...rows.map(m => m.net)), Math.max(0, ...rows.map(m => m.net)),
        (m, y, zero) => h('i', { class: `solo ${m.net >= 0 ? 'c-helps' : 'c-hurts down'}`, style: { height: `${y(Math.abs(m.net))}%`, bottom: `${m.net >= 0 ? zero : zero - y(-m.net)}%` } }),
        m => `${m.name}${m.forecast ? ' (forecast)' : ''}\nIn: ${money(m.in)}\nOut: ${money(m.out)}\n${m.net >= 0 ? 'Ahead' : 'Behind'} by ${money(Math.abs(m.net))}`));
  },

  balance({ months }) {
    const sum = m => m.forecast ?? m.bank + m.reserves + m.endowment;
    const rows = months.map(({ forecast, ...m }) => ({ ...m, guess: forecast, sum: sum({ ...m, forecast }) }));
    return h('div', {}, legend([...POTS, ['forecast', 'Forecast total']]),
      columns(rows, 0, Math.max(...rows.map(m => m.sum)),
        (m, y) => h('div', { class: 'stack' }, m.guess === undefined ? [...POTS].reverse().map(([k]) => h('i', { class: `c-${k}`, style: { height: `${y(m[k])}%` } })) : h('i', { class: 'c-forecast', style: { height: `${y(m.guess)}%` } })),
        m => m.guess === undefined ? `${m.name}\n${POTS.map(([k, t]) => `${t}: ${money(m[k])}`).join('\n')}\nTotal: ${money(m.sum)}` : `${m.name} (forecast)\nTotal: ${money(m.guess)}`));
  },

  // Starts at zero so small changes do not look dramatic.
  line({ values }) {
    const top = Math.max(1, ...values) * 1.2, low = values.indexOf(Math.min(...values)), end = values.length - 1;
    const W = innerWidth < 640 ? 360 : 960, H = 220, x = i => 30 + i / end * (W - 60), y = v => H - 24 - v / top * (H - 40);
    const points = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
    return s('svg', { viewBox: `0 0 ${W} ${H}`, class: `area${W === 360 ? ' small' : ''}`, role: 'group', 'aria-label': 'Expected bank balance by month' },
      s('polygon', { class: 'f-bank band', points: `${x(0)},${y(0)} ${points} ${x(end)},${y(0)}` }), s('polyline', { pathLength: 1, class: 's-bank', points }),
      values.map((v, i) => s('g', hover(`${MONTH[i]}: ${money(v)}`), s('rect', { x: x(i) - W / 26, y: 0, width: W / 13, height: H, class: 'hit' }), s('circle', { class: 'f-bank dot', cx: x(i), cy: y(v), r: 5 }),
        s('text', { x: x(i), y: H - 6, 'text-anchor': 'middle', class: 'amount' }, MONTH[i]),
        (i === low || i === end) && s('text', { x: x(i), y: y(v) - 14, 'text-anchor': 'middle' }, i === low ? `Lowest ${short(v)}` : short(v)))));
  },
};

// Play each picture once, when it scrolls into view. The CSS holds the motion; without it
// (reduced motion, print) every picture simply shows its finished state.
export function animate(root) {
  for (const group of root.querySelectorAll('.cols, .mini-months, .trends, .mini-bars, .tiles, .flow, .bar-rows'))
    [...group.children].forEach((el, i) => el.style.setProperty('--i', i));
  const watcher = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('seen'); watcher.unobserve(e.target); }
  }, { rootMargin: '0px 0px -12% 0px' });
  for (const el of root.querySelectorAll('.score, .gauge, .tiles, .card, .chart')) { el.classList.add('anim'); watcher.observe(el); }
  return watcher;
}
