// The weight half of Body: this week's average, a form to add a weight, past weigh-ins in a fold.
// Steps, sleep, active energy and resting heart rate come from Apple Health sync (its status is in
// You, Backup and sync); without recent readings they simply don't show.
import { getAll, get, put, remove } from '../db/db.js';
import { dateInputValue, parseAmount, shortDate, relativeDay } from '../lib/history.js';
import {
  latestWeight, weightRows, recentWeight, weightChange, withManualWeight, withoutWeight, latestMetric, fmtSleep,
} from '../lib/health.js';
import { pullHealth } from '../cloud.js';
import { esc, toast } from '../ui.js';

const noon = (day) => new Date(`${day}T12:00:00`).getTime();

// The Apple Health numbers, each shown only when there is a reading in the last two weeks.
const METRIC_TILES = [
  ['steps', 'Steps', (v) => Math.round(v).toLocaleString('en-GB')],
  ['sleepMin', 'Sleep', fmtSleep],
  ['activeKcal', 'Active energy', (v) => `${Math.round(v).toLocaleString('en-GB')} kcal`],
  ['restingHr', 'Resting heart rate', (v) => `${Math.round(v)} bpm`],
];

export async function render(root) {
  const today = () => dateInputValue(Date.now());
  let days = [];
  let adding = false; // the "Add weight" form is open
  let historyOpen = false;
  let confirmDay = null; // weight waiting for a second tap to remove

  async function load() { days = await getAll('health'); }

  function draw() {
    const now = today();
    const avg = recentWeight(days, now, 7);
    const change = weightChange(days, now, 7);
    const last = latestWeight(days);
    const rows = weightRows(days, 14);
    const tiles = METRIC_TILES.map(([key, label, fmt]) => {
      const m = latestMetric(days, key, now, 14);
      return m ? `<div class="tile"><div class="tile-label">${label} · ${esc(relativeDay(noon(m.day), Date.now()))}</div><div class="tile-val">${esc(fmt(m.value))}</div></div>` : '';
    }).filter(Boolean);
    const changeText = change === null ? '' : change === 0 ? 'No change from the week before' : `${change > 0 ? '+' : '−'}${Math.abs(change)} kg on the week before`;

    root.innerHTML = `
      <div class="card">
        <div class="eyebrow">Weight</div>
        ${avg ? `
          <div class="food-total"><span class="big-kcal">${avg.kg}</span><span class="muted"> kg · ${avg.daysLogged === 1 ? 'last 7 days' : `average of ${avg.daysLogged} weigh-ins this week`}</span></div>
          ${changeText ? `<div class="note">${changeText}</div>` : ''}`
        : last ? `<div class="lead">Last weighed ${esc(shortDate(noon(last.day)))}: ${last.kg} kg. Nothing in the last 7 days.</div>`
        : '<div class="lead">No weight logged yet.</div>'}
        ${adding ? `
          <div class="food-quick">
            <label class="text-input date-pick"><span>Today</span><input data-field="date" type="date" max="${now}" value="${now}" aria-label="Date"></label>
            <input class="text-input" data-field="kg" type="text" inputmode="decimal" autocomplete="off" placeholder="kg" aria-label="Weight in kilograms">
          </div>
          <button type="button" class="btn btn-primary" data-act="save">Save weight</button>
          <button type="button" class="text-btn" data-act="cancel">Cancel</button>`
        : '<button type="button" class="btn btn-secondary" data-act="add">Add weight</button>'}
      </div>
      ${tiles.length ? `<div class="tiles tiles-wrap">${tiles.join('')}</div>` : ''}
      ${rows.length ? `
      <details class="more"${historyOpen ? ' open' : ''}>
        <summary data-act="history">Weight history</summary>
        <div class="list food-list">
          ${rows.map((r) => `
            <div class="food-row">
              <div class="food-main"><div class="food-name">${esc(shortDate(noon(r.day)))}</div></div>
              <div class="food-kcal">${r.kg}</div>
              <button type="button" class="text-btn${confirmDay === r.day ? ' danger' : ''}" data-act="del" data-day="${esc(r.day)}" aria-label="Remove weight for ${esc(r.day)}">${confirmDay === r.day ? 'Sure?' : 'Remove'}</button>
            </div>`).join('')}
        </div>
      </details>` : ''}`;
  }

  root.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    try {
      if (el.dataset.act === 'add') {
        adding = true;
        draw();
        root.querySelector('[data-field=kg]').focus();
      } else if (el.dataset.act === 'cancel') {
        adding = false;
        draw();
      } else if (el.dataset.act === 'history') {
        ev.preventDefault(); // the fold's state lives here, so a redraw keeps it
        historyOpen = !historyOpen;
        root.querySelector('details').open = historyOpen;
      } else if (el.dataset.act === 'save') {
        const kg = parseAmount(root.querySelector('[data-field=kg]').value);
        const day = root.querySelector('[data-field=date]').value;
        if (kg === null || kg < 20 || kg > 400) { toast('Enter your weight in kg'); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today()) { toast('Pick today or an earlier day'); return; }
        await put('health', withManualWeight(await get('health', day), day, Math.round(kg * 10) / 10));
        adding = false;
        await load();
        draw();
        toast('Weight saved', 1500);
      } else if (el.dataset.act === 'del') {
        if (confirmDay !== el.dataset.day) { confirmDay = el.dataset.day; draw(); return; }
        const kept = withoutWeight(await get('health', el.dataset.day));
        if (kept) await put('health', kept); else await remove('health', el.dataset.day);
        confirmDay = null;
        await load();
        draw();
      }
    } catch (err) {
      toast(err.message || String(err), 5000);
    }
  });

  // The date picker is the native one, shown as "Today" or "Wed 11 Nov" instead of 11/11/2026.
  root.addEventListener('change', (ev) => {
    if (ev.target.dataset.field !== 'date') return;
    const day = ev.target.value;
    ev.target.previousElementSibling.textContent = !day || day === today() ? 'Today' : shortDate(noon(day));
  });

  await load();
  draw();
  // Fetch whatever the phone has pushed since. Not awaited, and never redrawn over an open form.
  pullHealth().then(async (changed) => {
    if (!(changed > 0)) return;
    await load();
    if (!adding) draw();
  }).catch(() => {}); // You, Backup and sync shows the error
}
