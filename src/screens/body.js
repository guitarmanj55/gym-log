// Body: weight, then food. Each half draws into its own container and listens only there, so saving
// one never redraws the other or wipes what is being typed in it.
import * as weight from './health.js';
import * as food from './food.js';

export async function render(root) {
  root.innerHTML = `
    <div class="screen">
      <h1 class="title">Body</h1>
      <section class="body-part health" aria-label="Weight"></section>
      <section class="body-part food" aria-label="Food"></section>
    </div>`;
  await Promise.all([
    weight.render(root.querySelector('.health')),
    food.render(root.querySelector('.food')),
  ]);
}
