import { expect, it } from 'vitest';
import { LateWork } from '../src/engine/lateWork';

/** Three slices that log as they run. */
function* slices(log: string[], name: string): Generator<void, void> {
  for (let i = 0; i < 3; i++) {
    yield;
    log.push(`${name}${i}`);
  }
}

it('is done a slice at a time, for as long as there is time', () => {
  const log: string[] = [];
  const work = new LateWork(() => slices(log, 'a'));
  let time = 2;
  expect(work.advance(() => time-- > 0)).toBe(false);
  expect(log).toEqual(['a0']);
  expect(work.advance(() => true)).toBe(true);
  expect(log).toEqual(['a0', 'a1', 'a2']);
});

it('is finished at once when it is needed, and only once', () => {
  const log: string[] = [];
  const work = new LateWork(() => slices(log, 'a'));
  work.finish();
  work.finish();
  expect(work.done).toBe(true);
  expect(log).toEqual(['a0', 'a1', 'a2']);
});

it('can start again on something else, leaving what it was at', () => {
  const log: string[] = [];
  const work = new LateWork(() => slices(log, 'a'));
  work.advance(() => log.length < 1);
  work.restart(() => slices(log, 'b'));
  work.finish();
  expect(log).toEqual(['a0', 'b0', 'b1', 'b2']);
});
