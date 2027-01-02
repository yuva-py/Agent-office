import { it, expect } from 'vitest';
import { createLive } from '../../src/source/live';
import { deriveOfficeView } from '../../src/state/view';
import base from '../../src/source/__fixtures__/base.json';

const sha = base['/pulls/18'].body.head.sha;
const actions = 15368;
const custom = { name: 'build', appId: 77 };
type Rule = string | typeof custom;
function result(id: unknown, conclusion = 'success', slug = 'github-actions', name = 'build') {
  return { name, head_sha: sha, status: conclusion === 'running' ? 'in_progress' : 'completed',
    conclusion: conclusion === 'running' ? null : conclusion, app: id === null ? null : {id,slug} };
}
const pass = result(actions);
const other = result(77);
type Run = ReturnType<typeof result>;
function office(runs: Run[], expectedChecks: Rule[], repositories = {}, extra = 0) {
  const fixtures: Record<string, {body:unknown}> = base;
  const live = createLive({mailboxBranch:'office/mailbox', expectedChecks, repositories} as any,{
    fetch: async input => {
      const path = String(input).replace(/^\/auth\/repos\/demo\/[^/]+/, '');
      if(path.includes('/check-runs')) return Response.json({
        total_count:runs.length+extra, check_runs:runs.map((r,i)=>({...r,id:101+i})),
      });
      const hit=fixtures[path];
      if(!hit) return new Response(null,{status:404});
      return typeof hit.body==='string' ? new Response(hit.body) : Response.json(hit.body);
    },
  });
  return async (repo='demo/office')=>{
    live.choose(repo);
    await live.refresh();
    const state=live.current();
    return {state, ready:deriveOfficeView(state).readyToInspect.length===1};
  };
}

it('does not coerce a list into a trusted check name', async()=>{
  expect((await office([{...pass,name:['build'] as unknown as string}],['build'])()).ready).toBe(false);
});
it('refuses a contradictory zero count with one passing result',async()=>{
  expect((await office([pass],['build'],{},-1)()).ready).toBe(false);
});
it('keeps optional neutral evidence with its reporter',async()=>{
  const {state,ready}=await office([pass,result(77,'neutral','other','lint')],['build'])();
  expect(ready).toBe(true);
  expect(state.tasks[0]!.checks.some(c=>c.name==='lint' && c.appId===77 && c.counts===false)).toBe(true);
});
