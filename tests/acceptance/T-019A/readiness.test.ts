import { describe, expect, it } from 'vitest';
import fixture from '../../../src/source/__fixtures__/base.json';
import { createGitHubSource } from '../../../src/source/github';
import { deriveOfficeView } from '../../../src/state/view';
import type { BoardStage } from '../../../src/state/types';
import { decide, replay } from '../../../runner/core/decide';
import type { RunEvent } from '../../../runner/core/types';
import demo from '../../../src/replay/demo.json';

const pr = fixture['/pulls/18'].body;
const base = pr.base.sha;
const moved = base.slice(0, 7) + 'a'.repeat(33);
const at = '2026-12-29T10:07:00Z';
const hold = { owner: 'second-builder', question: 'Wait for input', since: at };
const plan = { kind: 'plan', verdict: 'PLAN_OK', planRevision: 'p1' };
const code = { kind: 'code', verdict: 'APPROVED', pr: 18,
  headSha: pr.head.sha, baseSha: base, planRevision: 'p1' };
type Row = Record<string, unknown>;
type Options = {
  naming?: 'plan-tie' | 'code-tie' | 'padded';
  board?: Row; reviews?: Row[]; target?: (read: number) => string | null;
  branch?: string; mailboxMoves?: boolean; merged?: boolean;
};

// Serve immutable mailbox blobs and changing refs to the real office reader.
// PR.base.sha deliberately stays at the old SHA throughout every target move.
async function read(o: Options = {}) {
  const branch = o.branch ?? 'main';
  const paths: string[] = [];
  const files = new Map<string, string>();
  const trees = new Map<string, unknown>();
  for (const version of [1, 2]) {
    const task = { id: 'T-004', title: 'Reader', owner: 'builder', stage: 'review',
      branch: pr.head.ref, pr: 18, planRevision: 'p1', doneWhen: 'Show history',
      blocker: version === 2 ? hold : null, ...o.board };
    const tree: Row[] = [];
    function add(path: string, text: string) {
      const sha = String(version * 100 + tree.length).padStart(40, '0');
      tree.push({ path, type: 'blob', sha });
      files.set('/git/blobs/' + sha, text);
    }
    add('BOARD.md', ['```json', JSON.stringify(task), '```'].join('\n'));
    // Git tree order places 001.json before 1.json. Each body agrees with its own filename.
    if (o.naming === 'plan-tie' || o.naming === 'code-tie') {
      const conflict = o.naming === 'plan-tie'
        ? { ...plan, sequence: 1, verdict: 'PLAN_CHANGES' }
        : { ...code, sequence: 2, verdict: 'CHANGES' };
      add('reviews/astra/T-004/00' + conflict.sequence + '.json', JSON.stringify({
        task: task.id, reviewer: 'astra', publishedBy: 'yuvaraj', at, ...conflict,
      }));
    }
    (o.reviews ?? [plan, code]).forEach((review, i) => {
      const filename = String(i+1).padStart(o.naming === 'padded' ? 3 : 1, '0');
      add('reviews/astra/T-004/' + filename + '.json', JSON.stringify({
        task: task.id, sequence: i+1, reviewer: 'astra', publishedBy: 'yuvaraj', at, ...review,
      }));
    });
    trees.set('/git/trees/' + String(version).repeat(40) + '?recursive=1', { truncated: false, tree });
  }
  let targets = 0, refs = 0;
  const fallback: Record<string, {body: unknown}> = fixture;
  const source = createGitHubSource({
    owner: 'demo', repo: 'office', mailboxBranch: 'office/mailbox',
    expectedChecks: ['Unit tests','Acceptance tests'],
  }, {
    now: () => new Date(at),
    fetch: async input => {
      const path = String(input).replace('/auth/repos/demo/office','');
      paths.push(path);
      if (path === '/git/ref/heads/office/mailbox') {
        refs++;
        return Response.json({object:{sha:(o.mailboxMoves && refs > 1 ? '2' : '1').repeat(40)}});
      }
      if (path === '/git/ref/heads/' + branch) {
        targets++;
        const sha = o.target ? o.target(targets) : base;
        return sha === null ? new Response(null,{status:404}) : Response.json({object:{sha}});
      }
      if (path === '/pulls/18') return Response.json({...pr, base:{...pr.base, ref:branch},
        ...(o.merged ? {merged:true, state:'closed', merged_at:at} : {})});
      if (trees.has(path)) return Response.json(trees.get(path));
      if (files.has(path)) return new Response(files.get(path));
      if (fallback[path]) return Response.json(fallback[path]!.body);
      return new Response(null,{status:404});
    },
  });
  const state = await source.refresh();
  const view = deriveOfficeView(state);
  return {state, view, desk:view.desksById.builder!, targets, paths};
}

