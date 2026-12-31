// You: lifetime totals and a short list of settings pages. #profile is the list, #profile/<section>
// one page: backup (and Apple Health sync), training, food, about, appearance.
import { exportBackup, importBackup, getAll, getSettings, saveSettings, count } from '../db/db.js';
import { loadAll } from '../db/workout.js';
import { backupFileName, SPLIT_GROUPS } from '../db/schema.js';
import { backupStatus } from '../lib/backup.js';
import { parseAmount } from '../lib/history.js';
import { groupLabel } from '../lib/library.js';
import {
  BAR_OPTIONS, STEP_OPTIONS, REST_OPTIONS, PLATE_CHOICES, withCurrent, togglePlate, fmtRest, fmtVolume,
  lifetimeStats, splitLabel,
} from '../lib/profile.js';
import { unlockAudio, beep, setSoundOn } from '../device.js';
import { getCloud, connect, disconnect, listBackups, fetchBackup, backupNow, markBackedUp, pullHealth } from '../cloud.js';
import { esc, toast, fmtBytes, versionLine } from '../ui.js';

const THEMES = [['auto', 'Auto'], ['dark', 'Dark'], ['light', 'Light']];
const CHEVRON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
const fmtNum = (n) => String(Math.round(n * 100) / 100);

/** A row of single-choice buttons that saves `key` straight away. */
function choice(label, key, options, current, fmt = fmtNum) {
  return `
    <div class="field">
      <span class="field-label">${label}</span>
      <div class="segmented" role="group" aria-label="${label}">
        ${withCurrent(options, current).map((v) => `<button type="button" data-set="${key}" data-val="${v}" aria-pressed="${v === current}">${fmt(v)}</button>`).join('')}
      </div>
    </div>`;
}

// Each page: the row's title, what the row says about its current state, and the page itself.
const SECTIONS = {
  backup: {
    title: 'Backup and sync',
    state: ({ cloud, status }) => (cloud.key && cloud.error ? 'Automatic backup is failing' : `${status.title} · ${status.sub}`),
    warn: ({ cloud, status }) => (cloud.key ? Boolean(cloud.error) : status.overdue),
    html: backupHtml,
  },
  training: {
    title: 'Training',
    state: ({ settings }) => `Rest ${fmtRest(settings.restSec)}, bar ${fmtNum(settings.barWeightKg)} kg, ${settings.splits.length || 'no'} pairing${settings.splits.length === 1 ? '' : 's'}`,
    html: trainingHtml,
  },
  food: {
    title: 'Food targets',
    state: ({ settings }) => [
      settings.calorieTarget && `${settings.calorieTarget.toLocaleString('en-GB')} kcal`,
      settings.proteinTarget && `${settings.proteinTarget} g protein`,
    ].filter(Boolean).join(', ') || 'None set',
    html: foodHtml,
  },
  about: {
    title: 'Name and goal',
    state: ({ settings }) => [settings.name, settings.goal].filter(Boolean).join(' · ') || 'Not set',
    html: aboutHtml,
  },
  appearance: {
    title: 'Appearance',
    state: ({ theme }) => THEMES.find(([id]) => id === theme)[1],
    html: appearanceHtml,
  },
};

function listHtml(data) {
  const { stats } = data;
  return `
    <h1 class="title">You</h1>
    ${stats.sessions ? `
    <div class="tiles">
      <div class="tile"><div class="tile-label">Workouts</div><div class="tile-val">${stats.sessions}</div></div>
      <div class="tile"><div class="tile-label">Lifted</div><div class="tile-val">${fmtVolume(stats.volumeKg)}</div></div>
      <div class="tile"><div class="tile-label">Week streak</div><div class="tile-val">${stats.streak}</div></div>
    </div>` : ''}
    <div class="list">
      ${Object.entries(SECTIONS).map(([key, s]) => `
        <a class="nav-row" href="#profile/${key}">
          <span class="lift-main"><span class="lift-name">${s.title}</span><small class="${s.warn?.(data) ? 'warn-text' : ''}">${esc(s.state(data))}</small></span>
          ${CHEVRON}
        </a>`).join('')}
    </div>
    ${versionLine()}`;
}

function aboutHtml({ settings }) {
  return `
    <label class="field">
      <span class="field-label">Name</span>
      <input class="text-input" name="name" type="text" maxlength="30" autocomplete="off" autocapitalize="words" enterkeyhint="done" placeholder="Your name" value="${esc(settings.name)}">
    </label>
    <label class="field">
      <span class="field-label">Goal</span>
      <input class="text-input" name="goal" type="text" maxlength="80" autocomplete="off" enterkeyhint="done" placeholder="e.g. Bench 100 kg by March" value="${esc(settings.goal)}">
    </label>
    <div class="note">Your goal shows at the top of Progress.</div>`;
}

