import { COMBO_LOSS, COMBO_PAYOUT } from '../../gameplay/moments';
import { reducedMotion } from '../../engine/reducedMotion';
import { fmt } from '../format';
import type { AnimationReplayer } from '../replay';
import { FLIGHT_TIME, FLIGHT_TRAIL, flightPose, ScoreFlights, type ScoreFlight } from '../scoreFlights';
import { fallShards, scoreShards } from '../scoreShards';
import { placeAt, type Ref } from '../uiRefs';
import { callDone, callPose, payoutShown } from './comboCallCurve';

/** A callout's moving parts, found once per callout element rather than on every frame it is drawn. */
interface CallParts {
  readonly band: HTMLElement;
  readonly line: HTMLElement;
  readonly mult: HTMLElement;
}
const CALL_PARTS = new WeakMap<HTMLElement, CallParts>();
function callParts(el: HTMLElement): CallParts {
  let parts = CALL_PARTS.get(el);
  if (!parts) {
    parts = {
      band: el.querySelector<HTMLElement>('.cc-band')!,
      line: el.querySelector<HTMLElement>('.cc-line')!,
      mult: el.querySelector<HTMLElement>('.cc-mult')!,
    };
    CALL_PARTS.set(el, parts);
  }
  return parts;
}

/**
 * Draws the combo's callout `age` seconds in on `el` (a .combo-call) as callPose has it, starting or paying out.
 * Null: none, back to the stylesheet's (hidden).
 */
export function drawCall(el: HTMLElement, age: number | null, pay: boolean): void {
  const { band, line, mult } = callParts(el);
  if (age === null) {
    el.style.opacity = band.style.opacity = band.style.transform = '';
    line.style.transform = mult.style.transform = '';
    return;
  }
  const pose = callPose(age, pay);
  el.style.opacity = String(pose.opacity);
  band.style.opacity = '1';
  if (reducedMotion()) {
    band.style.transform = line.style.transform = mult.style.transform = '';
    return;
  }
  const tilt = 'skewY(-3deg)';
  band.style.transform = `${tilt} scale(${pose.bandX}, ${pose.bandY})`;
  line.style.transform = `${pay ? '' : tilt} translateX(${-pose.lineSlide}px) scale(${pose.lineScale}) skewX(${pose.lineSkew}deg)`;
  mult.style.transform = pay ? `scale(${pose.multScale})` : `translateX(${pose.multSlide}px)`;
}

/** A bonus in the air: its text (the number and its trail), where it lifted off and where the score is. */
interface Flying {
  readonly els: HTMLElement[];
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
  readonly shrink: number;
}

/**
 * The combo's moments on the HUD: the callout as it starts and pays out, the countdown of its last seconds, its bonus
 * flying up to the score and kicking it, the slots re-lighting as a return keeps them, and the payout a lost combo
 * missed, shattering. All on the HUD's clock (`update`), so a pause holds them and quitting clears them.
 */
export class ComboCallouts {
  /** The callout showing (null: none): how long for, whether it is the payout, and of how many points. */
  private call: { age: number; pay: boolean; total: number } | null = null;
  /** Seconds since a lost combo's payout appeared (COMBO_LOSS.drop: none showing). */
  private dropAge: number = COMBO_LOSS.drop;
  private shards: ReturnType<typeof scoreShards> = [];
  /** Seconds left of the score's kick as a bonus lands on it. */
  private scoreHit = 0;
  /** Combo bonuses on their way to the score, and the text flying for each one in the air. */
  private readonly flights = new ScoreFlights(reducedMotion() ? 0 : FLIGHT_TIME);
  private readonly flying = new Map<ScoreFlight, Flying>();

  constructor(
    private readonly ref: Ref,
    /** The overlay, whose own 1920 x 1080 pixels the flights are placed in. */
    private readonly root: HTMLElement,
    private readonly replayer: AnimationReplayer,
    /** The floating points: the payout's total replaces the per-brick ones still showing. */
    private readonly popups: readonly HTMLElement[],
    private readonly onScoreFlight: (moment: 'launch' | 'land') => void,
  ) {}

