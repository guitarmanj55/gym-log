// Today: start a workout. The one in progress or up next, your other saved workouts, and one line
// for the week. Everything about progress lives in the Progress tab.
import { loadAll, startSession, listWorkouts } from '../db/workout.js';
import { getSettings } from '../db/db.js';
import { relativeDay, weeklyCounts } from '../lib/history.js';
import { backupStatus } from '../lib/backup.js';
import { nextSplit, splitLabel, upNextWorkout } from '../lib/profile.js';
import { groupLabel } from '../lib/library.js';
import { unlockAudio } from '../device.js';
import { getCloud } from '../cloud.js';
import { esc, longDate, toast, versionLine } from '../ui.js';

const timeOf = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function render(root) {
  const [all, settings, workouts] = await Promise.all([loadAll(), getSettings(), listWorkouts()]);
  const now = Date.now();
  const active = all.sessions.filter((s) => !s.endedAt).sort((a, b) => b.startedAt - a.startedAt)[0];

  let resume = '';
  if (active) {
    const items = all.bySession.get(active.id) || [];
    const logged = items.reduce((n, it) => n + it.sets.length, 0);
    resume = `
      <div class="card">
        <div class="eyebrow">Workout in progress</div>
        <div class="up-next">${esc(active.name || items[0]?.exercise?.name || 'Workout')}</div>
        <div class="kv"><div>Started</div><div>${timeOf(active.startedAt)}</div></div>
        <div class="kv"><div>Logged</div><div>${plural(items.length, 'exercise')} · ${plural(logged, 'set')}</div></div>
        <a class="btn btn-primary" href="#active" data-act="go">Resume workout</a>
      </div>`;
  }

  const lastDone = new Map(); // workoutId -> startedAt of the latest finished session (finished is newest first)
  for (const s of all.finished) if (s.workoutId && !lastDone.has(s.workoutId)) lastDone.set(s.workoutId, s.startedAt);

  const lastText = (w) => (lastDone.has(w.id) ? `Last done ${relativeDay(lastDone.get(w.id), now)}` : 'Not done yet');

  // One workout gets the big card and the only lime button; the rest are quiet rows.
  const next = active ? null : nextSplit(settings.splits, all.sets, all.exercises, now);
  const upNext = active ? null : upNextWorkout(workouts, lastDone, next?.split);
  const why = next && upNext && splitLabel(next.split).toLowerCase().replace(/\s/g, '') === upNext.name.toLowerCase().replace(/\s/g, '')
    ? (next.days === null ? `No ${groupLabel(next.split.main).toLowerCase()} logged yet` : `${groupLabel(next.split.main)} last trained ${next.days === 1 ? 'yesterday' : `${next.days} days ago`}`)
    : lastText(upNext || {});
  const upNextCard = upNext ? (() => {
    const names = upNext.exerciseIds.map((id) => all.exercises.get(id)?.name).filter(Boolean);
    return `
      <div class="card up-card">
        <div class="wo-head">
          <div class="note">Up next · ${esc(why)}</div>
          <a class="text-btn" href="#workout/${esc(upNext.id)}" aria-label="Edit ${esc(upNext.name)}">Edit</a>
        </div>
        <div class="wo-name">${esc(upNext.name)}</div>
        <div class="wo-ex">${names.length ? esc(names.join(', ')) : 'No exercises yet'}</div>
        <button type="button" class="btn btn-primary" data-act="start" data-id="${esc(upNext.id)}">Start workout</button>
      </div>`;
  })() : '';

  const others = workouts.filter((w) => w !== upNext);
  const otherRows = others.map((w) => `
    <div class="wo-line">
      <a class="wo-line-main" href="#workout/${esc(w.id)}" aria-label="Edit ${esc(w.name)}">
        <span class="wo-line-name">${esc(w.name)}</span>
        <small>${esc(lastText(w))}</small>
      </a>
      ${active ? '' : `<button type="button" class="chip-btn" data-act="start" data-id="${esc(w.id)}">Start</button>`}
    </div>`).join('');

  const workoutBlock = `
    ${upNextCard}
    <div class="stack">
      ${others.length ? `<div class="eyebrow">${upNext ? 'Other workouts' : 'Your workouts'}</div><div class="list">${otherRows}</div>` : ''}
      ${workouts.length ? '' : `
        <div class="card">
          <div class="lead">Make a workout for each kind of day you train, like Chest + Triceps or Back + Biceps. Pick its exercises once, then start it with one tap every time.</div>
        </div>`}
      <a class="btn ${workouts.length ? 'btn-secondary' : 'btn-primary'}" href="#workout/new">+ New workout</a>
      ${active ? '' : '<button type="button" class="text-btn" data-act="start-empty">Or start an empty workout</button>'}
    </div>`;

  const cloud = getCloud();
  const backup = backupStatus(settings, all.finished.length, now, cloud.lastAt);
  // With automatic backup on, only a failing upload is worth a warning (same rule as the tab dot).
  const needsBackup = cloud.key ? Boolean(cloud.error) : backup.overdue;
  const reminder = needsBackup && !active ? `
    <a class="banner warn" href="#profile/backup">
      <div class="dot"></div>
      <div>
        <div class="banner-title">${esc(cloud.key ? 'Automatic backup is failing' : backup.title)}</div>
        <div class="banner-sub">${esc(cloud.key ? cloud.error : `${backup.sub}. Tap to turn on automatic backup.`)}</div>
      </div>
    </a>` : '';

  const thisWeek = weeklyCounts(all.sessions.filter((s) => s.endedAt || s === active).map((s) => s.startedAt), now, 1)[0].count;

  root.innerHTML = `
    <div class="screen today">
      <div>
        <div class="date">${esc(`${settings.name ? `${settings.name}, ` : ''}${longDate(now)}`)}</div>
        <h1 class="title">Train</h1>
      </div>
      ${reminder}
      ${resume}
      ${workoutBlock}
      ${all.sessions.length ? `<div class="note week-line">${thisWeek ? `${plural(thisWeek, 'workout')} this week` : 'No workouts yet this week'}</div>` : versionLine()}
    </div>`;

  root.querySelector('[data-act=go]')?.addEventListener('click', unlockAudio);
  root.addEventListener('click', async (ev) => {
    const el = ev.target.closest('[data-act=start],[data-act=start-empty]');
    if (!el) return;
    unlockAudio(); // the tap that starts a workout also readies the rest-timer sound
    try {
      await startSession(el.dataset.id || null);
      location.hash = '#active';
    } catch (err) {
      toast(err.message || String(err), 5000);
    }
  });
}