function trainingHtml({ settings }) {
  const plateList = [...new Set([...PLATE_CHOICES, ...settings.plates])].sort((a, b) => b - a);
  return `
    <div class="eyebrow">Training split</div>
    <div class="stack">
      ${settings.splits.length ? `<div class="list">
        ${settings.splits.map((p, i) => `<div class="list-row"><div>${esc(splitLabel(p))}</div><button type="button" class="text-btn" data-split-remove="${i}" aria-label="Remove ${esc(splitLabel(p))}">Remove</button></div>`).join('')}
      </div>` : ''}
      <div class="split-add">
        <select class="text-input" name="split-main" aria-label="Main group">${SPLIT_GROUPS.map((g) => `<option value="${g}">${groupLabel(g)}</option>`).join('')}</select>
        <span class="muted">+</span>
        <select class="text-input" name="split-support" aria-label="Supporting group">${SPLIT_GROUPS.map((g) => `<option value="${g}"${g === 'triceps' ? ' selected' : ''}>${groupLabel(g)}</option>`).join('')}</select>
      </div>
      <button type="button" class="btn btn-secondary" data-act="split-add">Add pairing</button>
      <div class="note">The pairings you train, like Chest + Triceps. Train suggests the one whose main group has waited longest.</div>
    </div>

    <div class="eyebrow">While lifting</div>
    <div class="stack">
      ${choice('Rest timer', 'restSec', REST_OPTIONS, settings.restSec, fmtRest)}
      <div class="toggle-row">
        <div>Rest timer sound</div>
        <button type="button" class="switch" role="switch" aria-checked="${settings.sound}" aria-label="Rest timer sound" data-act="sound"><span></span></button>
      </div>
      ${choice('Weight step (kg)', 'stepKg', STEP_OPTIONS, settings.stepKg)}
      ${choice('Bar weight (kg)', 'barWeightKg', BAR_OPTIONS, settings.barWeightKg)}
      <div class="field">
        <span class="field-label">Plates you have (kg)</span>
        <div class="lib-groups">
          ${plateList.map((p) => `<button type="button" class="chip-btn" data-plate="${p}" aria-pressed="${settings.plates.includes(p)}">${fmtNum(p)}</button>`).join('')}
        </div>
      </div>
    </div>`;
}

function foodHtml({ settings }) {
  return `
    <label class="field">
      <span class="field-label">Daily calories <span class="muted">optional</span></span>
      <input class="text-input" name="calorieTarget" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="e.g. 2300" value="${settings.calorieTarget ?? ''}">
    </label>
    <label class="field">
      <span class="field-label">Daily protein, grams <span class="muted">optional</span></span>
      <input class="text-input" name="proteinTarget" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="e.g. 160" value="${settings.proteinTarget ?? ''}">
    </label>
    <div class="note">Leave a target empty to log without one. Body shows what's left against it.</div>`;
}

function appearanceHtml({ theme }) {
  return `
    <div class="segmented" role="group" aria-label="Theme" data-theme-group>
      ${THEMES.map(([id, label]) => `<button type="button" data-theme-pick="${id}" aria-pressed="${id === theme}">${label}</button>`).join('')}
    </div>
    <div class="note">Auto follows your phone.</div>`;
}

function backupHtml({ cloud, status }) {
  return `
    <div class="banner ${status.overdue ? 'warn' : 'ok'}">
      <div class="dot"></div>
      <div>
        <div class="banner-title">${esc(status.title)}</div>
        <div class="banner-sub">${esc(status.sub)}</div>
      </div>
    </div>

    ${cloud.key ? `
    <div class="list">
      <div class="list-row"><div>Last upload</div><div>${cloud.lastAt ? esc(whenText(cloud.lastAt)) : 'Not yet'}</div></div>
      <div class="list-row"><div>Copies stored</div><div data-copies>…</div></div>
    </div>
    ${cloud.error ? `<div class="note warn-text">${esc(cloud.error)}</div>` : ''}
    <div class="stack">
      <button type="button" class="btn btn-primary" data-act="backup-now">Back up now</button>
      <button type="button" class="btn btn-secondary" data-act="show-copies">Restore a cloud copy</button>
      <div class="list" data-restore hidden></div>
    </div>` : `
    <div class="lead">Your training data lives only on this phone. Turn on automatic backup so a lost phone or cleared storage never costs you your history.</div>
    <div class="stack">
      <label class="field">
        <span class="field-label">Backup key</span>
        <input class="text-input" name="key" type="text" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" placeholder="xxxx-xxxx-xxxx-xxxx-xxxx">
      </label>
      <button type="button" class="btn btn-primary" data-act="connect">Turn on automatic backup</button>
      <div class="note">Keep the key in the Passwords app: it is all you need to restore everything on a new phone.</div>
    </div>`}

    <button type="button" class="text-btn" data-act="export">Save a backup file to Files</button>
    ${cloud.key ? '<button type="button" class="text-btn" data-act="disconnect">Turn off automatic backup on this phone</button>' : ''}
    <div class="note">Log workouts in the installed home-screen app. The same page opened in Safari keeps its own separate data.</div>

    <div class="stack">
      <div class="eyebrow">Apple Health sync</div>
      <div class="note" data-health-line>${esc(healthLine(cloud))}</div>
      <details class="more"><summary>Sync details</summary><pre class="note debug" data-health-debug></pre></details>
    </div>`;
}