  /** Points flying to the score: the HUD leaves them out of the score it shows until they land. */
  get held(): number {
    return this.flights.held;
  }

  /** The score is kicking as a bonus lands: ordinary points don't bump it meanwhile. */
  get kicking(): boolean {
    return this.scoreHit > 0;
  }

  /** A payout is on screen (a banner shown at the same time goes below it). */
  get paying(): boolean {
    return this.call?.pay === true;
  }

  /** The combo started: COMBO and the multiplier it will pay at (x1, x2, ...) slam in at (ndcX, ndcY). */
  started(multiplier: number, ndcX: number, ndcY: number): void {
    // Right away, as play pauses for it, even over the last payout: what that still had to fly joins the score now.
    this.flights.settle();
    this.showCall(`×${multiplier}`, ndcX, ndcY, false, 0);
  }

  /** The combo paid `bonus`: its total counts up on its own, then flies to the score. */
  completed(bonus: number, ndcX: number, ndcY: number): void {
    this.flights.settle();
    this.flights.add(bonus, COMBO_PAYOUT.read);
    this.hideCount();
    this.showCall('+0', ndcX, ndcY, true, bonus);
  }

  /** The combo's last seconds: a big number in the middle of the screen for each, hotter over the last three. */
  countdown(left: number): void {
    const el = this.ref('comboCount');
    el.textContent = String(left);
    el.classList.toggle('hot', left <= 3);
    this.replayer.replay(el);
  }

  /** Re-lights only the slots the player kept, without moving them or filling another. */
  relight(): void {
    if (reducedMotion()) return;
    for (const pip of this.ref('comboPips').querySelectorAll('i.full')) {
      pip.animate(
        [
          { filter: 'none' },
          { filter: 'brightness(1.45) drop-shadow(0 0 5px #ffd25a)', offset: 0.25 },
          { filter: 'none' },
        ],
        { duration: 360, easing: 'ease-out' },
      );
    }
  }

  /** A life was lost: what is showing goes, and the whole payout a lost combo missed shows in its place. */
  lifeLost(missedPoints: number): void {
    this.clear();
    if (missedPoints > 0) {
      const text = fmt.format(missedPoints);
      this.ref('lostPoints').textContent = text;
      if (!reducedMotion()) this.shards = scoreShards(text, missedPoints);
      this.dropAge = 0;
    }
    this.ref('score').parentElement!.classList.remove('hit');
    this.scoreHit = 0;
  }

  /** Drops the callouts and flying bonuses: the run they belong to is over, or the player left it. */
  clear(): void {
    this.replayer.clear();
    this.clearLoss();
    this.flights.clear();
    this.flying.clear();
    this.ref('flights').replaceChildren();
    this.endCall();
    this.hideCount();
  }

  /** `dt` seconds on the HUD's clock. */
  update(dt: number): void {
    this.advanceCall(dt);
    if (this.dropAge < COMBO_LOSS.drop) this.updateLoss(dt);
    if (this.scoreHit > 0) {
      this.scoreHit = Math.max(0, this.scoreHit - dt);
      if (this.scoreHit === 0) this.ref('score').parentElement!.classList.remove('hit');
    }
    const { launched, landed } = this.flights.advance(dt);
    for (const flight of launched) if (!landed.includes(flight)) this.launch(flight);
    for (const [flight, view] of this.flying) {
      if (landed.includes(flight)) {
        for (const el of view.els) el.remove();
        this.flying.delete(flight);
        continue;
      }
      const progress = this.flights.progress(flight);
      view.els.forEach((el, i) => {
        const pose = flightPose(Math.max(0, progress - FLIGHT_TRAIL[i].lag), view.from, view.to, view.shrink);
        el.style.transform = `translate(${pose.x}px, ${pose.y}px) translate(-50%, -50%) scale(${pose.scaleX}, ${pose.scaleY})`;
      });
    }
    if (landed.length > 0) {
      this.replayer.replay(this.ref('score').parentElement!, 'hit');
      this.scoreHit = COMBO_PAYOUT.scoreHit;
      this.onScoreFlight('land');
    }
  }

