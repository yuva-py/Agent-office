import { afterEach, describe, expect, it, vi } from 'vitest';
import demo from './demo.json';
import { renderEvidence, renderExhibit, renderRoomText } from './exhibit';
import type { Recording } from './recording';
import { storySteps } from './story';

const recording = demo as unknown as Recording;
const steps = storySteps(recording);
const byId = Object.fromEntries(steps.map((step) => [step.id, step]));

describe('storySteps', () => {
  it('tells every event of the log exactly once and in order', () => {
    expect(steps.flatMap(({ events }) => events)).toEqual(recording.events);
  });

  it('names who acts next, and marks that as worked out', () => {
    expect(steps.map(({ nextActor }) => nextActor)).toEqual([
      'builder', 'reviewer', 'reviewer', 'builder', 'reviewer', 'boss', null, 'boss', 'boss',
    ]);
    for (const { id, facts } of steps) {
      expect(facts.filter(({ inferred }) => inferred).map(({ label }) => label)).toEqual(
        id === 'published' ? ['Published by', 'Acts next'] : ['Acts next'],
      );
    }
  });

  it('asks nothing of the person while the agents work', () => {
    for (const id of ['task', 'built', 'review', 'rejected', 'fixed', 'published']) {
      const { view } = byId[id]!;
      expect(view.desksById['boss-office'].roomBubble).toBe('No action for you');
      expect([...view.readyToInspect, ...view.decisionsNeeded]).toEqual([]);
    }
  });

  it('marks the line that the finding names, in the rejected commit', () => {
    const { exhibit } = byId.rejected!;
    if (exhibit.kind !== 'code') throw new Error('no code');
    expect(exhibit.files[0]!.lines.filter(({ kind }) => kind === 'marked')).toEqual([
      { number: 2, text: '  reviewed.slice(0, 7) !== head.slice(0, 7);', kind: 'marked' },
    ]);
  });

  it('keeps the approved commit and shows that only main changed at the end', () => {
    const states = (id: string) => {
      const { exhibit } = byId[id]!;
      return exhibit.kind === 'conditions' ? exhibit.conditions.map(({ state }) => state) : [];
    };
    expect(states('approved')).toEqual(['yes', 'waiting', 'waiting', 'yes']);
    expect(states('published')).toEqual(['yes', 'yes', 'waiting', 'yes']);
    expect(states('was-ready')).toEqual(['yes', 'yes', 'yes', 'yes']);
    expect(states('outdated')).toEqual(['yes', 'yes', 'old', 'no']);
    expect(byId.outdated!.facts).toContainEqual({
      label: 'Approved commit, unchanged', value: byId.approved!.headSha,
    });
  });

  it('gives the room no task and no address that could become a link', () => {
    for (const { view } of steps) {
      expect(view.desks.every(({ task }) => task === null)).toBe(true);
      expect(view.repoUrl).toBe('');
      expect(JSON.stringify(view)).not.toMatch(/https?:/);
    }
  });
});

/** Just enough of a page to see what becomes an element and what stays text. */
class FakeNode {
  children: (FakeNode | string)[] = [];
  className = '';
  scope = '';
  constructor(readonly tag: string) {}
  setAttribute() {}
  append(...nodes: (FakeNode | string)[]) { this.children.push(...nodes); }
  set textContent(text: string) { this.children = [text]; }
  get textContent(): string {
    return this.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join('');
  }
  set innerHTML(_: string) { throw new Error('Text was used as markup.'); }
  tags(): string[] {
    return [this.tag, ...this.children.flatMap((child) => (typeof child === 'string' ? [] : child.tags()))];
  }
}

describe('what an agent wrote', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is shown as text, whatever it looks like', () => {
    vi.stubGlobal('document', { createElement: (tag: string) => new FakeNode(tag) });
    const markup = '<img src=x onerror=alert(1)><a href="https://example.com">';
    // The loader refuses this. The renderer must be safe without it
    const hostile = structuredClone(recording);
    for (const { files } of hostile.code) for (const file of files) file.text = markup + file.text;
    const raw = JSON.stringify(hostile).replaceAll('Two different commits', JSON.stringify(markup).slice(1, -1));
    const root = new FakeNode('div');
    for (const step of storySteps(JSON.parse(raw))) {
      root.append(
        renderExhibit(step.exhibit) as unknown as FakeNode,
        ...(renderEvidence(step) as unknown as FakeNode[]),
        ...(renderRoomText(step) as unknown as FakeNode[]),
      );
    }
    expect(root.textContent.split(markup).length).toBeGreaterThan(5);
    for (const tag of ['img', 'a', 'button', 'form', 'script']) expect(root.tags()).not.toContain(tag);
  });
});
