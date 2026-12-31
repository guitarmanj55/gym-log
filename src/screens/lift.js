// Progress. #lift lists every lift with its trend; #lift/<id> shows one: e1RM now, its chart
// (inline SVG), bests and the best set of each workout.
import { getAll, getSettings } from '../db/db.js';
import { e1rm } from '../lib/e1rm.js';
import { prSetIds, fmtSet, relativeDay } from '../lib/history.js';
import {
  RANGES, rangeStart, topSetPoints, changeLabel, chartGeometry, stallInfo, repBests, liftRows, sparkline,
} from '../lib/progress.js';
import { weeklyMuscleSets, fmtSetCount } from '../lib/feedback.js';
import { detailLine, musclesLine } from '../lib/exercise.js';
import { updateExercise } from '../db/workout.js';
import { detailFields, formAttrs, readDetails } from './exercise-form.js';
import { esc, toast, progressHead } from '../ui.js';

const RANGE_KEY = 'gymlog_range';
const SPARK_W = 72;
const SPARK_H = 28;

const remember = (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage blocked */ } };
const recall = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const dayMonth = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }).replace('Sept', 'Sep');

export async function render(root) {
  const [exercises, sets, settings] = await Promise.all([getAll('exercises'), getAll('sets'), getSettings()]);
  const id = location.hash.split('/')[1];
  const lift = id && exercises.find((e) => e.id === id);
  if (lift) renderLift(root, lift, sets);
  else renderList(root, exercises, sets, settings);
}

// ---------- every lift ----------

function renderList(root, exercises, sets, settings) {
  const now = Date.now();
  const rows = liftRows(exercises, sets, now);

  const subText = (r) => {
    if (r.stall) return `<span class="warn-text">Stalled, no new best in ${r.stall.sessions} sessions</span>`;
    return esc(r.change ? r.change.text : `Last trained ${relativeDay(r.latest.t, now)}`);
  };
  const rowHtml = (r) => {
    const line = sparkline(r.points, SPARK_W, SPARK_H);
    const value = r.equipment === 'bodyweight'
      ? `<span class="lift-set">${esc(fmtSet(r.latest.set, r.equipment))}</span>`
      : `<span class="lift-val" aria-label="Estimated one-rep max ${Math.round(r.latest.e1rm)} kilograms">${Math.round(r.latest.e1rm)}</span>`;
    return `
      <a class="lift-row" href="#lift/${esc(r.id)}">
        <span class="lift-main"><span class="lift-name">${esc(r.name)}</span><small>${subText(r)}</small></span>
        ${line ? `<svg class="spark" width="${SPARK_W}" height="${SPARK_H}" aria-hidden="true"><polyline points="${line}" class="c-line"/></svg>` : ''}
        ${value}
      </a>`;
  };

  root.innerHTML = `
    <div class="screen lift">
      ${progressHead('lift')}
      ${settings.goal ? `<div class="note">Goal: ${esc(settings.goal)}</div>` : ''}
      ${rows.length ? `
        <div class="list">${rows.map(rowHtml).join('')}</div>
        <div class="note">Estimated one-rep max (e1RM) in kg.</div>
        ${hardSets(sets, exercises, now)}`
      : '<div class="lead">Log a workout and each lift gets its trend here.</div>'}
    </div>`;
}

function hardSets(sets, exercises, now) {
  const muscles = weeklyMuscleSets(sets, new Map(exercises.map((e) => [e.id, e])), now);
  if (!muscles.rows.length && !muscles.unassigned) return '';
  const most = muscles.rows[0]?.sets || 1;
  return `
    <div class="stack">
      <div class="eyebrow">Hard sets this week</div>
      ${muscles.rows.length ? `<div class="muscles">
        ${muscles.rows.map((r) => `
          <div class="muscle-row">
            <div class="muscle-name">${esc(r.label)}</div>
            <div class="muscle-track"><div class="muscle-bar" style="width:${Math.round((r.sets / most) * 100)}%"></div></div>
            <div class="muscle-n">${fmtSetCount(r.sets)}</div>
          </div>`).join('')}
      </div>` : ''}
      <div class="note">Sets and back-offs, not warm-ups.${muscles.unassigned
        ? ` ${muscles.unassigned} ${muscles.unassigned === 1 ? 'set is' : 'sets are'} on lifts with no muscle group; open the lift and tap Edit to add one.` : ''}</div>
    </div>`;
}

// ---------- one lift ----------

function chart(points, name) {
  if (!points.length) return '<div class="chart-empty">No sets in this period.</div>';
  if (points.length === 1) return '<div class="chart-empty">One session in this period. A trend needs two.</div>';
  const g = chartGeometry(points);
  const label = `Estimated one-rep max for ${name} going from ${Math.round(points[0].e1rm)} to ${Math.round(points.at(-1).e1rm)} kilograms`;
  return `
    <svg class="chart" viewBox="0 0 350 150" width="100%" role="img" aria-label="${esc(label)}">
      ${g.grid.map((l) => `
        <line x1="10" y1="${l.y}" x2="340" y2="${l.y}" class="c-grid"/>
        <text x="10" y="${l.y - 5}" class="c-text">${l.label}</text>`).join('')}
      ${g.trend ? `<line x1="${g.trend.x1}" y1="${g.trend.y1}" x2="${g.trend.x2}" y2="${g.trend.y2}" class="c-trend"/>` : ''}
      <polyline points="${g.line}" class="c-line"/>
      ${points.length <= 12 ? g.dots.slice(0, -1).map((d) => `<circle cx="${d.x}" cy="${d.y}" r="2.5" class="c-dot"/>`).join('') : ''}
      <circle cx="${g.last.x}" cy="${g.last.y}" r="5" class="c-last"/>
      ${g.xLabels.map((l) => `<text x="${l.x}" y="146" text-anchor="${l.anchor}" class="c-text">${esc(l.label)}</text>`).join('')}
    </svg>`;
}

