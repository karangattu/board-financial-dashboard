// Pure logic: report -> what a board member should notice, in plain English.
import { MONTHS } from './report.js';

// Account groups in everyday words. Unknown codes fall back to the report's own label.
const NAMES = {
  4000: ['Donations', 'Gifts from people and businesses, and membership dues', 'gift'],
  4070: ['Bequests', 'Gifts left in wills, used for day-to-day work', 'scroll'],
  4200: ['Foundation grants', 'Grants from private foundations', 'award'],
  4500: ['Government grants', 'Grants from public agencies', 'landmark'],
  4900: ['Donated goods and services', 'Value of non-cash gifts', 'box'],
  5000: ['Government contracts', 'Payment for work done for public agencies', 'building'],
  5100: ['Non-government contracts', 'Payment for work done for companies and other groups', 'briefcase'],
  5400: ['Other income', 'Small or one-off income', 'coins'],
  5495: ['Endowment transfer', 'Money moved from the endowment to pay for day-to-day work', 'sprout'],
  5900: ['Donated goods and services', 'Value of non-cash gifts', 'box'],
  7200: ['Staff pay and benefits', 'Salaries, payroll taxes and health insurance', 'people'],
  7500: ['Outside professionals', 'Accounting, legal and other professional fees', 'calculator'],
  7700: ['Program costs', 'Supplies and large purchases for programs', 'target'],
  8100: ['Office costs', 'Phone, internet, postage, permits and similar', 'phone'],
  8200: ['Rent and equipment', 'Rent, utilities and equipment upkeep', 'home'],
  8300: ['Travel and meetings', 'Travel, vehicles and meetings', 'car'],
  8500: ['Insurance, IT and other', 'Insurance, technology, fees and staff training', 'shield'],
  8700: ['Fundraising costs', 'Mailings, events and fundraising software', 'megaphone'],
  8900: ['Donated goods and services used', 'Non-cash gifts, recorded as a cost', 'box'],
};
const named = r => { const [name, about, icon] = NAMES[r.code] ?? [r.label, '', 'coins']; return { name, about, icon }; };

export const money = n => `${Math.round(n) < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const size = n => money(Math.abs(n));
const pct = x => `${Math.round(x * 100)}%`;
const total = ns => ns.reduce((a, b) => a + b, 0);
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const list = xs => xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`;
const values = r => r.cells.map(c => c.value ?? 0);
const rowsOf = (report, kind) => report.rows.filter(r => r.kind === kind);
const row = (report, kind) => { const r = rowsOf(report, kind)[0]; return r && values(r); };

// Levels: act = discuss now, watch = keep an eye on, good = going well, info = good to know.
const ORDER = { act: 0, watch: 1, good: 2, info: 3 };
const collector = () => {
  const items = [];
  return {
    // card = what is shown first: {icon, name, figure, note, visual, trend}. The text is one click away.
    add: (level, weight, title, text, ask = '', card = {}) => items.push({ level, weight: Math.abs(weight), title, text, ask, ...card }),
    sorted: () => items.sort((a, b) => ORDER[a.level] - ORDER[b.level] || b.weight - a.weight),
  };
};

// `others` = every other report that is loaded, used for comparisons.
export function explain(report, others = []) {
  return { actuals: explainActuals, budget: explainBudget, cash: explainCash }[report.type](report, others);
}

// ------------------------------------------------------------ Budget v Actual