function healthLine(cloud) {
  if (!cloud.key) return 'Uses the backup key. Turn on automatic backup first, then set up the sync on your phone.';
  if (cloud.healthError) return `Sync problem: ${cloud.healthError}`;
  return cloud.healthAt ? `Last checked ${whenText(cloud.healthAt)}.` : 'Not checked yet.';
}

export async function render(root) {
  const section = location.hash.split('/')[1];
  const page = Object.hasOwn(SECTIONS, section ?? '') ? SECTIONS[section] : null;
  const [settings, sessions, all] = await Promise.all([getSettings(), count('sessions'), page ? null : loadAll()]);
  const cloud = getCloud();
  const data = {
    settings, cloud,
    status: backupStatus(settings, sessions, Date.now(), cloud.lastAt),
    theme: globalThis.gymlogTheme?.get() || 'auto',
    stats: all && lifetimeStats(all.finished, all.sets, Date.now()),
  };
  // Built before the tap: iOS only allows the share sheet straight from a user gesture.
  const file = section === 'backup'
    ? new File([JSON.stringify(await exportBackup(), null, 1)], backupFileName(Date.now()), { type: 'application/json' }) : null;

  root.innerHTML = `
    <div class="screen">
      ${page ? `
        <a class="text-btn back-link" href="#profile">‹ You</a>
        <div class="lift-head"><h1 class="title lib-title">${page.title}</h1></div>
        ${page.html(data)}` : listHtml(data)}
    </div>`;

  const rerender = async () => {
    window.dispatchEvent(new Event('gymlog:backup-changed')); // lets the shell update the tab's overdue dot
    if (!root.isConnected) return; // left the page while something was saving
    const y = window.scrollY;
    await render(root);
    window.scrollTo(0, y);
  };
  const save = async (patch) => { await saveSettings(patch); await rerender(); };

  // Only the open page's controls exist, hence the ?. on each lookup below.
  for (const name of ['name', 'goal']) {
    root.querySelector(`input[name=${name}]`)?.addEventListener('change', (ev) => saveSettings({ [name]: ev.target.value }));
  }
  for (const name of ['calorieTarget', 'proteinTarget']) {
    root.querySelector(`input[name=${name}]`)?.addEventListener('change', async (ev) => {
      await saveSettings({ [name]: parseAmount(ev.target.value) });
      ev.target.value = (await getSettings())[name] ?? ''; // shows what was kept (out-of-range values clear)
    });
  }
  // On the fresh .screen, not root: root survives a re-render and would collect duplicate listeners.
  root.querySelector('.screen').addEventListener('click', (ev) => {
    const pick = ev.target.closest('[data-set]');
    if (pick) { save({ [pick.dataset.set]: Number(pick.dataset.val) }); return; }
    const plate = ev.target.closest('[data-plate]');
    if (plate) { save({ plates: togglePlate(settings.plates, Number(plate.dataset.plate)) }); return; }
    const gone = ev.target.closest('[data-split-remove]');
    if (gone) save({ splits: settings.splits.filter((_, i) => i !== Number(gone.dataset.splitRemove)) });
  });
  root.querySelector('[data-act=split-add]')?.addEventListener('click', () => {
    const main = root.querySelector('select[name=split-main]').value;
    const support = root.querySelector('select[name=split-support]').value;
    if (main === support) { toast('Pick two different groups.'); return; }
    if (settings.splits.some((p) => p.main === main && p.support === support)) { toast('That pairing is already there.'); return; }
    save({ splits: [...settings.splits, { main, support }] });
  });
  root.querySelector('[data-act=sound]')?.addEventListener('click', () => {
    const on = !settings.sound;
    setSoundOn(on);
    if (on) { unlockAudio(); beep(); } // this tap readies iOS audio, and the beep shows what it sounds like
    save({ sound: on });
  });

  root.querySelector('[data-theme-group]')?.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-theme-pick]');
    if (!btn) return;
    globalThis.gymlogTheme?.set(btn.dataset.themePick);
    for (const b of root.querySelectorAll('[data-theme-pick]')) b.setAttribute('aria-pressed', String(b === btn));
  });

  root.querySelector('[data-act=export]')?.addEventListener('click', async () => {
    const saved = await saveFile(file);
    if (!saved) return;
    await saveSettings({ lastBackupAt: Date.now() });
    toast('Backup file saved.');
    rerender();
  });

  // Checks Apple Health sync now, then shows the result; the network may be slow, so nothing waits for it.
  const healthEl = root.querySelector('[data-health-line]');
  if (healthEl) {
    const show = async () => {
      const now = getCloud();
      const days = await getAll('health');
      healthEl.textContent = healthLine(now);
      root.querySelector('[data-health-debug]').textContent = JSON.stringify({
        ...now, key: now.key ? 'set' : null, days: days.length,
        imported: days.filter((d) => Object.values(d.src || {}).includes('import')).length,
        newestDay: days.sort((a, b) => b.id.localeCompare(a.id))[0] || null,
      }, null, 1);
    };
    show();
    pullHealth().catch(() => {}).then(show); // a failure is kept in healthError, which show() reads
  }

  const on = (act, fn) => root.querySelector(`[data-act=${act}]`)?.addEventListener('click', async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    try { await fn(); } catch (err) { toast(err.message, 5000); } finally { btn.disabled = false; }
  });

  on('connect', async () => {
    const key = root.querySelector('input[name=key]').value;
    if (!key.trim()) { toast('Paste your backup key first.'); return; }
    const copies = await connect(key);
    if (!sessions && copies.length) {
      // A fresh phone: offer the newest copy straight away.
      const latest = copies[0];
      if (confirm(`Automatic backup is on. Restore the newest copy from ${whenText(latest.at)} (${latest.sessions} sessions)?`)) {
        await restore(latest.id);
        return;
      }
    }
    const result = await backupNow({ force: true });
    toast(result === 'uploaded' ? 'Automatic backup is on. First copy saved.' : 'Automatic backup is on.');
    rerender();
  });

  on('backup-now', async () => {
    const result = await backupNow({ force: true });
    toast(result === 'empty' ? 'Nothing to back up yet.' : 'Backed up.');
    rerender();
  });

  on('disconnect', async () => {
    if (!confirm('Stop backing up from this phone? Copies already in the cloud are kept.')) return;
    disconnect();
    rerender();
  });

  const restoreList = root.querySelector('[data-restore]');
  on('show-copies', async () => {
    restoreList.hidden = !restoreList.hidden;
    if (restoreList.hidden) return;
    restoreList.innerHTML = '<div class="list-row"><div>Loading…</div></div>';
    const copies = await listBackups();
    restoreList.innerHTML = copies.length ? copies.map((c) => `
      <div class="list-row">
        <div><div>${esc(whenText(c.at))}</div><div class="note">${c.sessions} session${c.sessions === 1 ? '' : 's'} · ${c.sets ?? 0} sets · ${fmtBytes(c.bytes)}</div></div>
        <button type="button" class="text-btn" data-restore-id="${esc(c.id)}" data-when="${esc(whenText(c.at))}">Restore</button>
      </div>`).join('') : '<div class="list-row"><div>No copies yet</div></div>';
  });
  restoreList?.addEventListener('click', async (ev) => {
    const btn = ev.target.closest('[data-restore-id]');
    if (!btn || btn.disabled) return;
    if (!confirm(`Replace everything on this phone with the copy from ${btn.dataset.when}?`)) return;
    btn.disabled = true;
    try { await restore(btn.dataset.restoreId); } catch (err) { toast(err.message, 5000); btn.disabled = false; }
  });

  async function restore(id) {
    const copy = await fetchBackup(id);
    // Keep what is on this phone as its own cloud copy first, so a restore never loses anything.
    if (cloud.key && sessions) {
      await backupNow({ force: true }).catch(() => {
        if (!confirm('Could not save the current data to the cloud first. Restore anyway?')) throw new Error('Restore cancelled.');
      });
    }
    const result = await importBackup(copy);
    toast(`Restored ${result.sessions} sessions and ${result.sets} sets.`);
    await markBackedUp();
    rerender();
  }

  // The copy count needs the network, so it fills in after the screen is shown.
  const copiesCell = root.querySelector('[data-copies]');
  if (copiesCell) {
    listBackups().then((c) => { copiesCell.textContent = c.length; }).catch(() => { copiesCell.textContent = 'Offline'; });
  }
}

function whenText(ms) {
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Share sheet where it can take files (iOS: Save to Files), otherwise a download. Resolves false if cancelled. */
async function saveFile(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (err) {
      if (err.name === 'AbortError') return false;
      // NotAllowedError etc.: fall through to a plain download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}
