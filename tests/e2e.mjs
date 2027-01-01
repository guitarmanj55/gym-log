// Phone + offline check on an iPhone 16 Pro viewport. Run: node tests/e2e.mjs
// The runner lives in the shared ../e2e-kit (Playwright + installed Edge); this app stays dependency-free.
// The tab walk covers the four tabs (Train, Progress, Body, You) on an empty app. `flow` then adds sample
// training data and goes through every screen and a whole workout; `offline` repeats the parts that write.
import { runPhoneCheck } from '../../e2e-kit/run.mjs';
import { fileURLToPath } from 'node:url';

const shot = (name) => fileURLToPath(new URL(`../../e2e-kit/out/gym-log/${name}.png`, import.meta.url));

// hash, title it must show, tab that must be highlighted, hash it must end on
const SCREENS = [
  ['today', 'Train', 'train'], ['home', 'Train', 'train'], ['library', 'Train', 'train', 'today'],
  ['workout/new', 'New workout', 'train'],
  ['lift', 'Progress', 'progress'], ['lift/bench', 'Bench press', 'progress'], ['lift/nope', 'Progress', 'progress'],
  ['history', 'Progress', 'progress'],
  ['body', 'Body', 'body'], ['food', 'Body', 'body'], ['health', 'Body', 'body'],
  ['profile', 'You', 'you'], ['profile/backup', 'Backup and sync', 'you'], ['profile/training', 'Training', 'you'],
  ['profile/food', 'Food targets', 'you'], ['profile/about', 'Name and goal', 'you'], ['profile/appearance', 'Appearance', 'you'],
];

/** Ten weeks of made-up training: bench climbing, row stalled, an old lift, a bodyweight lift. */
async function seed(page) {
  await page.evaluate(async () => {
    const db = await import(new URL('src/db/db.js', document.baseURI).href);
    const DAY = 86400000;
    const now = Date.now();
    const ex = (id, name, equipment, muscles) => ['exercises', { id, name, equipment, muscles, createdAt: now }];
    const out = [
      ex('bench', 'Bench press', 'barbell', ['chest']), ex('push', 'Triceps pushdown', 'cable', ['arms']),
      ex('row', 'Seated cable row', 'cable', ['back']), ex('pull', 'Pull-up', 'bodyweight', ['back']),
      ex('old', 'Single-leg Romanian deadlift with dumbbells', 'dumbbell', ['legs']),
      ['workouts', { id: 'w1', name: 'Chest + Triceps', exerciseIds: ['bench', 'push'], createdAt: 1 }],
      ['workouts', { id: 'w2', name: 'Back + Biceps', exerciseIds: ['row', 'pull'], createdAt: 2 }],
    ];
    const session = (n, daysAgo, workoutId, name, lifts) => {
      const at = now - daysAgo * DAY;
      out.push(['sessions', { id: `s${n}`, startedAt: at, endedAt: at + 3000000, workoutId, name }]);
      lifts.forEach(([exerciseId, sets], i) => {
        out.push(['sessionExercises', { id: `s${n}e${i}`, sessionId: `s${n}`, exerciseId, order: i }]);
        sets.forEach(([type, weightKg, reps], j) => out.push(['sets', {
          id: `s${n}e${i}x${j}`, sessionId: `s${n}`, sessionExerciseId: `s${n}e${i}`, exerciseId, type, weightKg, reps, completedAt: at + (i * 10 + j) * 60000,
        }]));
      });
    };
    session('old', 200, null, 'Legs', [['old', [['top', 24, 10]]]]);
    for (let w = 0; w < 10; w++) {
      const d = (9 - w) * 7;
      session(`a${w}`, d + 3, 'w1', 'Chest + Triceps', [
        ['bench', [['warmup', 40, 10], ['top', 75 + w * 1.25, 5], ['backoff', 62.5, 9]]], ['push', [['top', 25 + w, 10]]]]);
      session(`b${w}`, d + 1, 'w2', 'Back + Biceps', [
        ['row', [['warmup', 30, 10], ['top', w === 4 ? 65 : 60, 8]]], ['pull', [['top', 0, 6 + (w >> 1)]]]]);
    }
    await db.putMany(out);
    await db.saveSettings({ goal: 'Bench 100 kg by March', splits: [{ main: 'chest', support: 'triceps' }] });
  });
}

