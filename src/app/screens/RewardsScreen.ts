import { reducedMotion } from '../../engine/reducedMotion';
import { fmt } from '../format';
import type { RewardSummary, RewardView } from '../rewards';
import type { Ref } from '../uiRefs';
import { perimeter, REWARD_COLOURS, REWARD_SPARKS, rewardArt, rewardGlint, rewardOutline } from './rewardArt';

/** What was last drawn of the count, so only what changed is touched. */
interface Shown {
  rows: { shown: boolean; value: number; done: boolean }[];
  total: number;
  totalShown: boolean;
  best: boolean;
  finished: boolean;
}

const nothingShown = (): Shown => ({ rows: [], total: -1, totalShown: false, best: false, finished: false });

/**
 * The rewards screen after a cleared level: its rows counting up where the points came from, the total slamming in,
 * and the panel's art drawn to its size with a glint running round its edge once the count is done.
 */
export class RewardsScreen {
  /** Each row's item and number. */
  private rows: { li: HTMLElement; value: HTMLElement }[] = [];
  private shown: Shown = nothingShown();
  /** The glint round the panel's edge, as the top bar's runs along its own (once the count is done). */
  private glint: Animation[] = [];
  /** Redraws the panel's art if the card's size settles after it opens. */
  private resize: ResizeObserver | null = null;
  /** The size the art was last drawn at, as "w x h". */
  private artSize = '';

  constructor(private readonly ref: Ref) {}

  /** Sets the screen up for a cleared level's summary, every row hidden until the count reaches it. */
  open(summary: RewardSummary): void {
    this.shown = nothingShown();
    const rows = this.ref('rwRows');
    rows.replaceChildren();
    this.rows = summary.rows.map((row) => {
      const li = document.createElement('li');
      li.className = `rw-row ${row.source}`;
      li.style.setProperty('--c', REWARD_COLOURS[row.source]);
      li.innerHTML = '<i class="rw-gem"></i><span class="rw-label"></span><b class="rw-value"></b>';
      li.querySelector('.rw-label')!.textContent = row.label;
      rows.appendChild(li);
      return { li, value: li.querySelector<HTMLElement>('.rw-value')! };
    });
    this.ref('rwTotal').textContent = '0';
    const sparks = this.ref('rwSparks');
    if (!sparks.childElementCount) {
      for (let i = 0; i < REWARD_SPARKS; i++) {
        const spark = document.createElement('i');
        const angle = (i / REWARD_SPARKS) * 360 + (i % 3) * 9;
        spark.style.setProperty('--a', `${angle}deg`);
        spark.style.setProperty('--d', `${150 + ((i * 53) % 120)}px`);
        spark.style.setProperty('--s', `${0.55 + ((i * 29) % 50) / 100}`);
        sparks.appendChild(spark);
      }
    }
    for (const name of ['rwTotalBox', 'rwBest'] as const) this.ref(name).classList.remove('on');
    this.ref('rwContinue').textContent = 'Skip';
    this.ref('rwContinue').classList.remove('ready');
    // The panel's art is drawn to the card's size, and redrawn if that settles late (its web fonts loading).
    const card = this.ref('rwCard');
    this.fitArt();
    this.resize ??= new ResizeObserver(() => this.fitArt());
    this.resize.observe(card);
    // Restart the card's entrance.
    this.stopGlint();
    card.classList.remove('open', 'finished', 'slammed');
    void card.offsetWidth;
    card.classList.add('open');
  }

  /** The screen is being left: its glint repeats for ever, so nothing else would stop it. */
  hide(): void {
    this.stopGlint();
  }

  /** Draws how far the count has got (only what changed). */
  render(view: RewardView): void {
    const shown = this.shown;
    view.rows.forEach((row, i) => {
      const el = this.rows[i];
      if (!el) return;
      const last = shown.rows[i];
      if (!last || last.shown !== row.shown) el.li.classList.toggle('shown', row.shown);
      if (!last || last.done !== row.done) {
        el.li.classList.toggle('done', row.done);
        el.li.classList.toggle('zero', row.done && row.value === 0);
      }
      if (!last || last.value !== row.value || last.done !== row.done) {
        el.value.textContent = row.value > 0 ? `+${fmt.format(row.value)}` : '0';
      }
      shown.rows[i] = { ...row };
    });
    if (view.total !== shown.total) {
      shown.total = view.total;
      this.ref('rwTotal').textContent = fmt.format(view.total);
    }
    if (view.totalShown !== shown.totalShown) {
      shown.totalShown = view.totalShown;
      this.ref('rwTotalBox').classList.toggle('on', view.totalShown);
      this.ref('rwCard').classList.toggle('slammed', view.totalShown);
    }
    if (view.best !== shown.best) {
      shown.best = view.best;
      this.ref('rwBest').classList.toggle('on', view.best);
    }
    if (view.finished !== shown.finished) {
      shown.finished = view.finished;
      this.ref('rwContinue').textContent = view.finished ? 'Continue' : 'Skip';
      this.ref('rwContinue').classList.toggle('ready', view.finished);
      this.ref('rwCard').classList.toggle('finished', view.finished);
      if (view.finished) this.startGlint();
      else this.stopGlint();
    }
  }

  /** Runs the glint round the panel's edge at the top bar's pace (rewardGlint). */
  private startGlint(): void {
    this.stopGlint();
    if (reducedMotion()) return;
    const group = this.ref('rwArt').querySelector<SVGGElement>('.rw-glint');
    if (!group) return;
    const card = this.ref('rwCard');
    const { fade, sweep, timing } = rewardGlint(perimeter(rewardOutline(card.offsetWidth, card.offsetHeight)));
    this.glint = [
      group.animate(fade, timing),
      ...[...group.querySelectorAll('path')].map((path) => path.animate(sweep, timing)),
    ];
  }

  private stopGlint(): void {
    for (const animation of this.glint) animation.cancel();
    this.glint = [];
  }

  /** Draws the panel's outline, edge and glass clip to the card's current size. */
  private fitArt(): void {
    const card = this.ref('rwCard');
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    if (w === 0 || h === 0 || `${w}x${h}` === this.artSize) return;
    this.artSize = `${w}x${h}`;
    const art = this.ref('rwArt');
    art.setAttribute('viewBox', `0 0 ${w} ${h}`);
    art.innerHTML = rewardArt(w, h);
    // A redrawn edge needs its glint started again.
    if (this.glint.length) this.startGlint();
    this.ref('rwGlass').style.clipPath = `polygon(${rewardOutline(w, h)
      .map(([x, y]) => `${x}px ${y}px`)
      .join(', ')})`;
  }
}