// Replay the approved runner cycle up to its final passing observation.
// Change the same single fact as in the office scenario and ask production decide().
function runner(change: Row) {
  const index = demo.events.findIndex(e => e.outcome?.status === 'ready');
  const events = structuredClone(demo.events.slice(0,index)) as unknown as RunEvent[];
  const observation = events.at(-1)!;
  if (observation.type !== 'step-finished') throw Error('missing observation');
  Object.assign(observation.result as Row, change);
  const step = decide(replay(events));
  if (step.kind !== 'stop') throw Error('expected terminal decision');
  return step.outcome.status;
}

const cases: [string, Options, Row, string][] = [
  ['complete evidence', {}, {}, 'ready'],
  ['same prefix, different target', {target:()=>moved}, {baseSha:moved}, 'blocked'],
  ['hold in review', {board:{blocker:hold}}, {blocker:hold.question}, 'paused'],
  ['todo', {board:{stage:'todo'}}, {stage:'todo'}, 'blocked'],
  ['tests', {board:{stage:'tests'}}, {stage:'tests'}, 'blocked'],
  ['new revision without verdict', {board:{planRevision:'p2'}}, {planRevision:'p2'}, 'blocked'],
  ['new plan with old code approval', {board:{planRevision:'p2'},
    reviews:[plan, code, {...plan,planRevision:'p2'}]}, {planRevision:'p2'}, 'blocked'],
];

