# Simplify Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship v0.27 with four tabs (Train, Progress, Body, You), each stat in one place and fewer controls while logging.

**Architecture:** Same static ES modules and hash router. Progress is a list plus a page per lift in `lift.js`; Body mounts the weight and food screens in separate containers; You is one module that renders a list or one section.

**Tech Stack:** Plain ES modules, IndexedDB, `node --test`, shared Playwright kit.

**Spec:** `docs/superpowers/specs/2026-12-31-simplify-navigation-design.md`

## Global Constraints

- No build step or npm dependencies; relative paths only; every module in `SHELL`.
- No `DB_VERSION` or `BACKUP_SCHEMA` change.
- Existing type scale, colours and corner sizes; lime only for the next action, PRs, rest timer and the chart's latest point.
- Targets at least 44px, inputs at least 16px, no horizontal scroll at 402px.
- Oli chose inline execution by asking to start straight away. No subagents.

## Review Focus

- A bodyweight lift at 0 kg has a flat e1RM: it must not read as "Stalled" (Task 1 test).
- A lift last trained over 3 months ago still appears, with when it was trained and no trend line (Task 1 test).
- A lift with only warm-ups has no row and does not crash the list (Task 1 test).
- `#library` opened with no workout being built goes to Today, not a blank page (Task 5 e2e).
- Saving a weight must not wipe a half-typed quick food entry, or the reverse (Task 5 e2e).

### Task 1: Progress tab

**Files:** modify `src/lib/progress.js`, `src/lib/progress.test.js`, `src/screens/lift.js`, `src/screens/history.js`, `src/screens/summary.js`, `src/ui.js`, `src/app.js`, `index.html`, `sw.js`; delete `src/lib/overview.js`, `src/lib/overview.test.js`, `src/screens/overview.js`.

**Produces:**
- `liftRows(exercises, sets, now) -> [{id, name, equipment, latest, points, change, stall}]`, newest session first. `latest` is a `topSetPoints` point; `points` are those in the last 3 months; `change` is `changeLabel(points, '3M')`; `stall` is `stallInfo` when stalled, else null. Bodyweight: `change` and `stall` null, `points` empty.
- `sparkline(points, w, h) -> string` for an SVG polyline, `''` under two points.
- `progressHead(current)` in `ui.js`, replacing `trainHead`.

- [ ] Write failing tests for `liftRows` (order, change, stalled, old lift, warm-ups only, bodyweight at 0 kg) and `sparkline` (first and last x, highest value has the smallest y, flat series is centred). Run `node --test`, expect them to fail.
- [ ] Implement both; tests pass.
- [ ] `#lift` renders goal, rows, hard sets this week. `#lift/<id>` renders the lift page with "‹ All lifts"; an unknown id shows the list. "Bests, all time" is `repBests(sets, [1, 3, 5, 8, 10])`, with 1 labelled "Heaviest set".
- [ ] Tab bar: `today` Train, `lift` Progress, `body` Body, `profile` You. History links to `#summary/<id>/history`, whose Done returns to History.

### Task 2: Today and the library

**Files:** modify `src/screens/today.js`, `src/screens/library.js`, `src/lib/history.js`, `src/lib/feedback.js` and their tests.

- [ ] Today shows only the blocks in the spec, ending with "2 workouts this week" (singular for 1, "No workouts yet this week" for 0). The backup banner links to `#profile/backup`.
- [ ] The library redirects to `#today` with no draft; the workout chooser goes.
- [ ] Delete `weekStrip`, `recentTopSets`, `staleLifts`, `stalledLifts`, `liftStats` and their tests once nothing calls them.

### Task 3: Active workout

**Files:** modify `src/screens/active.js`, `index.html`.

- [ ] "Last time 90 kg × 4" line; e1RM tiles removed; To failure and plates stay.
- [ ] "+ Set" and "More" under the sets. More holds + Warm-up, + Back-off, beat-last-time chips and "Remove this set" (planned sets only). It closes after a choice, a log or a change of exercise.
- [ ] New-exercise form folded in the sheet, open when there are no saved lifts to add.

### Task 4: Body and You

**Files:** create `src/screens/body.js`; modify `src/screens/health.js`, `src/screens/food.js`, `src/screens/profile.js`, `src/lib/profile.js` and its test, `src/app.js`, `index.html`, `sw.js`.

**Produces:** `body.render(root)`, which awaits `health.render(el)` and `food.render(el)` on two separate containers. `#food` and `#health` map to it.

- [ ] Weight card with "Add weight" opening its fields; weight history folded; sync status removed from here.
- [ ] Food's "Quick entry" and "+ New meal" open one form at a time, keeping typed quick-entry text across redraws.
- [ ] You: three lifetime tiles and five rows; pages at `#profile/backup`, `/training`, `/food`, `/about`, `/appearance`. Backup includes the Health sync status and details.

### Task 5: Test and release

**Files:** modify `tests/e2e.mjs`, `index.html`, `sw.js`, `CLAUDE.md`.

- [ ] e2e covers the new tabs, old-link redirects, the library redirect, a full logged workout with More, each You page, and a weight and food entry with the cross-wipe check, online and offline.
- [ ] `node --test`, `node tests/e2e.mjs`, then a seeded pass at 402 × 874 with screenshots.
- [ ] Set `APP_VERSION` 0.27.0 and `CACHE` gymlog-v43, update `CLAUDE.md`, commit, push, check the live site.
