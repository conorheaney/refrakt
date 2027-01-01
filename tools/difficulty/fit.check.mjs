import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fitDelay, fitProfile } from './fit.mjs';

await test('a short or inconsistent calibration leaves the previous profile intact', () => {
  assert.equal(fitDelay(Array(11).fill(320), 205).delayMs, 205);
  const mismatch = fitDelay([300, 300, 120, 300, 300, 120, 300, 300, 120, 300, 300, 120]);
  assert.equal(mismatch.ready, false);
  assert.equal(mismatch.delayMs, 220);
});

await test('spread needs consistent out-of-sample improvement and respects the observation window', () => {
  const mixed = Array.from({ length: 18 }, (_, i) => (i % 2 ? 80 : 560));
  const prior = { delayMs: 180, jitterMs: 15 };
  assert.equal(fitProfile(mixed.slice(0, 10), prior).jitterMs, 15);
  const fit = fitProfile(mixed);
  assert.equal(fit.jitterMs, 145);
  assert.equal(fit.delayMs, 220);
  assert.equal(fitProfile(Array(18).fill(220), fit).jitterMs, 0);
  const inconsistent = Array.from({ length: 18 }, (_, i) => [120, 320, 220][i % 3]);
  assert.equal(fitProfile(inconsistent).jitterMs, 0);
});

await test('holdout improvement is required for a change and the baseline tempers small samples', () => {
  const slower = fitDelay(Array(12).fill(320));
  assert.equal(slower.ready, true);
  assert.equal(slower.delayMs, 270);
  assert.ok(slower.candidateError < slower.baselineError);
  const same = fitDelay([240, 240, 220, 240, 240, 220, 240, 240, 220, 240, 240, 220]);
  assert.equal(same.delayMs, 220);
  assert.equal(fitDelay(Array(60).fill(650)).delayMs, 450);
});