function explainActuals(report, others) {
  const read = r => { const [monthActual, monthBudget, actual, plan, , year] = values(r); return { ...named(r), code: r.code, monthActual, monthBudget, actual, plan, year, diff: actual - plan }; };
  const one = (rep, kind) => { const r = rowsOf(rep, kind)[0]; return r && read(r); };
  const income = rowsOf(report, 'income').map(r => ({ ...read(r), income: true })), costs = rowsOf(report, 'cost').map(read);
  const revenue = one(report, 'revenue'), expense = one(report, 'expense'), net = one(report, 'netOperating'), other = one(report, 'netOther');
  const month = MONTHS[report.month - 1], left = 12 - report.month;

  const previous = others.filter(o => o.type === 'actuals' && o.year === report.year && o.month < report.month).sort((a, b) => b.month - a.month)[0];
  const before = new Map(previous?.rows.filter(r => r.code).map(r => [r.code, read(r).diff]));
  const trend = l => {
    const was = before.get(l.code);
    if (was === undefined || Math.abs(l.diff - was) < Math.max(500, Math.abs(was) * 0.05)) return '';
    const since = `since the ${MONTHS[previous.month - 1]} report`;
    if (was && Math.sign(was) !== Math.sign(l.diff)) return ` This has reversed ${since}, when it was ${size(was)} ${was > 0 ? 'above' : 'below'} plan.`;
    const change = Math.abs(l.diff) - Math.abs(was);
    return ` The gap has ${change > 0 ? 'grown' : 'shrunk'} by ${size(change)} ${since}.`;
  };

  // The same comparison as a small label for a card.
  const trendChip = l => {
    const was = before.get(l.code);
    if (!trend(l)) return null;
    const grew = Math.sign(was) !== Math.sign(l.diff) || Math.abs(l.diff) > Math.abs(was);
    return { icon: grew ? 'up' : 'down', text: `Gap ${grew ? 'growing' : 'shrinking'} since ${MONTHS[previous.month - 1]}` };
  };
  const bullet = l => ({ kind: 'bullet', actual: l.actual, plan: l.plan, year: l.year, color: l.income ? 'in' : 'out' });
  const card = (l, note) => ({ icon: l.icon, name: l.name, figure: size(l.diff), note, visual: bullet(l), trend: trendChip(l) });

  // Large = 1% of all planned spending so far. Noticeable = a quarter of that AND 10% of the line's own plan.
  const large = Math.max(1, expense.plan * 0.01), small = large / 4;
  const matters = l => Math.abs(l.diff) >= large || (Math.abs(l.diff) >= small && Math.abs(l.diff) >= Math.abs(l.plan) * 0.1);
  const f = collector();

  for (const l of costs) {
    if (l.year > 0 && l.actual - l.year >= small)
      f.add('act', l.diff, `${l.name}: already over the budget for the whole year`,
        `${money(l.actual)} has been spent. The budget for all 12 months was ${money(l.year)}. Spending is at ${pct(l.actual / l.year)} of the full-year amount${left ? `, with ${count(left, 'month')} to go` : ''}.${trend(l)}`,
        'What was this money spent on, and is there extra income that covers it?', { ...card(l, 'over plan'), badge: `${pct(l.actual / l.year)} of the full-year budget used` });
    else if (matters(l) && l.diff > 0)
      f.add(l.diff >= large ? 'act' : 'watch', l.diff, `${l.name}: spending is ${size(l.diff)} over plan`,
        `${money(l.actual)} has been spent. The plan by now was ${money(l.plan)}.${trend(l)}`,
        'Is this a one-time cost, or will it continue?', card(l, 'over plan'));
    const planLeft = l.year - l.plan;
    if (left && planLeft >= large && planLeft / left >= 3 * Math.max(l.plan, 1) / report.month)
      f.add('watch', planLeft, `${l.name}: a large cost is still to come`,
        `The budget has ${money(planLeft)} for the last ${left === 1 ? 'month' : `${left} months`} of the year, but only ${money(l.plan)} for the first ${report.month}. Most of this cost is not in today’s totals yet.`,
        'Is this cost still expected, and when?', { icon: l.icon, name: l.name, figure: money(planLeft), note: `still to come by December`, visual: bullet(l) });
  }
  const under = costs.filter(l => matters(l) && l.diff < 0).sort((a, b) => a.diff - b.diff);
  if (under.length) {
    const saved = total(under.map(l => l.diff));
    f.add('watch', saved, `Spending is ${size(saved)} under plan in ${count(under.length, 'area')}`,
      `${under.map(l => `${l.name}: ${size(l.diff)}`).join('; ')}. This helps the bottom line today. It can be a real saving, or it can mean work is delayed or bills have not arrived.`,
      'Are these real savings, or will the costs come later?', { icon: 'pig', name: 'Underspending', figure: size(saved), note: 'less spent than planned', visual: { kind: 'bars', color: 'helps', rows: under.map(l => ({ icon: l.icon, name: l.name, value: -l.diff })) } });
  }
  for (const l of income.filter(matters)) {
    if (l.diff < 0) f.add(-l.diff >= large ? 'act' : 'watch', l.diff, `${l.name}: income is ${size(l.diff)} below plan`,
      `${l.actual ? `${money(l.actual)} has come in.` : 'Nothing has come in yet.'} The plan by now was ${money(l.plan)}.${trend(l)}`,
      'Is this money late, or is it not coming?', card(l, 'below plan'));
    else f.add('good', l.diff, `${l.name}: income is ${size(l.diff)} above plan`,
      `${money(l.actual)} has come in. The plan by now was ${money(l.plan)}.${trend(l)}`,
      'Will this continue, and does it bring extra costs?', card(l, 'above plan'));
  }
  if (net.monthActual < 0 && net.monthActual < net.monthBudget)
    f.add('watch', net.monthActual, `In ${month} alone, more went out than came in`,
      `Costs were ${size(net.monthActual)} more than income. The plan for the month was to be ${net.monthBudget < 0 ? 'behind' : 'ahead'} by ${size(net.monthBudget)}. One month like this is common. Several in a row need attention.`,
      'Was this caused by timing, such as a late payment?', { icon: 'calendar', name: `${month} alone`, figure: size(net.monthActual), note: 'more out than in', visual: { kind: 'bars', rows: [{ icon: 'in', name: 'In', value: revenue.monthActual, color: 'in' }, { icon: 'out', name: 'Out', value: expense.monthActual, color: 'out' }] } });
  if (other && Math.abs(other.actual) >= small)
    f.add('info', other.actual, 'Investments and the endowment are kept separate here',
      `The last line of the report, “Net Revenue”, also counts ${money(other.actual)} from investments and the endowment. Investment values go up and down, and endowment money often has rules on its use. This page leaves it out when it judges day-to-day results.`);

  // Every line's gap from plan, for each loaded report of this year. In January 0 the gap is 0.
  const trendChart = () => {
    const series = [...others.filter(o => o.type === 'actuals' && o.year === report.year && o.month < report.month), report].sort((a, b) => a.month - b.month);
    if (series.length < 2) return [];
    const lines = [...income, ...costs].filter(matters).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 8).map(l => ({
      ...l, helps: l.income ? l.diff >= 0 : l.diff <= 0,
      points: [{ month: 0, gap: 0 }, ...series.map(o => { const r = o.rows.find(x => x.code === l.code); return r && { month: o.month, gap: read(r).diff }; }).filter(Boolean)],
    }));
    return [{ kind: 'trend', title: 'Are the gaps getting bigger?', note: 'Above the middle line is more than plan. Below is less.', lines }];
  };
  const yearEnd = net.actual + net.year - net.plan;
  const better = net.diff >= 0;
  const findings = f.sorted();
  return {
    tab: `Results to ${month.slice(0, 3)} ${report.year}`,
    title: `Are we on budget? January to ${month} ${report.year}`,
    headline: net.actual >= 0 ? `${size(net.actual)} more came in than went out.` : `${size(net.actual)} more went out than came in.`,
    detail: Math.abs(net.diff) < small ? 'That is about what was planned.' : `That is ${size(net.diff)} ${better ? 'better' : 'worse'} than planned.`,
    tiles: [
      { icon: 'in', color: 'in', label: 'Money in', value: money(revenue.actual), visual: { ...bullet(revenue), color: 'in' }, tone: revenue.diff >= 0 ? 'good' : 'bad', status: `${size(revenue.diff)} ${revenue.diff >= 0 ? 'above' : 'below'} plan` },
      { icon: 'out', color: 'out', label: 'Money out', value: money(expense.actual), visual: bullet(expense), tone: expense.diff <= 0 ? 'good' : 'bad', status: `${size(expense.diff)} ${expense.diff <= 0 ? 'below' : 'above'} plan` },
      { icon: 'pig', label: 'Left over', value: money(net.actual), tone: better ? 'good' : 'bad', status: `${size(net.diff)} ${better ? 'better' : 'worse'} than plan`, note: `Plan by now: ${money(net.plan)}` },
      ...(left ? [{ icon: 'flag', label: 'Possible year-end', value: money(yearEnd), status: `If the last ${left === 1 ? 'month goes' : `${left} months go`} to plan`, note: `Budget: ${money(net.year)}` }] : []),
    ],
    key: 'bullet',
    findings,
    rule: `An item appears here when it is at least ${money(large)} away from plan (1% of planned spending so far), or at least ${money(small)} and 10% away from its own plan.`,
    charts: [{
      kind: 'flow', title: 'Where did the money come from, and where did it go?',
      income: income.map(l => ({ ...l, value: l.actual })), costs: costs.map(l => ({ ...l, value: l.actual })),
    }, {
      kind: 'gap', title: 'Where are we off plan?', up: 'more than plan', down: 'less than plan', same: 'On plan',
      groups: [['Money in', income, 1], ['Money out', costs, -1]].map(([name, lines, sign]) => ({
        name, rows: lines.filter(l => l.actual || l.plan || l.year).map(l => ({ ...l, helps: l.diff * sign >= 0, now: l.actual, then: l.plan })),
      })),
    }, ...trendChart()],
  };
}

