import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EventBody, Job } from '../core/types';
import { tempFolder } from '../testing/office';
import { createRunFolder, lockHome, lockName } from './home';
import { openJournal, readJournal } from './journal';

const job: Job = {
  task: 'T-1', repo: 'a/b', pr: null, planRevision: 'p1', baseSha: 'a'.repeat(40),
  startSha: 'a'.repeat(40), builder: 'builder', reviewer: 'astra', maxFixes: 2,
};
const started: EventBody = { type: 'run-started', run: 'r', job };
const step: EventBody = { type: 'step-started', step: { kind: 'observe', op: 'observe-1' } };

describe('the log', () => {
  function journal() {
    const path = join(tempFolder(), 'journal.jsonl');
    const log = openJournal(path);
    log.append(started);
    log.append(step);
    log.close();
    return path;
  }

  it('reads back what was written and continues it', () => {
    const path = journal();
    const log = openJournal(path);
    log.append({ type: 'step-failed', op: 'observe-1', reason: 'größer than a byte' });
    log.close();
    expect(readJournal(path).map(({ seq, type }) => [seq, type])).toEqual([
      [1, 'run-started'], [2, 'step-started'], [3, 'step-failed'],
    ]);
  });

  it('drops a last line that was cut off, and only when it continues', () => {
    const path = journal();
    const whole = readFileSync(path, 'utf8');
    appendFileSync(path, '{"v":1,"seq":3,"ty');
    expect(readJournal(path)).toHaveLength(2);
    expect(readFileSync(path, 'utf8')).not.toBe(whole);
    openJournal(path).close();
    expect(readFileSync(path, 'utf8')).toBe(whole);
  });

  it.each<[string, (text: string) => string]>([
    ['a damaged line in the middle', (text) => text.replace('"run-started"', '"run-sta')],
    ['a missing line', (text) => text.split('\n').slice(1).join('\n')],
    ['a repeated line', (text) => text + text.split('\n')[1] + '\n'],
    ['another version', (text) => text.replaceAll('"v":1', '"v":2')],
    ['a whole but senseless last line', (text) => `${text}{"v":1,"seq":3,"type":"step-finished","op":"other"}\n`],
    ['a second log in the same file', (text) => text + text],
  ])('refuses %s', (_, damage) => {
    const path = journal();
    writeFileSync(path, damage(readFileSync(path, 'utf8')));
    expect(() => openJournal(path)).toThrow();
  });
});

describe('the lock', () => {
  it('lets one holder in and can be taken again afterwards', async () => {
    const home = tempFolder();
    const unlock = await lockHome(home);
    await expect(lockHome(home)).rejects.toThrow('working right now');
    await (await lockHome(tempFolder()))();
    await unlock();
    await (await lockHome(home))();
  });

  it('holds between processes and ends with a killed one', async () => {
    const home = tempFolder();
    const unlock = await lockHome(home);
    const compete = `require('node:net').createServer().on('error', (e) => { console.log(e.code); process.exit(); }).listen(${JSON.stringify(lockName(home))}, () => console.log('held'))`;
    const other = () => spawn(process.execPath, ['-e', compete], { stdio: ['ignore', 'pipe', 'ignore'] });
    const says = async (child: ReturnType<typeof other>) => String((await once(child.stdout!, 'data'))[0]).trim();
    expect(await says(other())).toBe('EADDRINUSE');
    await unlock();
    const holder = other();
    expect(await says(holder)).toBe('held');
    await expect(lockHome(home)).rejects.toThrow('working right now');
    holder.kill('SIGKILL');
    await once(holder, 'exit');
    await (await lockHome(home))();
  });

  it('numbers runs without ever reusing a folder', () => {
    const home = tempFolder();
    expect([1, 2].map(() => createRunFolder(home, 'T-1'))).toEqual(['T-1-run-1', 'T-1-run-2']);
  });
});
