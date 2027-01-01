import { DROP } from '../../gameplay/config';
import { iconSvg } from '../../gameplay/powerups/icons';
import { PICKABLE_KINDS, POWERUPS } from '../../gameplay/powerups/powerUps';
import { PowerUpKind } from '../../gameplay/types';
import { hexColor } from '../format';
import type { Ref } from '../uiRefs';

/** The left bay, what keeps the ball in play; the right, the rest: what breaks bricks, and the bonus time. */
const LEFT: readonly PowerUpKind[] = [PowerUpKind.Magnet, PowerUpKind.Shield];
const RIGHT = PICKABLE_KINDS.filter((k) => !LEFT.includes(k));
/** The cards' order along the console. */
const ORDER: readonly PowerUpKind[] = [...LEFT, ...RIGHT];

/** The card an event happened on or moved to, if any. */
function cardOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>('.pick') : null;
}

/** The card for `kind`, not yet picked. */
export function pickCard(kind: PowerUpKind): HTMLButtonElement {
  const info = POWERUPS[kind];
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'pick';
  card.dataset.kind = String(kind);
  card.setAttribute('aria-pressed', 'false');
  card.style.setProperty('--c', hexColor(info.color));
  card.setAttribute('aria-label', info.name);
  card.setAttribute('aria-description', info.description);
  card.innerHTML = `${iconSvg(kind)}<small></small>`;
  return card;
}

/** What the picker asks of the rest of the game. */
export interface LoadoutPickerCallbacks {
  /** A button was pressed (its sound). */
  onClick(): void;
  /** The player confirmed their distinct kinds for the next level: as many as it allows, or all those left if fewer. */
  onConfirm(kinds: readonly PowerUpKind[]): void;
}

/**
 * The power-up picker shown before every level, on a console below the level it is for: a card per pickable kind in the bays either
 * side of Start, and a pip for each of the level's picks to light. By pointer or keyboard (left and right move,
 * Enter/Space toggle or press Start, S starts). A card is only its icon: its name and what it does show in a tooltip over
 * the card pointed at or focused. The number on it is how many more can drop this run; at none it can't be picked.
 */
export class LoadoutPicker {
  /** One card per pickable kind, as ORDER has them. */
  private readonly cards: HTMLButtonElement[] = [];
  /** One per pick to make, each lit in its pick's colour. */
  private readonly pips: HTMLElement[] = [];
  /** The picks so far, in order. */
  private picks: PowerUpKind[] = [];
  /** How many more of each kind can drop this run, as ORDER has them. */
  private left: number[] = ORDER.map(() => Infinity);
  /** performance.now() of the last Enter/Space the picker handled (see `click`). */
  private keyTime = -1e9;

  constructor(
    private readonly ref: Ref,
    /** Whether the picker's screen is the one showing. */
    private readonly isOpen: () => boolean,
    private readonly callbacks: LoadoutPickerCallbacks,
  ) {
    const grid = ref('loadoutGrid');
    for (const k of ORDER) {
      const card = pickCard(k);
      ref(LEFT.includes(k) ? 'loadoutLeft' : 'loadoutRight').appendChild(card);
      this.cards.push(card);
    }
    for (let i = 0; i < DROP.maxPerLevel; i++)
      this.pips.push(ref('loadoutPips').appendChild(document.createElement('i')));
    grid.addEventListener('pointerover', (e) => this.explain(cardOf(e.target)));
    grid.addEventListener('pointerout', (e) => {
      // A finger lifting is not a pointer moving away: what it touched stays explained.
      if (e.pointerType !== 'touch') this.explain(cardOf(e.relatedTarget));
    });
    grid.addEventListener('focusin', (e) => {
      const card = cardOf(e.target);
      if (card?.matches(':focus-visible')) this.explain(card);
    });
    grid.addEventListener('focusout', (e) => this.explain(cardOf(e.relatedTarget)));
    window.addEventListener('keydown', this.onKey);
  }

  /** How many picks the level allows. */
  private allowed = 0;
  /** How many picks to make: fewer than it allows once too few kinds are left. */
  private get size(): number {
    return Math.min(this.allowed, this.left.filter((n) => n > 0).length);
  }

  /** Names `card`'s power-up and says what it does, in the tooltip over it; or hides the tooltip. */
  private explain(card: HTMLElement | null): void {
    const info = card && POWERUPS[Number(card.dataset.kind) as PowerUpKind];
    const tip = this.ref('loadoutTip');
    if (!info) {
      tip.replaceChildren();
      return;
    }
    const name = document.createElement('b');
    name.textContent = info.name;
    const left = this.left[this.cards.indexOf(card as HTMLButtonElement)];
    const limit = left === 0 ? ' · none left this run' : Number.isFinite(left) ? ` · ${left} left this run` : '';
    tip.replaceChildren(name, ' ', info.description + limit);
    tip.style.setProperty('--c', hexColor(info.color));
    // Over the card (both are placed within the console, the card by way of its bay), but never past the screen's sides.
    const bay = card.offsetParent as HTMLElement | null;
    const centre = (bay?.offsetLeft ?? 0) + card.offsetLeft + card.offsetWidth / 2;
    const margin = tip.offsetWidth / 2 + 16;
    const width = (tip.offsetParent as HTMLElement | null)?.offsetWidth ?? 0;
    tip.style.left = `${Math.max(margin, Math.min(width - margin, centre))}px`;
  }