function renderLift(root, found, sets) {
  let lift = found;
  let range = RANGES.includes(recall(RANGE_KEY)) ? recall(RANGE_KEY) : '3M';
  let editing = false;
  const liftSets = sets.filter((s) => s.exerciseId === lift.id);
  const allPoints = topSetPoints(liftSets);
  const prs = prSetIds(liftSets);
  const bests = repBests(liftSets, [1, 3, 5, 8, 10]).filter((r) => r.set);

  function progress() {
    const points = allPoints.filter((p) => p.t >= rangeStart(range, Date.now()));
    const bw = lift.equipment === 'bodyweight';
    const change = changeLabel(points, range);
    const stall = bw ? null : stallInfo(allPoints);
    return `
      <div class="e1rm-row">
        <div>
          <div class="eyebrow">Estimated 1RM</div>
          <div class="e1rm-big"><span>${Math.round(allPoints.at(-1).e1rm)}</span><span class="unit">${bw ? 'kg added' : 'kg'}</span></div>
        </div>
        ${change ? `<div class="change-pill${change.diff < 0 ? ' down' : ''}">${esc(change.text)}</div>` : ''}
      </div>
      ${stall?.stalled ? `<div class="banner warn"><div class="dot"></div><div><div class="banner-title">Stalled: no new best in ${stall.sessions} sessions</div><div class="banner-sub">Best e1RM is ${stall.best} kg. Try one more rep at the same weight, or a lighter week.</div></div></div>` : ''}
      <div class="stack">
        <div class="segmented" role="group" aria-label="Time range">
          ${RANGES.map((r) => `<button type="button" data-act="range" data-range="${r}" aria-pressed="${r === range}">${r}</button>`).join('')}
        </div>
        ${chart(points, lift.name)}
      </div>
      <div class="recent">
        <div class="eyebrow">Bests, all time</div>
        ${bests.map((r) => `
          <div class="th-row">
            <div class="best-name">${r.reps === 1 ? 'Heaviest set' : `${r.reps} reps or more`}</div>
            <div class="th-left"><span class="muted">${dayMonth(r.set.completedAt)}</span><span class="th-set">${fmtSet(r.set, lift.equipment)}</span></div>
          </div>`).join('')}
      </div>
      ${points.length ? `
      <div class="recent">
        <div class="eyebrow">Best set each workout</div>
        ${[...points].reverse().map((p) => `
          <div class="th-row">
            <div class="th-left">
              <span class="th-date">${dayMonth(p.t)}</span>
              <span class="th-set">${fmtSet(p.set, lift.equipment)}</span>
              ${prs.has(p.set.id) ? '<span class="pr">PR</span>' : ''}
            </div>
            ${bw ? '' : `<div class="muted">e1RM ${Math.round(e1rm(p.set.weightKg, p.set.reps))}</div>`}
          </div>`).join('')}
      </div>` : ''}`;
  }

  function draw() {
    root.innerHTML = `
      <div class="screen lift">
        <a class="text-btn back-link" href="#lift">‹ All lifts</a>
        <div class="lift-head"><h1 class="title lib-title">${esc(lift.name)}</h1></div>
        <button type="button" class="ex-details" data-act="edit" aria-label="Edit details for ${esc(lift.name)}">
          <span class="ex-line">${esc(detailLine(lift))}${musclesLine(lift) ? ` · <span class="muted">${esc(musclesLine(lift))}</span>` : ''}</span>
          ${lift.setup ? `<span class="ex-setup">${esc(lift.setup)}</span>` : ''}
          <span class="ex-edit">Edit</span>
        </button>
        ${allPoints.length ? progress() : '<div class="lead">No sets logged for this lift yet. Its trend starts with the first one.</div>'}
      </div>
      ${editing ? `
        <div class="sheet-backdrop" data-act="close"></div>
        <div class="sheet" role="dialog" aria-label="Exercise details">
          <div class="sheet-head"><div class="eyebrow">Exercise details</div><button type="button" class="text-btn" data-act="close">Cancel</button></div>
          <form ${formAttrs()}>
            ${detailFields(lift, { open: true })}
            <button type="submit" class="btn btn-primary">Save details</button>
          </form>
        </div>` : ''}`;
  }

  root.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'edit') editing = true;
    else if (el.dataset.act === 'close') editing = false;
    else if (el.dataset.act === 'range') { range = el.dataset.range; remember(RANGE_KEY, range); }
    draw();
  });

  root.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    try {
      lift = await updateExercise(lift, readDetails(ev.target, lift));
      editing = false;
      toast('Details saved.');
      draw();
    } catch (err) {
      toast(err.message || String(err), 5000);
    }
  });

  draw();
}
