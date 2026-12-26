import { expect, it } from 'vitest';
import { TEMPLATE } from '../src/app/uiTemplate';

it('names each element once: a repeated data-ref would hide the first from whatever draws in it', () => {
  const names = [...TEMPLATE.matchAll(/data-ref="([^"]+)"/g)].map((match) => match[1]);
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});