  /** Sets the picker up for a level, pre-selecting those of `preselect` (an empty list on the first level) with any `left`. */
  prepare(preselect: readonly PowerUpKind[], picks: number, left: (kind: PowerUpKind) => number): void {
    this.allowed = picks;
    this.left = ORDER.map(left);
    this.picks = preselect.filter((k, i) => preselect.indexOf(k) === i && left(k) > 0).slice(0, this.size);
    this.explain(null);
    this.render();
  }

  /** Starts keyboard users on the first selected card (or the first card), or on Start if ready. */
  focusFirst(): void {
    const focus = this.picks.length === this.size ? this.ref('loadoutStart') : this.cardFor(this.picks[0] ?? ORDER[0]);
    focus.focus({ preventScroll: true });
  }

  /**
   * A click on `target`: true if it was one of the picker's (a card or Start) and has been handled. Enter/Space on
   * them are handled in `onKey`; the browser's follow-up synthetic click (detail 0, right after that key) is ignored
   * so a key press never acts twice.
   */
  click(target: HTMLElement, detail: number): boolean {
    const fromKey = detail === 0 && performance.now() - this.keyTime < 600;
    if (target.dataset.kind !== undefined) {
      // A card keeps focus, so arrow keys carry on from it.
      if (fromKey) return true;
      this.callbacks.onClick();
      this.toggle(Number(target.dataset.kind) as PowerUpKind);
      return true;
    }
    if (target.dataset.loadout === 'start') {
      if (fromKey) return true;
      this.callbacks.onClick();
      this.confirm();
      return true;
    }
    return false;
  }

  private cardFor(kind: PowerUpKind): HTMLButtonElement {
    return this.cards[ORDER.indexOf(kind)];
  }

  private toggle(kind: PowerUpKind): void {
    if (this.left[ORDER.indexOf(kind)] === 0) return;
    const at = this.picks.indexOf(kind);
    if (at >= 0) this.picks.splice(at, 1);
    else if (this.picks.length < this.size) this.picks.push(kind);
    else {
      // A pick past the loadout is refused (nothing is replaced): the full pips light up to show why.
      this.ref('loadoutPips').animate({ filter: ['brightness(2.4)', 'none'] }, 500);
      return;
    }
    this.render();
  }

  private render(): void {
    const size = this.size;
    const full = this.picks.length >= size;
    this.cards.forEach((card, i) => {
      const on = this.picks.includes(ORDER[i]);
      card.classList.toggle('on', on);
      const left = this.left[i];
      const locked = (full && !on) || left === 0;
      card.classList.toggle('locked', locked);
      card.querySelector('small')!.textContent = Number.isFinite(left) ? String(left) : '';
      card.setAttribute('aria-pressed', String(on));
      card.setAttribute('aria-disabled', String(locked));
    });
    this.pips.forEach((pip, i) => {
      pip.hidden = i >= size;
      pip.classList.toggle('full', i < this.picks.length);
      if (i < this.picks.length) pip.style.setProperty('--c', hexColor(POWERUPS[this.picks[i]].color));
    });
    this.ref('loadoutGrid').setAttribute('aria-label', `${this.picks.length} of ${size} chosen`);
    this.ref<HTMLButtonElement>('loadoutStart').disabled = !full;
  }

  private confirm(): void {
    if (!this.isOpen() || this.picks.length !== this.size) return;
    const kinds = [...this.picks];
    (document.activeElement as HTMLElement | null)?.blur();
    this.callbacks.onConfirm(kinds);
  }

  /** Keyboard control: arrows move, Enter/Space toggle (or press Start), S starts. (Pausing is the game's own key.) */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen() || e.repeat) return;
    const start = this.ref<HTMLButtonElement>('loadoutStart');
    const cards = this.cards;
    const active = document.activeElement;
    const index = cards.indexOf(active as HTMLButtonElement);
    // Along the console, Start between its bays.
    const row = [...cards.slice(0, LEFT.length), start, ...cards.slice(LEFT.length)].filter((el) => !el.disabled);
    const at = row.indexOf(active as HTMLButtonElement);
    let target: HTMLElement | undefined;
    switch (e.code) {
      case 'ArrowLeft':
        target = at < 0 ? row.at(-1) : row[at - 1];
        break;
      case 'ArrowRight':
        target = row[at + 1];
        break;
      case 'Enter':
      case 'Space':
      case 'NumpadEnter':
        // The top bar's pause button answers for itself.
        if (active instanceof HTMLButtonElement && at < 0) return;
        this.keyTime = performance.now();
        if (index >= 0) {
          this.callbacks.onClick();
          this.toggle(ORDER[index]);
        } else if (active === start) {
          this.confirm();
        } else {
          cards[0].focus({ preventScroll: true });
        }
        e.preventDefault();
        return;
      case 'KeyS':
        e.preventDefault();
        this.confirm();
        return;
      default:
        return;
    }
    e.preventDefault();
    target?.focus({ preventScroll: true });
  };
}
