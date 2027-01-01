function median(a) {
  const values = [...a].sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

/** Estimate effective response delay. Reserve every third correction for an independent error check. */
export function fitDelay(samples, baseline = 220) {
  if (samples.length < 12) return { ready: false, delayMs: baseline };
  const train = samples.filter((_, i) => i % 3 !== 2);
  const test = samples.filter((_, i) => i % 3 === 2);
  const central = median(train);
  const weight = train.length / (train.length + 8);
  const candidate = Math.round(Math.max(100, Math.min(450, baseline + weight * (central - baseline))));
  const error = (value) => test.reduce((sum, d) => sum + Math.abs(d - value), 0) / test.length;
  const stable = Math.abs(central - median(test)) <= 100;
  const improves = error(candidate) + 4 < error(baseline);
  return {
    ready: stable,
    delayMs: stable && improves ? candidate : baseline,
    median: median(samples),
    baselineError: error(baseline),
    candidateError: error(candidate),
  };
}

export function maxJitter(delayMs) {
  return Math.min(delayMs - 75, 650 - delayMs);
}

// Use one median absolute deviation as a conservative uniform half-width.
function spread(samples, center) {
  const mid = median(samples);
  return Math.min(maxJitter(center), Math.round(median(samples.map((v) => Math.abs(v - mid)))));
}

// Continuous ranked probability score for a uniform distribution. At zero width this is absolute error.
function score(samples, center, width) {
  return (
    samples.reduce((sum, v) => {
      const e = Math.abs(v - center);
      return sum + (e >= width ? e : (e * e + width * width) / (2 * width)) - width / 3;
    }, 0) / samples.length
  );
}

export function fitProfile(samples, { delayMs = 220, jitterMs = 0 } = {}) {
  const fit = fitDelay(samples, delayMs);
  // Compare widths at the same prior delay, without using the held-out data to fit a center.
  const changeSpread =
    samples.length >= 18 &&
    [0, 1, 2].every((fold) => {
      const train = samples.filter((_, i) => i % 3 !== fold);
      const test = samples.filter((_, i) => i % 3 === fold);
      return score(test, delayMs, spread(train, delayMs)) + 4 < score(test, delayMs, jitterMs);
    });
  const width = changeSpread ? spread(samples, fit.delayMs) : Math.min(jitterMs, maxJitter(fit.delayMs));
  return { ...fit, ready: fit.ready || changeSpread, jitterMs: width };
}