async function go(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(350);
}

async function screens(page, { check, warn, checkScreen }, where) {
  for (const [hash, title, tab, endsOn = hash] of SCREENS) {
    await go(page, hash);
    const info = await page.evaluate(() => {
      const small = [...document.querySelectorAll('button, a[href], summary')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && (r.height < 44 || r.width < 44);
      });
      return {
        title: document.querySelector('.title')?.textContent || '', hash: location.hash.slice(1),
        tab: document.querySelector('#tabs a[aria-current]')?.dataset.tab,
        scrollW: document.documentElement.scrollWidth, w: innerWidth,
        small: small.slice(0, 4).map((el) => (el.textContent || el.getAttribute('aria-label')).trim().slice(0, 20)).join(', '),
      };
    });
    const ok = info.title === title && info.tab === tab && info.hash === endsOn && info.scrollW <= info.w;
    check(`${where} · #${hash}: "${title}", ${tab} tab, fits the width`, ok, JSON.stringify(info));
    warn(`${where} · #${hash}: tap targets ≥44px`, !info.small, info.small);
    if (where === 'online') {
      await checkScreen(`#${hash}`);
      await page.screenshot({ path: shot(`screen-${hash.replace('/', '-')}`), fullPage: true });
    }
  }
}

async function progress(page, { check }) {
  await go(page, 'lift');
  const rows = await page.locator('.lift-row').allInnerTexts();
  const row = (name) => rows.find((r) => r.includes(name)) || '';
  check('Progress lists every lift', rows.length === 5, String(rows.length));
  check('a climbing lift shows its change', /\+\d+ kg in 3 months/.test(row('Bench')), row('Bench'));
  check('a stalled lift says so', row('cable row').includes('Stalled, no new best in 5 sessions'), row('cable row'));
  check('an old lift shows when it was last trained', row('Romanian').includes('Last trained'), row('Romanian'));
  check('a bodyweight lift shows its set', row('Pull-up').includes('BW × 10') && !row('Pull-up').includes('Stalled'), row('Pull-up'));
  await page.click('.lift-row:has-text("Bench press")');
  await page.waitForTimeout(350);
  check('a lift opens with its chart and bests', (await page.locator('svg.chart').count()) === 1 && (await page.innerText('.screen')).includes('Heaviest set'));
  await page.click('.back-link');
  await page.waitForTimeout(350);
  check('"All lifts" goes back to the list', (await page.locator('.lift-row').count()) === 5);
  await go(page, 'history');
  await page.locator('.hist-main').first().click();
  await page.click('.hist-actions a');
  await page.waitForTimeout(350);
  await page.click('a:text-is("Done")');
  await page.waitForTimeout(350);
  check('a summary opened from History returns there', page.url().endsWith('#history'), page.url());
}

