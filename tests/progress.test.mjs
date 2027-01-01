import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true }
});
after(() => vite.close());
const { buildEntryFromExercise } = await vite.ssrLoadModule('/src/utils/workoutBuilder.ts');
const { planChanges, validQuantity } = await vite.ssrLoadModule('/src/utils/progress.ts');
const { summarizeEntryPerformance, generateMarkdownReport } = await vite.ssrLoadModule('/src/utils/export.ts');

const exercise = { id: 'a', name: '引体向上', defaultMode: 'reps', defaultRestSec: 90, trackLoad: true };
const plan = {
  id: 'day1-a', exerciseId: 'a', exerciseName: exercise.name, mode: 'reps', restSec: 45,
  targetSets: 3, initialLoad: '10', initialValue: '8', trackLoad: true
};

async function perform(values, item = plan) {
  const e = await buildEntryFromExercise(exercise, item);
  values.forEach((value, i) => {
    if (value != null) Object.assign(e.sets[i], { value, done: true });
  });
  return e;
}

test('planned empty cells and zero rest do not inherit another set or exercise default', async () => {
  const e = await perform([], { ...plan, restSec: 0, plannedSets: [{load:'10', value:'8'}, {}] });
  assert.equal(e.restSec, 0);
  assert.deepEqual(e.sets.map(s => [s.load, s.value]), [['10','8'],['','']]);
});

test('only unambiguous improvements are preselected', async () => {
  for (const [values, expected] of [
    [['9','8','8'],true], [['9','7','8'],false], [['9'],false], [['7','8','8'],false]
  ]) {
    const [change] = planChanges([plan], [await perform(values)]);
    assert.equal(change.suggested, expected);
  }
  const e = await perform(['7','8','8']);
  e.sets[0].load = '12';
  assert.equal(planChanges([plan], [e])[0].suggested, false);
  e.sets[0].value = '8';
  assert.equal(planChanges([plan], [e])[0].suggested, true);
  e.sets[0].load = '10';
  assert.equal(planChanges([plan], [e]).length, 0);
});

test('skipped rows keep their targets and original indices in history', async () => {
  const e = await perform([null,'9']);
  e.sets[0].value = '40';
  const [change] = planChanges([plan],[e]);
  assert.equal(change.suggested, false);
  assert.deepEqual(change.apply([plan])[0].plannedSets.map(s => s.value), ['8','9','8']);
  assert.equal(summarizeEntryPerformance(e), '第 2 组 10kg × 9 次');
});

test('changes apply independently to repeat exercises and to rest', async () => {
  const second = { ...plan, id:'day1-b', restSec:180 };
  const e = await perform(['9','8','8'],second);
  e.restSec = 120;
  const both = [plan,second];
  const changes = planChanges(both,[await perform([]), e]);
  const next = changes.find(c => c.suggested).apply(both);
  assert.equal(next[0],plan);
  assert.equal(next[1].restSec,180);
  assert.equal(next[1].plannedSets[0].value,'9');
  assert.equal(changes.find(c => !c.suggested).apply(next)[1].restSec,120);
});

test('extra sets are opt-in, including after a deletion', async () => {
  const e = await perform(['8','8','8']);
  e.sets.push({id:'extra',load:'10',value:'6',done:true});
  const [change] = planChanges([plan],[e]);
  assert.equal(change.suggested,false);
  assert.equal(change.apply([plan])[0].targetSets,4);
  e.sets.shift();
  assert.equal(planChanges([plan],[e])[0].suggested,false);
});

test('elapsed seconds survive formatting and single-day logs have no extrapolated frequency', () => {
  const cardio = {exerciseId:'run', exerciseName:'跑步', mode:'cardio',
    cardio:{durationMin:String(4/60),durationSec:4,done:true,distanceKm:'',param:'',note:''}};
  assert.equal(summarizeEntryPerformance(cardio),'4 秒');
  const session = {routineName:'跑步',startedAt:Date.now(),durationSec:4,entries:[cardio]};
  const report = generateMarkdownReport([session,{...session,entries:[]}],30);
  assert.match(report,/1 次/);
  assert.doesNotMatch(report,/次\/周/);
  const older = {...session,startedAt:Date.now()-86400000*20};
  assert.match(generateMarkdownReport([older,session],30),/0\.5 次\/周/);
});

test('empty, zero, negative and malformed reps are not results', () => {
  for (const bad of ['', ' ', '0', '-1', 'NaN', '2.5','1e2']) assert.equal(validQuantity(bad),false);
  assert.equal(validQuantity('12'),true);
});

test('reordering is optional and follows row IDs even when two exercises share a name', async () => {
  const second = { ...plan, id:'b', restSec:180 };
  const entries = [await perform(['9','8','8'], second), await perform(['8','8','8'])];
  const original = [plan,second];
  const changes = planChanges(original, entries);
  const order = changes.find(c => c.key === 'order');
  assert.equal(order.suggested, false);
  const progress = changes.find(c => c.suggested).apply(original);
  assert.deepEqual(progress.map(i => i.id), [plan.id,second.id]);
  const next = order.apply(progress);
  assert.deepEqual(next.map(i => i.id), [second.id,plan.id]);
  assert.equal(next[0].plannedSets[0].value,'9');
  assert.equal(next[0].restSec,180);
  assert.equal(next[1],plan);
});

test('reordering cannot silently add or drop other routine items', async () => {
  const second = { ...plan, id:'b' };
  const third = { ...plan, id:'c' };
  const original = [plan,second,third];
  const extra = await perform(['8']);
  extra.routineItemId = undefined;
  const changes = planChanges(original,[await perform([],third),extra,await perform([],plan)]);
  const order = changes.find(c => c.key === 'order');
  assert.deepEqual(order.apply(original),[third,second,plan]);
  const all = changes.reduce((list,c) => c.apply(list),original);
  assert.equal(all.length,3);
  assert.equal(all[0],third);
  assert.equal(all[2],plan);
  assert.equal(all[1].targetSets,1);
});
