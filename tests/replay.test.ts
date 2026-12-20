import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AnimationReplayer } from '../src/app/replay';

/** Stands in for the browser's CSSAnimation: only `instanceof` and the calls the replayer makes matter. */
class FakeCssAnimation {
  log: string[] = [];
  constructor(readonly animationName = 'pop') {}
  cancel(): void {
    this.log.push('cancel');
  }
  play(): void {
    this.log.push('play');
  }
}

/** An element whose class list is real and whose running animations are whatever the test says. */
function element(classes: string[], animations: object[] = []) {
  const list = new Set(classes);
  return {
    classList: {
      contains: (c: string) => list.has(c),
      add: (c: string) => list.add(c),
      remove: (c: string) => list.delete(c),
    },
    getAnimations: () => animations,
    has: (c: string) => list.has(c),
  };
}

const globals = globalThis as { CSSAnimation?: unknown };
const saved = globals.CSSAnimation;
beforeAll(() => {
  globals.CSSAnimation = FakeCssAnimation;
});
afterAll(() => {
  globals.CSSAnimation = saved;
});

describe('AnimationReplayer', () => {
  it('starts an animation by adding its class', () => {
    const el = element([]);
    new AnimationReplayer().replay(el as unknown as Element);
    expect(el.has('show')).toBe(true);
  });

  it('rewinds a CSS animation still in effect, leaving the class on', () => {
    const animation = new FakeCssAnimation();
    const el = element(['show'], [animation, { notCss: true }]);
    new AnimationReplayer().replay(el as unknown as Element);
    expect(animation.log).toEqual(['cancel', 'play']);
    expect(el.has('show')).toBe(true);
  });

  it('restarts a finished animation a frame later: class off now, back on at the next flush', () => {
    const replayer = new AnimationReplayer();
    const el = element(['bump']);
    replayer.replay(el as unknown as Element, 'bump');
    expect(el.has('bump')).toBe(false);
    replayer.replay(el as unknown as Element, 'bump'); // again in the same frame: still waits for the flush
    expect(el.has('bump')).toBe(false);
    replayer.flush();
    expect(el.has('bump')).toBe(true);
  });

  it('forgets pending restarts when cleared', () => {
    const replayer = new AnimationReplayer();
    const el = element(['hit']);
    replayer.replay(el as unknown as Element, 'hit');
    replayer.clear();
    replayer.flush();
    expect(el.has('hit')).toBe(false);
  });

  it('rewinds only the named animation, leaving the others running', () => {
    const glow = new FakeCssAnimation('combo-pip-held');
    const fill = new FakeCssAnimation('pip-gain');
    const el = element(['full', 'held'], [fill, glow]);
    const replayer = new AnimationReplayer();
    replayer.replay(el as unknown as Element, 'held', 'combo-pip-held');
    expect(glow.log).toEqual(['cancel', 'play']);
    expect(fill.log).toEqual([]);
  });

  it('starts the named animation afresh when only others are running', () => {
    const fill = new FakeCssAnimation('pip-gain');
    const el = element(['full', 'held'], [fill]);
    const replayer = new AnimationReplayer();
    replayer.replay(el as unknown as Element, 'held', 'combo-pip-held');
    expect(fill.log).toEqual([]);
    expect(el.has('held')).toBe(false);
    replayer.flush();
    expect(el.has('held')).toBe(true);
  });
});
