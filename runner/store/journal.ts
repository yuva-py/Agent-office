import {
  closeSync,
  existsSync,
  fsyncSync,
  ftruncateSync,
  openSync,
  readFileSync,
  writeSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { Journal } from '../core/cycle';
import { replay } from '../core/decide';
import { isObject } from '../core/read';
import type { EventBody, RunEvent } from '../core/types';

const VERSION = 1;

/** The log cannot be trusted, so the run must not continue. */
export class DamagedLogError extends Error {}

export function memoryJournal(now: () => Date = () => new Date()): Journal {
  const events: RunEvent[] = [];
  return {
    events,
    append: (body) => {
      // The same round trip as a file, so both kinds behave alike
      events.push(JSON.parse(encode(body, events.length + 1, now())) as RunEvent);
    },
  };
}

function encode(body: EventBody, seq: number, at: Date): string {
  return JSON.stringify({ v: VERSION, seq, at: at.toISOString(), ...body });
}

/** Every whole line, and how many bytes they take. */
function parse(content: Buffer, path: string): { events: RunEvent[]; size: number } {
  const size = content.lastIndexOf(0x0a) + 1;
  const lines = content.subarray(0, size).toString('utf8').split('\n').slice(0, -1);
  const events = lines.map((line, i) => {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      throw new DamagedLogError(`${path} is damaged in line ${i + 1}.`);
    }
    if (!isObject(event) || event.seq !== i + 1) {
      throw new DamagedLogError(`${path} is out of order in line ${i + 1}.`);
    }
    if (event.v !== VERSION) {
      throw new DamagedLogError(`${path} was written by another version.`);
    }
    return event as unknown as RunEvent;
  });
  if (events.length > 0) {
    try {
      replay(events);
    } catch (error) {
      throw new DamagedLogError(`${path}: ${(error as Error).message}`);
    }
  }
  return { events, size };
}

/** For looking only. A cut-off last line is left alone. */
export function readJournal(path: string): readonly RunEvent[] {
  return parse(readFileSync(path), path).events;
}

/** One JSON event per line. Every event is on disk before `append` returns. */
export function openJournal(
  path: string,
  now: () => Date = () => new Date(),
): Journal & { close(): void } {
  const isNew = !existsSync(path);
  const fd = openSync(path, isNew ? 'ax' : 'r+', 0o600);
  let events: RunEvent[] = [];
  let position = 0;
  let broken = false;
  try {
    if (isNew) {
      syncFolder(dirname(path));
    } else {
      ({ events, size: position } = parse(readFileSync(path), path));
      // An event is acted on only after it was stored, so a cut-off one never was
      ftruncateSync(fd, position);
      fsyncSync(fd);
    }
  } catch (error) {
    closeSync(fd);
    throw error;
  }
  return {
    events,
    append(body) {
      if (broken) throw new Error('The log could not be written earlier.');
      const line = encode(body, events.length + 1, now());
      const bytes = Buffer.from(`${line}\n`);
      try {
        for (let done = 0; done < bytes.length; ) {
          done += writeSync(fd, bytes, done, bytes.length - done, position + done);
        }
        fsyncSync(fd);
      } catch (error) {
        broken = true;
        throw error;
      }
      position += bytes.length;
      events.push(JSON.parse(line) as RunEvent);
    },
    close: () => closeSync(fd),
  };
}

export function syncFolder(path: string): void {
  const fd = openSync(path, 'r');
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