// ------------------------------------------------------------- Yearly budget

function explainBudget(report, others) {
  const read = r => ({ ...named(r), code: r.code, months: values(r).slice(0, 12), year: values(r)[12] });
  const income = rowsOf(report, 'income').map(read), costs = rowsOf(report, 'cost').map(read);
  const revenue = row(report, 'revenue'), expense = row(report, 'expense'), net = row(report, 'netOperating');
  const start = row(report, 'cashStart'), end = row(report, 'cashEnd');
  const year = report.year, large = Math.max(1, expense[12] * 0.01);
  const last = others.find(o => o.type === 'budget' && o.year === year - 1);
  const f = collector();

  const inOut = { kind: 'bars', rows: [{ icon: 'in', name: 'In', value: revenue[12], color: 'in' }, { icon: 'out', name: 'Out', value: expense[12], color: 'out' }] };
  if (net[12] < 0) f.add('act', net[12], `The budget plans to spend ${size(net[12])} more than it brings in`,
    'The organization would need savings to cover the gap.', 'Is this gap planned on purpose, and which savings will pay for it?', { icon: 'pig', name: 'Planned loss', figure: size(net[12]), note: 'more out than in', visual: inOut });
  else f.add('good', net[12], `The budget plans to finish ${size(net[12])} ahead`,
    `That is ${pct(net[12] / revenue[12])} of planned income. It is the cushion if income falls short or costs rise.`, 'Is this cushion large enough?', { icon: 'pig', name: 'Planned cushion', figure: size(net[12]), note: `${pct(net[12] / revenue[12])} of income`, visual: inOut });

  const short = MONTHS.map((name, i) => ({ name, net: net[i] })).filter(m => m.net < 0);
  if (short.length) {
    const low = end && end.slice(0, 12).reduce((b, v, i, a) => v < a[b] ? i : b, 0);
    f.add('watch', total(short.map(m => m.net)), `${count(short.length, 'month')} planned with more going out than coming in`,
      `${list(short.map(m => `${m.name} (${size(m.net)})`))}. This is normal when income arrives unevenly.${end ? ` Money in the bank is expected to be lowest at the end of ${MONTHS[low]}, at ${money(end[low])}.` : ''}`,
      'Will there be enough money in the bank to get through these months?', { icon: 'calendar', name: 'Tight months', figure: `${short.length} of 12`, note: 'more out than in', visual: { kind: 'months', values: net.slice(0, 12) } });
  }
  const top = [...income].sort((a, b) => b.year - a.year)[0];
  if (top && top.year / revenue[12] >= 0.5) f.add('watch', top.year, `${pct(top.year / revenue[12])} of income depends on ${top.name.toLowerCase()}`,
    `${money(top.year)} of the ${money(revenue[12])} planned comes from this one type of income. If it is cut or paid late, the budget is at risk.`,
    'How much of this is already signed, and how much is still a hope?', { icon: top.icon, name: top.name, figure: pct(top.year / revenue[12]), note: 'of all income', visual: { kind: 'ring', share: top.year / revenue[12], color: 'in' } });
  const staff = costs.find(l => l.code === '7200');
  if (staff) f.add('info', 0, `${pct(staff.year / expense[12])} of spending is staff pay and benefits`,
    `This is ${money(staff.year)}. Pay is hard to cut quickly, so steady income matters.`);

  if (last) {
    const was = kind => row(last, kind)[12];
    const oldRows = new Map([...rowsOf(last, 'income'), ...rowsOf(last, 'cost')].map(r => [r.code, read(r).year]));
    const step = (now, then) => `${pct(Math.abs(now - then) / Math.max(1, then))} ${now >= then ? 'more' : 'less'}`;
    const up = expense[12] - was('expense'), inUp = revenue[12] - was('revenue');
    f.add(up > inUp && up > large ? 'watch' : 'info', up, `Compared with the ${last.year} budget: costs ${up >= 0 ? 'up' : 'down'} ${size(up)}, income ${inUp >= 0 ? 'up' : 'down'} ${size(inUp)}`,
      `Planned costs are ${step(expense[12], was('expense'))} than in ${last.year}. Planned income is ${step(revenue[12], was('revenue'))}.`,
      'What new work or prices explain the change?');
    const versus = (l, then, color) => ({ icon: l.icon, name: l.name, figure: `${l.year >= then ? '+' : '−'}${size(l.year - then)}`, note: `${step(l.year, then)} than last year’s budget`, visual: { kind: 'bars', rows: [{ name: String(last.year), value: then, color: 'forecast' }, { name: String(year), value: l.year, color }] } });
    for (const l of [...income.map(x => ({ ...x, isIncome: true })), ...costs]) {
      const then = oldRows.get(l.code), change = l.year - then;
      if (!then || Math.abs(change) < large || Math.abs(change) < then * 0.1) continue;
      if (l.isIncome) f.add(change > 0 ? 'watch' : 'act', change, `${l.name}: the plan counts on ${size(change)} ${change > 0 ? 'more' : 'less'} than last year’s budget`,
        `${money(l.year)} is planned, compared with ${money(then)} in the ${last.year} budget (${step(l.year, then)}).`,
        change > 0 ? 'What makes us confident this extra income will come?' : 'What replaces this income?', versus(l, then, 'in'));
      else f.add(change > 0 ? 'watch' : 'info', change, `${l.name}: ${size(change)} ${change > 0 ? 'more' : 'less'} than last year’s budget`,
        `${money(l.year)} is planned, compared with ${money(then)} in the ${last.year} budget (${step(l.year, then)}).`,
        change > 0 ? 'What does this extra spending pay for, or was it moved from another line?' : 'What will we stop doing, or was it moved to another line?', versus(l, then, 'out'));
    }
    const names = rep => new Set(rowsOf(rep, 'cost').filter(r => values(r)[12]).map(r => r.code));
    const a = names(report), b = names(last);
    const moved = [...new Set([...a, ...b])].filter(c => a.has(c) !== b.has(c)).map(c => NAMES[c]?.[0] ?? c);
    if (moved.length) f.add('info', 0, 'Some costs were sorted differently last year',
      `Listed in only one of the two budgets: ${list(moved)}. A line can look bigger or smaller because a cost moved. The totals are safe to compare.`);
  }
  const cash = others.find(o => o.type === 'cash' && o.year === year - 1);
  const cashEnd = cash && row(cash, 'cashEnd');
  if (start && cashEnd) f.add('info', 0, `The budget assumes ${money(start[0])} in the bank on January 1`,
    `The ${cash.year} cash flow report expects ${money(cashEnd[11])} at the end of December. That figure can include reserves and endowment money.`, 'Do both figures count the same accounts?');

  return {
    tab: `${year} budget`,
    title: `What is the plan for ${year}?`,
    headline: net[12] >= 0 ? `The plan is to bring in ${size(net[12])} more than is spent.` : `The plan is to spend ${size(net[12])} more than comes in.`,
    detail: `This is a plan, not a result.${last ? '' : ` Add the ${year - 1} budget too, to see what changed.`}`,
    tiles: [
      { icon: 'in', color: 'in', label: 'Planned money in', value: money(revenue[12]), note: last ? `${last.year} budget: ${money(row(last, 'revenue')[12])}` : '' },
      { icon: 'out', color: 'out', label: 'Planned money out', value: money(expense[12]), note: last ? `${last.year} budget: ${money(row(last, 'expense')[12])}` : '' },
      { icon: 'pig', label: 'Planned left over', value: money(net[12]), note: last ? `${last.year} budget: ${money(row(last, 'netOperating')[12])}` : '', tone: net[12] >= 0 ? 'good' : 'bad', status: net[12] >= 0 ? 'Income covers costs' : 'Costs are more than income' },
      ...(end ? [{ icon: 'bank', label: 'Lowest bank balance', value: money(Math.min(...end.slice(0, 12))), note: `Starting the year with ${money(start?.[0] ?? 0)}` }] : []),
    ],
    findings: f.sorted(),
    rule: last ? `A change from last year appears here when it is at least ${money(large)} (1% of planned spending) and 10% of the line.` : '',
    charts: [
      { kind: 'flow', title: 'Where will the money come from, and where will it go?', income: income.map(l => ({ ...l, value: l.year })), costs: costs.map(l => ({ ...l, value: l.year })) },
      ...(last ? [{ kind: 'gap', title: `What changed from the ${last.year} budget?`, up: 'more', down: 'less', same: 'No change', groups: [['Money in', income, 1, 'income'], ['Money out', costs, -1, 'cost']].map(([name, lines, sign, kind]) => {
        const then = new Map(rowsOf(last, kind).map(r => [r.code, read(r).year]));
        return { name, rows: lines.filter(l => l.year || then.get(l.code)).map(l => { const was = then.get(l.code) ?? 0; return { ...l, diff: l.year - was, helps: (l.year - was) * sign >= 0, now: l.year, then: was }; }) };
      }) }] : []),
      { kind: 'net', title: 'Which months are tight?', months: MONTHS.map((name, i) => ({ name, in: revenue[i], out: expense[i] })) },
      ...(end ? [{ kind: 'line', title: 'How much will be in the bank?', values: end.slice(0, 12) }] : []),
    ],
  };
}