  private showCall(big: string, ndcX: number, ndcY: number, pay: boolean, total: number): void {
    const el = this.ref('comboCall');
    this.ref('comboCallMult').textContent = big;
    el.classList.remove('launched');
    el.classList.toggle('pay', pay);
    placeAt(el, ndcX, ndcY);
    this.call = { age: 0, pay, total };
    this.advanceCall(0);
  }

  /** The callout `dt` seconds on: the payout's number counting up, and the whole drawn, or gone once its time is up. */
  private advanceCall(dt: number): void {
    const call = this.call;
    if (!call) return;
    call.age += dt;
    if (callDone(call.age, call.pay)) {
      this.endCall();
      return;
    }
    if (call.pay) {
      const k = reducedMotion() ? 1 : payoutShown(call.age);
      this.ref('comboCallMult').textContent = `+${fmt.format(Math.round(call.total * k))}`;
    }
    drawCall(this.ref('comboCall'), call.age, call.pay);
  }

  /** The callout stops showing (it ran its time, or something else takes its place). */
  private endCall(): void {
    this.call = null;
    drawCall(this.ref('comboCall'), null, false);
  }

  private hideCount(): void {
    this.ref('comboCount').classList.remove('show');
    // The total replaces any per-brick points still floating behind it.
    for (const popup of this.popups) {
      if (popup.classList.contains('combo')) popup.classList.remove('show');
    }
  }

  private clearLoss(): void {
    this.dropAge = COMBO_LOSS.drop;
    this.ref('comboLoss').style.opacity = '';
    this.ref('lostLabel').style.opacity = '';
    this.ref('lostPoints').style.visibility = '';
    this.ref('shards').replaceChildren();
    this.shards = [];
  }

  private updateLoss(dt: number): void {
    const { fadeIn, shatterAt, drop } = COMBO_LOSS;
    this.dropAge += dt;
    if (this.dropAge >= drop) return this.clearLoss();
    const t = Math.max(0, (this.dropAge - shatterAt) / (drop - shatterAt));
    const calm = this.shards.length === 0;
    this.ref('comboLoss').style.opacity = String(Math.min(1, this.dropAge / fadeIn) * (calm ? 1 - t : 1));
    if (t === 0 || calm) return;
    const layer = this.ref('shards');
    if (!layer.hasChildNodes()) {
      this.ref('lostPoints').style.visibility = 'hidden';
      layer.append(...this.shards.map(({ el }) => el));
    }
    this.ref('lostLabel').style.opacity = String(Math.max(0, 1 - t * 5));
    fallShards(this.shards, t);
  }

  /** A bonus has been read: its number lifts out of the callout, in the same place and size, to fly. */
  private launch(flight: ScoreFlight): void {
    const from = this.ref('comboCallMult');
    const at = this.placeOf(from);
    const size = parseFloat(getComputedStyle(from).fontSize);
    const els = FLIGHT_TRAIL.map(({ opacity }) => {
      const el = document.createElement('b');
      el.textContent = `+${fmt.format(flight.points)}`;
      el.style.fontSize = `${size}px`;
      el.style.opacity = String(opacity);
      return el;
    });
    for (const el of els) this.ref('flights').prepend(el); // the trail under the number itself
    this.flying.set(flight, { els, from: at, to: this.placeOf(this.ref('score')), shrink: 46 / size });
    this.ref('comboCall').classList.add('launched');
    this.onScoreFlight('launch');
  }

  /** Where an element's centre is in the overlay's own 1920 x 1080 pixels. */
  private placeOf(el: HTMLElement): { x: number; y: number } {
    const all = this.root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const scale = all.width / this.root.offsetWidth;
    return { x: (r.left + r.width / 2 - all.left) / scale, y: (r.top + r.height / 2 - all.top) / scale };
  }
}
