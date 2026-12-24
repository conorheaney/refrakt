import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** The module as a fresh page load has it. */
async function load() {
  vi.resetModules();
  return import('../src/engine/timesShown');
}

it('remembers across visits what has been shown, and copes with storage that is refused', async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
  });
  let page = await load();
  page.countShown('a');
  page.countShown('a');
  page = await load();
  expect([page.timesShown('a'), page.timesShown('b')]).toEqual([2, 0]);

  const refuse = () => {
    throw new Error('refused');
  };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
  page = await load();
  page.countShown('a');
  expect(page.timesShown('a')).toBe(1);
});
