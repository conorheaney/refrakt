import { expect, it } from 'vitest';

it('names the shipped world files in lower case, with no ids', () => {
  const files = Object.keys(
    import.meta.glob('../public/worlds/*.json', { query: '?raw', import: 'default', eager: true }),
  )
    .map((file) => file.split('/').pop() ?? '')
    .filter((file) => file !== 'index.json');
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(file).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.json$/);
    // No key or id in the name (a UUID, or a long run of hex).
    expect(file).not.toMatch(/[0-9a-f]{8}/);
  }
});