// ----------------------------------------------------------------- Cash flow

function explainCash(report) {
  const revenue = row(report, 'revenue'), expense = row(report, 'expense'), net = row(report, 'netOperating');
  const actual = row(report, 'cashTotal') ?? [], end = row(report, 'cashEnd') ?? [];
  const known = actual.filter(v => v > 0).length; // months that already happened
  if (!known) throw new Error('No month with an actual cash balance was found in this cash flow report.');
  const at = known - 1, now = MONTHS[at];
  const parts = rowsOf(report, 'cashPart').map(r => ({
    key: /endow/i.test(r.label) ? 'endowment' : /bank/i.test(r.label) ? 'bank' : 'reserves', values: values(r),
  }));
  const pot = (key, i = at) => total(parts.filter(p => p.key === key).map(p => p.values[i]));
  const bank = pot('bank'), reserves = pot('reserves'), endowment = pot('endowment');
  const monthly = total(expense.slice(0, known)) / known;
  const cover = bank / monthly, coverAll = (bank + reserves) / monthly;
  const large = Math.max(1, monthly * 0.12); // the same 1% of a year's spending
  const f = collector();

  f.add(cover < 1 ? 'act' : cover < 3 ? 'watch' : 'good', bank * 10, `The bank account could pay about ${cover.toFixed(1)} months of bills`,
    `Costs average ${money(monthly)} a month, and ${money(bank)} is in the bank. ${reserves ? `With reserves added, it is about ${coverAll.toFixed(1)} months. ` : ''}Many nonprofits aim for 3 to 6 months.`,
    'What is our target, and when may we use reserves?', { icon: 'bank', name: 'Cash cushion', figure: `${cover.toFixed(1)} months`, note: 'of bills covered by the bank', visual: { kind: 'bars', rows: [{ icon: 'bank', name: 'Bank', value: bank, color: 'bank' }, { icon: 'out', name: 'Monthly bills', value: monthly, color: 'out' }] } });

  const ahead = MONTHS.map((name, i) => ({ name, net: net[i] })).slice(known);
  const short = ahead.filter(m => m.net < 0);
  if (short.length) f.add('watch', total(short.map(m => m.net)), `More money is expected to go out than come in during ${list(short.map(m => m.name))}`,
    `The expected gap is ${size(total(short.map(m => m.net)))}. The balance above has to cover it.`, 'Is there a plan if a payment to us arrives late?', { icon: 'calendar', name: 'Tight months ahead', figure: size(total(short.map(m => m.net))), note: `short in ${list(short.map(m => m.name))}`, visual: { kind: 'months', values: net.slice(0, 12), from: known } });
  for (const r of rowsOf(report, 'cost')) {
    const v = values(r), usual = total(v.slice(0, known)) / known;
    v.slice(known, 12).forEach((x, i) => {
      if (x >= large && x >= 3 * Math.max(usual, 1)) f.add('watch', x, `A large payment is expected in ${MONTHS[known + i]}`,
        `${named(r).name}: ${money(x)}. The average so far this year is ${money(usual)} a month.`, 'What is this payment for, and is the money set aside?', { icon: named(r).icon, name: named(r).name, figure: money(x), note: `expected in ${MONTHS[known + i]}`, visual: { kind: 'months', values: v.slice(0, 12), from: known, color: 'out' } });
    });
  }
  if (end[11] && known < 12) {
    const change = end[11] - actual[at];
    f.add(change < -large ? 'watch' : 'good', change, `Total cash is expected to ${change >= 0 ? 'rise' : 'fall'} by ${size(change)} by December`,
      `The forecast goes from ${money(actual[at])} at the end of ${now} to ${money(end[11])}. It is an estimate and depends on customers paying on time.`,
      'Which expected payments are least certain?', { icon: change >= 0 ? 'up' : 'down', name: 'Forecast to December', figure: `${change >= 0 ? '+' : '−'}${size(change)}`, note: 'change in total cash', visual: { kind: 'months', values: MONTHS.map((_, i) => i < known ? actual[i] : end[i]), from: known, color: 'bank' } });
  }
  const past = MONTHS.map((name, i) => ({ name, net: net[i] })).slice(0, known), negative = past.filter(m => m.net < 0);
  if (negative.length) {
    const worst = negative.reduce((a, b) => b.net < a.net ? b : a);
    f.add('info', 3, `Cash goes up and down a lot from month to month`,
      `In ${negative.length} of ${count(known, 'month')}, more went out than came in. The largest gap was ${size(worst.net)} in ${worst.name}. This often happens when work is done first and paid for later. It is why a cushion matters.`);
  }
  if (endowment) f.add('info', 2, `${money(endowment)} of the total is endowment money`,
    'Endowment money is usually meant to be kept and invested. Do not count on it for normal bills.');
  const extras = rowsOf(report, 'cashExtra').map(r => ({ label: r.label, sum: total(values(r)) })).filter(x => x.sum);
  if (extras.length) f.add('info', 1, 'Some money moved outside normal income and costs',
    `${extras.map(x => `${x.label}: ${size(x.sum)} ${x.sum < 0 ? 'out' : 'in'}`).join('. ')}. These change the cash balance but are not part of the regular income and cost lines.`);
  f.add('info', 5, 'Cash is not the same as budget results', 'An organization can be on budget and still run short of cash if customers pay late.');
  const nextIn = total(revenue.slice(12, 15)), nextOut = total(expense.slice(12, 15));
  if (nextIn > 0 && nextOut === 0) f.add('info', 4, 'Be careful with the “Total” column in this report',
    `It adds ${money(nextIn)} of income expected next January to March, but no costs for those months. That makes the year look ${money(nextIn)} better than it is. For January to December ${report.year} alone, the result is ${money(total(net.slice(0, 12)))}, not ${money(net[15])}.`);

  return {
    tab: `Cash to ${now.slice(0, 3)} ${report.year}`,
    title: `Can we pay our bills? Cash at the end of ${now} ${report.year}`,
    headline: `The bank covers about ${cover.toFixed(1)} months of bills.`,
    detail: '',
    gauge: { bank: cover, all: coverAll, monthly },
    tiles: [
      { icon: 'bank', color: 'bank', label: 'In the bank', value: money(bank), note: 'For everyday bills' },
      { icon: 'pig', color: 'reserves', label: 'In reserves', value: money(reserves), note: 'Savings for hard times' },
      { icon: 'lock', color: 'endowment', label: 'In the endowment', value: money(endowment), note: 'Usually not for everyday bills' },
      { icon: 'out', color: 'out', label: 'Average monthly bills', value: money(monthly), note: `January to ${now}` },
    ],
    findings: f.sorted(), rule: '',
    charts: [
      { kind: 'balance', title: 'How much cash is there?', 
        months: MONTHS.map((name, i) => i < known ? { name, bank: pot('bank', i), reserves: pot('reserves', i), endowment: pot('endowment', i) } : { name, forecast: end[i] ?? 0 }) },
      { kind: 'net', title: 'Is more coming in than going out?', months: MONTHS.map((name, i) => ({ name, in: revenue[i], out: expense[i], forecast: i >= known })) },
    ],
  };
}
