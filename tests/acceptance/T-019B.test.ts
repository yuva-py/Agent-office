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

const cases: [string,Run[],boolean,Rule[]?][] = [
  ['Actions',[pass],true],
  ['renamed Actions',[result(actions,'success','renamed')],true],
  ['wrong ID with matching slug',[other],false],
  ['no app',[result(null)],false],
  ['only slug',[result(undefined)],false],
  ['string ID',[result('15368')],false],
  ['no results',[],false],
  ['untrusted failure',[pass,result(77,'failure')],true],
  ['untrusted pending',[result(77,'running'),pass],true],
  ['optional failure',[pass,result(actions,'failure','github-actions','lint')],true],
  ['alternative provider',[other],true,[custom]],
  ['alternative required',[pass],false,[custom]],
  ['two providers, one missing',[pass],false,['build',custom]],
  ['two providers, both present',[pass,other],true,['build',custom]],
  ['trusted failure first',[result(actions,'failure'),pass],false],
  ['trusted pending last',[pass,result(actions,'running')],false],
  ['trusted skipped',[result(actions,'skipped')],false],
  ['trusted neutral',[result(actions,'neutral')],false],
];
it.each(cases)('%s',async (_,runs,ready,rules)=>{
  const actual=await office(runs,rules??['build'])();
  expect(actual.ready).toBe(ready);
});
it('keeps a wrong provider visible and the required check missing',async()=>{
  const {state}=await office([other],['build'])();
  const checks=state.tasks[0]!.checks;
  expect(checks).toContainEqual(expect.objectContaining({appId:77,counts:false}));
  expect(checks.some(c=>c.status==='missing')).toBe(true);
});
it('replaces defaults per repo and resets them when switching back',async()=>{
  const read=office([other],['build'],{'demo/custom':{expectedChecks:[custom]}});
  for(const [repo,ready] of [['demo/office',false],['demo/custom',true],['demo/office',false]] as const)
    expect((await read(repo)).ready).toBe(ready);
});
it('rejects another head sharing seven characters',async()=>{
  expect((await office([{...pass,head_sha:sha.slice(0,7)+'a'.repeat(33)}],['build'])()).ready).toBe(false);
});
it('withholds readiness on a truncated response',async()=>{
  expect((await office([pass],['build'],{},1)()).ready).toBe(false);
});
