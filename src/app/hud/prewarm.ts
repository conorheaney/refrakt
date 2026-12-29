import { COMBO_PAYOUT } from '../../gameplay/moments';
import { PowerUpKind } from '../../gameplay/types';
import { pickCard } from '../screens/LoadoutPicker';
import { fallShards, scoreShards } from '../scoreShards';
import { TEMPLATE } from '../uiTemplate';
import { CALL_IN } from './comboCallCurve';
import { drawCall } from './ComboCallouts';

/** Seconds for the callouts' unseen first run. */
const PREWARM_TIME = 1.2;

/**
 * Plays a copy of every callout once inside a masked layer of `root` (the overlay) while the game loads. The first
 * time the browser draws their glows, blurs and gradient text it builds GPU programs for them, which can hold the
 * whole picture still for over a second: long enough, in play, for a combo's banner to come and go unseen.
 *
 * The copies come from the overlay's template, not from a UI, so this can start before the worlds have loaded.
 */
export function prewarmCallouts(root: HTMLElement): Promise<void> {
  const template = document.createElement('template');
  template.innerHTML = TEMPLATE;
  const named = (ref: string): HTMLElement => {
    const el = template.content.querySelector<HTMLElement>(`[data-ref="${ref}"]`);
    if (!el) throw new Error(`[prewarm] missing element "${ref}"`);
    return el;
  };
  const layer = document.createElement('div');
  layer.className = 'warm-up';
  layer.inert = true;
  const copy = (ref: string, classes: string, text?: string): HTMLElement => {
    const el = named(ref).cloneNode(true) as HTMLElement;
    el.classList.add(...classes.split(' '));
    if (text !== undefined) el.textContent = text;
    layer.append(el);
    return el;
  };
  const start = copy('comboCall', 'start');
  const pay = copy('comboCall', 'pay');
  const loss = copy('comboLoss', 'show');
  loss.querySelector('.cc-mult')!.textContent = '1,250';
  loss.style.opacity = '1';
  // Two shards in mid-fall: a clipped, layered piece turned in 3D is a program of its own.
  const shards = scoreShards('1,250', 1).slice(0, 2);
  fallShards(shards, 0.3);
  loss.querySelector('.loss-value > span')!.append(...shards.map(({ el }) => el));
  copy('comboCount', 'show', '5');
  copy('comboCount', 'show hot', '3');
  for (const [parent, style, text] of [
    ['popups', 'combo', '+50'],
    ['popups', 'grand', 'REFRAKT'],
    ['flights', '', '+250'],
  ]) {
    const group = document.createElement('div');
    group.className = parent;
    const el = document.createElement(parent === 'flights' ? 'b' : 'span');
    el.className = `${style} show`;
    el.textContent = text;
    group.append(el);
    layer.append(group);
  }
  for (const el of [start, pay]) el.style.cssText = 'left: 50%; top: 40%';
  drawCall(start, CALL_IN, false);
  drawCall(pay, COMBO_PAYOUT.countUp + 0.1, true);
  // The HUD as a combo runs, pays and lands on the score.
  const hud = copy('hud', 'visible');
  hud.querySelector('.readout.combo')?.classList.add('live');
  hud.querySelector('.readout.score')?.classList.add('hit');
  hud.querySelector('.readout.score b')!.textContent = '0123456789';
  const pips = hud.querySelector('.combo-pips');
  if (pips)
    pips.innerHTML =
      '<i class="full"></i><i class="full held"></i><i class="full gained"></i><i class="cashed"></i><i class="drained"></i>';
  // The power-up console, which Play opens: its cards as they are, picked and locked, and its glass part way up. Faded
  // and off the pixel grid as it rises, the glass needs a program of its own, which the top bar's (at rest) isn't.
  const picker = named('loadoutGrid').closest('.screen')!.cloneNode(true) as HTMLElement;
  picker.classList.add('visible');
  picker.style.opacity = '0.5';
  picker.querySelector<HTMLElement>('.dock')!.style.transform = 'translateY(20.5px)';
  const states = ['', 'on', 'locked'].map((state) => {
    const card = pickCard(PowerUpKind.Magnet);
    if (state) card.classList.add(state);
    return card;
  });
  picker.querySelector('.dock-bay')!.append(...states);
  picker.querySelector('.pips')!.innerHTML = '<i class="full" style="--c: #4fd1ff"></i><i></i>';
  layer.append(picker);
  // Copies, so nothing in them may answer to a name the real overlay's parts look up.
  for (const el of layer.querySelectorAll('[data-ref], [data-screen]')) {
    el.removeAttribute('data-ref');
    el.removeAttribute('data-screen');
  }
  root.append(layer);
  return new Promise((resolve) =>
    setTimeout(() => {
      layer.remove();
      resolve();
    }, PREWARM_TIME * 1000),
  );
}