describe('T-019A · readiness across the live office and the runner', () => {
  it.each(cases)('%s', async (_, options, change, expected) => {
    const status = runner(change);
    expect(status).toBe(expected);
    const {state,view,desk} = await read(options);
    expect(state.refresh.status).toBe('ok');
    expect(desk.approval.latestApproved?.headSha).toBe(code.headSha);
    expect(view.readyToInspect.map(item => item.taskId)).toEqual(status === 'ready' ? ['T-004'] : []);
  });

  it('uses the named branch twice and keeps the stale reviewed SHA as history', async () => {
    const {view,desk,targets,paths} = await read({branch:'release/rc',target:()=>moved});
    expect(targets).toBeGreaterThanOrEqual(2);
    expect(paths).not.toContain('/git/ref/heads/main');
    expect(view.readyToInspect).toEqual([]);
    expect(desk.approval.latestApproved).toMatchObject({baseSha:base});
    expect(desk.approval.status).not.toBe('approved-current');
    expect(desk.nextRole).toBe('builder');
  });

  it('restarts a torn target snapshot and uses the newer stable target', async () => {
    const {state,targets,view,desk} = await read({target:i=>i===1?base:moved});
    expect(targets).toBeGreaterThanOrEqual(4);
    expect(state.refresh.status).toBe('ok');
    expect(view.readyToInspect).toEqual([]);
    expect(desk.nextRole).toBe('builder');
  });

  it('withholds readiness on persistent drift', async () => {
    const {state,view} = await read({target:i=>i%2?base:moved});
    expect(state.refresh.status).toBe('failed');
    expect(view.readyToInspect).toEqual([]);
  });

  it('uses a hold that arrived during refresh', async () => {
    const {state,view,desk} = await read({mailboxMoves:true});
    expect(state.refresh.status).toBe('ok');
    expect(view.readyToInspect).toEqual([]);
    expect(desk.nextPerson).toBe('Second builder');
  });

  it.each(['legacy verdict','missing branch'])('%s leaves target evidence unknown', async kind => {
    const {state,view,desk} = await read(kind === 'legacy verdict'
      ? {reviews:[plan,{...code,baseSha:undefined}]} : {target:()=>null});
    expect(state.refresh.status).toBe('ok');
    expect(view.readyToInspect).toEqual([]);
    expect(desk.approval.latestApproved?.headSha).toBe(code.headSha);
    if (kind === 'legacy verdict') expect(Reflect.get(desk.approval.latestApproved!, 'baseSha')).toBeUndefined();
    expect(desk.approval.status).not.toBe('approved-current');
    expect(desk.nextRole).toBe('reviewer');
    expect(desk.approval.label+' '+desk.nextAction).toMatch(/unknown|missing|unverified|unavailable|not (known|recorded|found)|cannot|could not|no target/i);
  });

  it('flags a malformed reviewed target', async () => {
    const {view} = await read({reviews:[plan,{...code,baseSha:base.slice(0,7)}]});
    expect(view.readyToInspect).toEqual([]);
    expect(view.flaggedTasks.some(t=>t.taskId==='T-004')).toBe(true);
  });

  it.each(['todo','tests','plan','building','review','changes','blocked'] as BoardStage[])(
    'routes a %s hold to its actual owner', async stage => {
      const {desk,view} = await read({board:{stage,blocker:hold}});
      expect(view.readyToInspect).toEqual([]);
      expect(desk.nextPerson).toBe('Second builder');
      expect(desk.approval.latestApproved?.headSha).toBe(code.headSha);
    });

  it('the view itself handles an unresolved decider even without a reader warning', async () => {
    const {state} = await read();
    state.tasks[0]!.blocker = {...hold,owner:'departed'};
    const view = deriveOfficeView(state);
    expect(view.readyToInspect).toEqual([]);
    expect(view.desksById.builder!.nextRole).toBe('boss');
    expect(view.desksById.builder!.blockerLabel).toContain('departed');
  });

  it.each([
    ['no plan verdict',[code]],
    ['code has no revision',[plan,{...code,planRevision:undefined}]],
    ['later plan objection',[plan,code,{...plan,verdict:'PLAN_CHANGES'}]],
    ['later code objection',[plan,code,{...code,verdict:'CHANGES'}]],
    ['different reviewed head',[plan,{...code,headSha:'a'.repeat(40)}]],
  ] as [string,Row[]][])('withholds readiness for %s', async (_,reviews) => {
    const {view,desk} = await read({reviews});
    expect(view.readyToInspect).toEqual([]);
    expect(desk.approval.latestApproved).toBeTruthy();
  });

  it('routes a superseded plan to the reviewer', async () => {
    const {desk} = await read({board:{planRevision:'p2'}, reviews:[plan,code,{...plan,planRevision:'p2'}]});
    expect(desk.nextRole).toBe('reviewer');
  });

  it('still asks for the lesson on a merged PR with legacy evidence', async () => {
    const {view,desk} = await read({merged:true, reviews:[plan,{...code,baseSha:undefined}]});
    expect(view.readyToInspect).toEqual([]);
    expect(desk.nextAction).toMatch(/lesson/i);
    expect(desk.nextRole).toBe('boss');
  });

  it('does not fall back to an older p1 approval when a newer plan is rejected', async () => {
    const {view} = await read({reviews:[plan,code,{...plan,planRevision:'p2',verdict:'PLAN_CHANGES'}]});
    expect(view.readyToInspect).toEqual([]);
  });

  it('restores readiness after a new revision and its own code review', async () => {
    const {view} = await read({board:{planRevision:'p2'},
      reviews:[plan,code,{...plan,planRevision:'p2'},{...code,planRevision:'p2'}]});
    expect(view.readyToInspect.map(x=>x.taskId)).toEqual(['T-004']);
  });

  it('uses the target ref even when the PR payload still names an older base', async () => {
    const {view,targets} = await read({target:()=>moved,reviews:[plan,{...code,baseSha:moved}]});
    expect(targets).toBeGreaterThanOrEqual(2);
    expect(view.readyToInspect.map(x=>x.taskId)).toEqual(['T-004']);
  });
});

describe('T-019A · numeric verdict order', () => {
  it.each(['plan-tie', 'code-tie'] as const)('withholds readiness for %s', async naming => {
    const {view} = await read({naming});
    expect(view.readyToInspect).toEqual([]);
    expect(view.flaggedTasks.some(t => t.taskId === 'T-004')).toBe(true);
  });

  it('accepts a single unambiguous padded file per sequence', async () => {
    const {view} = await read({naming:'padded'});
    expect(view.readyToInspect.map(t => t.taskId)).toEqual(['T-004']);
  });
});
