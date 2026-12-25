import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMBO_LOSS, COMBO_PAYOUT, COMBO_START, LIFE_LOST } from '../src/gameplay/moments';
import { PLAYER } from '../src/gameplay/config';

const css = ['styles.css', 'hud/hud.css', 'hud/callouts.css', 'screens/screens.css', 'screens/rewards.css']
  .map((file) => readFileSync(new URL(`../src/app/${file}`, import.meta.url), 'utf8'))
  .join('\n');

describe('a combo starting', () => {
  it('has closed its ring on the ball before play resumes', () => {
    expect(COMBO_START.ring.close).toBeLessThanOrEqual(COMBO_START.hold);
  });

  it('starts its rays and its glass notes inside the hold', () => {
    expect(COMBO_START.raysLead).toBeLessThan(COMBO_START.hold);
    expect(2 * COMBO_START.glassStep).toBeLessThan(COMBO_START.hold);
  });

  it('has its callout in before play resumes, and gone after', () => {
    expect(COMBO_START.callIn).toBeLessThan(COMBO_START.hold);
    expect(COMBO_START.callHold).toBeGreaterThan(COMBO_START.hold);
    expect(COMBO_START.callEnd).toBeGreaterThan(COMBO_START.callHold);
  });
});

describe('a combo paying out', () => {
  it('has landed and settled its number before it lifts off to fly', () => {
    expect(COMBO_PAYOUT.countUp + COMBO_PAYOUT.punch).toBeLessThanOrEqual(COMBO_PAYOUT.read);
  });

  it('holds play still only briefly as it lands', () => {
    expect(COMBO_PAYOUT.impact).toBeLessThan(COMBO_PAYOUT.countUp);
  });

  it('has closed its callout by the time the bonus reaches the score', () => {
    expect(COMBO_PAYOUT.callFade).toBeLessThanOrEqual(COMBO_PAYOUT.flight);
  });
});

describe('a combo lost', () => {
  it('can be read before it shatters, and has fallen away after', () => {
    expect(COMBO_LOSS.fadeIn).toBeLessThan(COMBO_LOSS.shatterAt);
    expect(COMBO_LOSS.shatterAt).toBeLessThan(COMBO_LOSS.drop);
  });

  it('has shattered before the next ball arrives', () => {
    expect(COMBO_LOSS.shatterAt).toBeLessThan(PLAYER.respawnDelay);
  });
});

describe('a life lost', () => {
  it('dims, and relights in time for the next ball', () => {
    expect(LIFE_LOST.dimIn + LIFE_LOST.relight).toBeLessThanOrEqual(PLAYER.respawnDelay);
    expect(LIFE_LOST.formBall).toBeLessThan(PLAYER.respawnDelay);
  });

  it('is fully dark, with the relight still to come, where it holds for the player', () => {
    expect(LIFE_LOST.dimIn).toBeLessThanOrEqual(PLAYER.respawnDelay - LIFE_LOST.hold);
    expect(LIFE_LOST.hold).toBeGreaterThan(LIFE_LOST.relight);
    expect(LIFE_LOST.hold).toBeGreaterThan(LIFE_LOST.formBall);
  });

  it('has slowed play only while the ball goes', () => {
    expect(LIFE_LOST.slowMo.seconds).toBeLessThan(PLAYER.respawnDelay);
  });
});

describe('the stylesheet', () => {
  it('takes these durations from the moments, not its own copies', () => {
    expect(css).toMatch(/animation:\s*hud-hit\s+var\(--score-hit\)/);
    expect(css).toMatch(/animation:\s*combo-pip-drain\s+var\(--combo-break\)/);
    expect(css).toMatch(/animation:\s*pip-drain\s+var\(--life-drain\)/);
    expect(css).not.toMatch(/animation:\s*hud-hit\s+[\d.]+s/);
  });
});
