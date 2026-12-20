import { LOADOUT_SIZE } from '../../gameplay/config';
import { iconSvg } from '../../gameplay/powerups/icons';
import { POWERUPS } from '../../gameplay/powerups/powerUps';
import { POWERUP_KIND_COUNT, type PowerUpKind } from '../../gameplay/types';
import type { Campaign } from '../../content/campaign';
import { hexColor } from '../format';
import type { Ref } from '../uiRefs';

/** Columns in the picker's grid (for arrow-key navigation; must match the CSS). */
const LOADOUT_COLUMNS = 4;

/** What the picker asks of the rest of the game. */
export interface LoadoutPickerCallbacks {
  /** A button was pressed (its sound). */
  onClick(): void;
  /** The player confirmed exactly LOADOUT_SIZE distinct kinds for the next level. */
  onConfirm(kinds: readonly PowerUpKind[]): void;
  /** The player backed out of the run (Escape). */
  onLeave(): void;
}

/**
 * The power-up picker shown before every level: one card per kind, LOADOUT_SIZE to choose, by pointer or keyboard
 * (arrows move, Enter/Space toggle or press Start, S starts, Escape leaves).
 */
export class LoadoutPicker {
  /** One card per power-up kind (index = PowerUpKind). */
  private readonly cards: HTMLButtonElement[] = [];
  /** The picks so far, in order. */
  private picks: PowerUpKind[] = [];
  /** A pick past LOADOUT_SIZE was refused: the hint says why. */
  private blocked = false;
  /** performance.now() of the last Enter/Space the picker handled (see `click`). */
  private keyTime = -1e9;

  constructor(
    private readonly ref: Ref,
    private readonly campaign: Campaign,
    /** Whether the picker's screen is the one showing. */
    private readonly isOpen: () => boolean,
    private readonly callbacks: LoadoutPickerCallbacks,
  ) {
    const grid = ref('loadoutGrid');
    for (let k = 0; k < POWERUP_KIND_COUNT; k++) {
      const info = POWERUPS[k as PowerUpKind];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'pick';
      card.dataset.kind = String(k);
      card.setAttribute('aria-pressed', 'false');
      card.style.setProperty('--c', hexColor(info.color));
      card.innerHTML = `<span class="pick-icon">${iconSvg(k as PowerUpKind)}</span><span class="pick-text"><b>${info.name}</b><span>${info.description}</span></span><i class="pick-check" aria-hidden="true"></i>`;
      grid.appendChild(card);
      this.cards.push(card);
    }
    window.addEventListener('keydown', this.onKey);
  }

  /** Sets the picker up for a level, pre-selecting `preselect` (an empty list on the first level). */
  prepare(levelIndex: number, preselect: readonly PowerUpKind[]): void {
    this.picks = preselect.filter((k, i) => preselect.indexOf(k) === i).slice(0, LOADOUT_SIZE);
    this.blocked = false;
    this.ref('loadoutLevel').textContent = this.campaign.stageLabel(levelIndex);
    this.render();
  }

  /** Starts keyboard users on the first selected card (or the first card), or on Start if ready. */
  focusFirst(): void {
    const focus = this.picks.length === LOADOUT_SIZE ? this.ref('loadoutStart') : this.cards[this.picks[0] ?? 0];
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

  private toggle(kind: PowerUpKind): void {
    const at = this.picks.indexOf(kind);
    if (at >= 0) {
      this.picks.splice(at, 1);
      this.blocked = false;
    } else if (this.picks.length < LOADOUT_SIZE) {
      this.picks.push(kind);
      this.blocked = false;
    } else {
      // A pick past the loadout is refused (nothing is replaced); the hint explains why.
      this.blocked = true;
    }
    this.render();
  }

  private render(): void {
    const full = this.picks.length >= LOADOUT_SIZE;
    this.cards.forEach((card, k) => {
      const on = this.picks.includes(k as PowerUpKind);
      card.classList.toggle('on', on);
      card.classList.toggle('locked', full && !on);
      card.setAttribute('aria-pressed', String(on));
      card.setAttribute('aria-disabled', String(full && !on));
    });
    const missing = LOADOUT_SIZE - this.picks.length;
    this.ref<HTMLButtonElement>('loadoutStart').disabled = missing !== 0;
    this.ref('loadoutHint').textContent =
      missing > 0
        ? `Pick ${missing} more`
        : this.blocked
          ? `${LOADOUT_SIZE} already chosen. Deselect one to swap it.`
          : 'Ready. Only these can drop this level.';
  }

  private confirm(): void {
    if (!this.isOpen() || this.picks.length !== LOADOUT_SIZE) return;
    const kinds = [...this.picks];
    (document.activeElement as HTMLElement | null)?.blur();
    this.callbacks.onConfirm(kinds);
  }

  /** Keyboard control: arrows move, Enter/Space toggle (or press Start), S starts, Escape leaves. */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen() || e.repeat) return;
    const start = this.ref<HTMLButtonElement>('loadoutStart');
    const cards = this.cards;
    const active = document.activeElement;
    const index = cards.indexOf(active as HTMLButtonElement);
    const last = cards.length - 1;
    let target: HTMLElement | null = null;
    switch (e.code) {
      case 'ArrowLeft':
        target = index > 0 ? cards[index - 1] : index === 0 ? null : cards[last];
        break;
      case 'ArrowRight':
        target = index >= 0 && index < last ? cards[index + 1] : index === last ? start : cards[0];
        break;
      case 'ArrowUp':
        target =
          index >= LOADOUT_COLUMNS
            ? cards[index - LOADOUT_COLUMNS]
            : index >= 0
              ? null
              : cards[last - (LOADOUT_COLUMNS - 1)];
        break;
      case 'ArrowDown':
        target =
          index >= 0 && index + LOADOUT_COLUMNS <= last
            ? cards[index + LOADOUT_COLUMNS]
            : index >= 0
              ? start
              : cards[0];
        break;
      case 'Enter':
      case 'Space':
      case 'NumpadEnter':
        this.keyTime = performance.now();
        if (index >= 0) {
          this.callbacks.onClick();
          this.toggle(index as PowerUpKind);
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
      case 'Escape':
        // Back out of the run to the main menu.
        e.preventDefault();
        this.callbacks.onClick();
        this.callbacks.onLeave();
        return;
      default:
        return;
    }
    e.preventDefault();
    target?.focus({ preventScroll: true });
  };
}