/** A whole workout from Today: planned sets, More, the library, Finish. */
async function workout(page, { check, checkScreen }, where) {
  const sets = () => page.locator('.set-row').count();
  await go(page, 'today');
  const start = page.locator('[data-act=start]').first();
  const box = await start.boundingBox();
  const bar = await page.locator('#tabs').boundingBox();
  check(`${where}: Start workout is on screen without scrolling`, box.y + box.height <= bar.y, `${box.y + box.height} > ${bar.y}`);
  await start.click();
  await page.waitForSelector('.set-editor');
  check(`${where}: last time is shown`, /Last time/.test(await page.innerText('.wk-last')), await page.innerText('.wk-last'));
  if (where === 'online') { await checkScreen('workout under way'); await page.screenshot({ path: shot('active') }); }

  await page.click('[data-act=log]');
  await page.waitForTimeout(400);
  check(`${where}: a planned set logs in one tap`, (await page.locator('.set-row.done').count()) === 1);

  const before = await sets();
  await page.click('[data-act=more]');
  check(`${where}: More opens`, await page.isVisible('#wk-more'));
  if (where === 'online') await page.screenshot({ path: shot('active-more'), fullPage: true });
  await page.click('#wk-more [data-act=add-backoff]');
  check(`${where}: + Back-off adds a set and closes More`, (await sets()) === before + 1 && !(await page.isVisible('#wk-more')), `${before} -> ${await sets()}`);
  check(`${where}: To failure is on the editor`, await page.isVisible('.set-editor [data-act=failure]'));
  await page.click('[data-act=more]');
  await page.click('#wk-more [data-act=remove-plan]');
  check(`${where}: Remove this set takes it away again`, (await sets()) === before, `${await sets()}`);

  await page.click('.wk-title');
  check(`${where}: the new-exercise form starts folded`, !(await page.isVisible('.sheet [name=name]')));
  if (where === 'online') { await checkScreen('exercise sheet'); await page.screenshot({ path: shot('active-sheet') }); }
  await page.click('[data-act=browse-library]');
  await page.waitForSelector('.lib-add');
  await page.locator('.lib-add:not(.done)').first().click();
  await page.waitForTimeout(400);
  await page.click('.lib-banner a');
  await page.waitForSelector('.wk-title');
  await page.click('.wk-title');
  check(`${where}: a library lift joins the workout`, (await page.locator('.sheet-row').count()) >= 3, String(await page.locator('.sheet-row').count()));
  await page.click('.sheet-head [data-act=close-sheet]');

  await page.click('[data-act=finish]');
  await page.waitForTimeout(500);
  check(`${where}: Finish shows the summary`, (await page.innerText('.title')) === 'Workout done', await page.innerText('.title'));
  await page.click('a:text-is("Done")');
  await page.waitForTimeout(350);
  check(`${where}: Done returns to Today, counted this week`, /\d+ workouts? this week/.test(await page.innerText('.week-line')), page.url());
}

async function body(page, { check }, where) {
  const kg = where === 'online' ? '81.5' : '81.7';
  await go(page, 'body');
  await page.click('[data-act=open-quick]');
  await page.fill('[data-field=q-name]', `e2e ${where} lunch`);
  await page.fill('[data-field=q-kcal]', '640');
  await page.click('[data-act=add]');
  await page.fill('[data-field=kg]', kg);
  await page.click('[data-act=save]');
  await page.waitForTimeout(400);
  check(`${where}: a weight is saved`, /81\.[5-7]/.test(await page.innerText('.health')), await page.innerText('.health'));
  check(`${where}: saving a weight keeps the food being typed`, (await page.inputValue('[data-field=q-kcal]')) === '640');
  await page.click('[data-act=add]');
  await page.fill('[data-field=kg]', '80');
  await page.click('[data-act=quick]');
  await page.waitForTimeout(400);
  check(`${where}: a quick entry is logged`, (await page.innerText('.food')).includes(`e2e ${where} lunch`));
  check(`${where}: logging food keeps the weight being typed`, (await page.inputValue('[data-field=kg]')) === '80');
  await page.click('[data-act=cancel]');
  await page.click('[data-act=history]');
  check(`${where}: weight history unfolds`, (await page.innerText('.health')).includes(kg));
  if (where === 'online') await page.screenshot({ path: shot('body-filled'), fullPage: true });
}

async function settings(page, { check }) {
  await go(page, 'profile/training');
  await page.click('[data-set=restSec][data-val="90"]');
  await page.waitForTimeout(300);
  await go(page, 'profile');
  check('a changed setting shows on its row', (await page.innerText('.nav-row[href$=training]')).includes('Rest 90s'), await page.innerText('.nav-row[href$=training]'));
}

await runPhoneCheck({
  name: 'gym-log',
  appDir: fileURLToPath(new URL('..', import.meta.url)),
  port: 9123, // e2e port = dev port + 1000, so it never collides with a running dev server
  path: '/#today',
  tabs: '#tabs a',
  // Back to Train afterwards: the offline reload lands on this hash.
  flow: async (page, ctx) => {
    page.on('dialog', (d) => d.accept());
    await seed(page);
    await screens(page, ctx, 'online');
    await progress(page, ctx);
    await workout(page, ctx, 'online');
    await body(page, ctx, 'online');
    await settings(page, ctx);
    await go(page, 'today');
  },
  offline: async (page, ctx) => {
    await screens(page, ctx, 'offline');
    await workout(page, ctx, 'offline');
    await body(page, ctx, 'offline');
    await go(page, 'lift');
  },
});
