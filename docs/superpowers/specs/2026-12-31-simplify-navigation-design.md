# Simplify gym-log: Train, Progress, Body, You

Date: 2026-12-31. Target release: v0.27. Status: waiting for Oli's approval.

Items marked **(call)** are proposals made while writing this up, not something Oli asked for.

## Why

The app grew one idea at a time and now feels cluttered. Oli opens it for two things: logging workouts and seeing progress. Those should be the first things on screen, with everything else a tap away or gone.

## Goals

- Start a workout from Today without scrolling.
- See every lift's trend in one tap from anywhere outside a workout.
- Log a set with fewer controls on screen.
- Show each stat in one place only.

## Non-goals

- No change to stored data: no `DB_VERSION` or `BACKUP_SCHEMA` bump, no migration.
- No new visual style. The v0.26 colours, type scale and corner sizes stay.
- No new features, and no change to the backup Worker or the Apple Health sync.

**It has failed if** logging a planned set takes more taps than today, or any logged workout, meal or weight can no longer be reached.

## Approaches

| | Trade-off |
|---|---|
| A. Tidy in place: keep the four tabs, trim each screen | Least to relearn, but lift trends stay a level down inside Train |
| **B. Progress tab: Train, Progress, Body, You (picked)** | The two main jobs each get a tab. Food moves, and takes one more scroll |
| C. Gym only: Train and Progress, food and weight off by default | Cleanest, but wrong if meals or weight are still logged |

Oli picked B after trying clickable mockups of all three.

## Navigation

| Tab | Routes | Contents |
|---|---|---|
| Train | `#today`, `#workout/...`, `#library/...` | Start a workout, edit saved workouts |
| Progress | `#lift`, `#lift/<id>`, `#history`, `#summary/<id>` | Switch at the top: Lifts, History |
| Body | `#body` | Weight, then food |
| You | `#profile`, `#profile/<section>` | Settings and backup |

- `#food` and `#health` open Body, so old links still work.
- The four-way switch on Train goes. The active workout still hides the tab bar.
- The summary shown after finishing a workout still returns to Today; opened from History, it returns to History. **(call)**

## Train (Today)

Top to bottom:

1. Date line and "Train".
2. Backup warning, only when a backup is failing or overdue (same rule as now).
3. The workout in progress with Resume, or the Up next card with Start workout.
4. Other workouts as rows, each with a quiet Start.
5. "+ New workout" and "Or start an empty workout".
6. One line: "2 workouts this week".

Removed from Today: goal, week dots, workouts-per-week bars, hard sets, no new best, not trained lately, recent best sets.

The library opens only from the workout editor and the active workout's exercise sheet. `#library` with no workout being built goes to Today, so the "Add to which workout?" chooser is removed. **(call)**

## Progress

### Lifts (`#lift`)

- The goal, if one is set, as a quiet line under the title. **(call:** it left Today, and this is what it measures against)
- One row per lift with a logged working set: name, change over the last 3 months, a small trend line and the latest e1RM.
- Most recently trained first. **(call)**
- A stalled lift says "Stalled, no new best in 4 sessions" in place of the change.
- With fewer than two sessions in the last 3 months, the row says when it was last trained and has no trend line.
- Bodyweight lifts show their latest best set, not an e1RM.
- "Hard sets this week" sits below the list. **(call:** it is the one Today block not shown anywhere else)

Removed: One lift / All lifts, Progress / Effort, and the combined all-lifts percentage and chart.

### One lift (`#lift/<id>`)

- "‹ All lifts" replaces the Change lift picker.
- Name, exercise details with Edit, e1RM with its change, the stalled notice, range switch and chart.
- Heaviest set and rep bests in one list, then best set each workout.
- Removed: the "Reps at x kg" and "Sets" tiles.

### History (`#history`)

Unchanged: weeks, search, and editing sets, names and dates.

## Active workout

Always visible: header with Finish, rest timer, the exercise's sets, kg and reps steppers, To failure, plates per side, "Last time 90 kg × 4", Log, "+ Set", More, and the next exercise.

- **To failure stays visible. (call:** the option Oli picked moved it behind More, but top sets often go to failure, so hiding it would add a tap to a common action)
- **More** opens in place under the sets: + Warm-up, + Back-off, the "beat last time" suggestions, and Remove this set. The last two show only when a planned set is selected. It closes after any choice, after logging, and on changing exercise.
- The three e1RM tiles go. The PR flash and "beat last time" message after logging stay.
- Editing a logged set still shows Save changes and Delete this set, with no change.
- **Add exercise sheet:** this workout's exercises, then your own lifts, then Browse exercise library. The new-exercise form is folded behind "New exercise". It opens unfolded when there are no saved lifts.

## Body (`#body`)

1. **Weight card:** the current weekly average and change, and "Add weight", which opens the date and kg fields in place.
2. **Apple Health tiles,** only when there are recent readings (same rule as now).
3. **Weight history,** folded: recent weigh-ins with Remove.
4. **Food:** the day switcher, which affects food only, then the day's total, what was eaten, portion, saved meals, and "Quick entry" and "+ New meal" as two buttons that each open their form in place.

The Apple Health sync status and details move to You › Backup and sync.

## You (`#profile`)

Three lifetime tiles (workouts, lifted, week streak), then a list. Each row shows its current state and opens its own page with "‹ You":

| Row | Page contents |
|---|---|
| Backup and sync | Everything in Backup today, plus Apple Health sync status and details |
| Training | Split, bar, step, plates, rest timer, sound |
| Food targets | Calories and protein |
| Name and goal | Name, goal |
| Appearance | Auto, Dark, Light |

Removed: the top-three lifts list, since Progress shows every lift. The backup dot on the tab stays, and the Backup row shows the same warning.

## Left to the builder

- `food.js` and `health.js` both listen for `data-act` clicks and both use `del`. Mount each in its own container inside Body so their handlers can't cross, and redraw one without wiping text being typed in the other.
- Rendering Body must not wait for the Health sync.
- Delete code and tests that nothing uses any more (`overview.js`, and any helper in `history.js` or `feedback.js` left without a caller).
- Pure logic for a lift row (change, stalled, sparkline points) goes in `src/lib/` with tests.

## Checks before release

- `node --test` passes, with tests for the lift-row logic.
- `tests/e2e.mjs` updated for the new tabs and the `#food`, `#health` and `#home` redirects, passing online and offline at 402 × 874 and in landscape.
- With seeded data at 402 × 874: Start workout is visible on Today without scrolling, no horizontal scroll, clean console.
- A planned set still logs in one tap; adding a back-off takes two.
- Existing workouts, meals and weights all still show after updating from v0.26.1.
- `SHELL` in `sw.js` matches the files, and the cache, version and `CLAUDE.md` notes are updated.
- Not testable here: how it feels on the iPhone itself.
