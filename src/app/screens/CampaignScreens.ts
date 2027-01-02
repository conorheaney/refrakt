import type { Campaign } from '../../content/campaign';
import { PLAYER } from '../../gameplay/config';
import { fmt } from '../format';
import { NAME_LENGTH, playerName, samePlayer, savePoint, type SavedGame } from '../saves';
import type { Ref } from '../uiRefs';

/** One way to answer a question on the confirm screen. */
export interface Answer {
  readonly label: string;
  choose(): void;
}

const savedOn = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * The campaign's menus: the title screen's Continue and Load game, naming a new player, the list of saved games, and
 * the question asked before anything is lost. Names are the player's own text, so they only ever go in as text.
 */
export class CampaignScreens {
  private saves: readonly SavedGame[] = [];
  private answers: readonly Answer[] = [];

  constructor(
    private readonly ref: Ref,
    private readonly campaign: Campaign,
  ) {
    const name = this.nameInput;
    name.maxLength = NAME_LENGTH;
    name.addEventListener('input', () => this.checkName());
    ref('newGameForm').addEventListener('submit', (e) => e.preventDefault()); // Start's click does it
    ref('newGameWorld').textContent = campaign.worlds[0].def.name;
  }

  private get nameInput(): HTMLInputElement {
    return this.ref<HTMLInputElement>('playerName');
  }

  /** The name typed, tidied. */
  get name(): string {
    return playerName(this.nameInput.value);
  }

  /** The save Continue takes up: the latest that can still be played. */
  get latest(): SavedGame | null {
    return this.saves.find((save) => savePoint(save, this.campaign)) ?? null;
  }

  find(id: string): SavedGame | null {
    return this.saves.find((save) => save.id === id) ?? null;
  }

  /** "Outer Space Level 4", or what became of it. */
  placeOf(save: SavedGame): string {
    const point = savePoint(save, this.campaign);
    return point ? this.campaign.stageLabel(point.level) : `${save.world} is no longer here`;
  }

  setSaves(saves: readonly SavedGame[]): void {
    this.saves = saves;
    const { latest } = this;
    this.ref('menuContinue').hidden = !latest;
    if (latest) this.ref('continueInfo').textContent = `${latest.player} · ${this.placeOf(latest)}`;
    this.ref('menuNew').classList.toggle('lead', !latest);
    this.ref('menuLoad').hidden = saves.length === 0;
    this.ref('saveList').replaceChildren(...saves.map((save) => this.row(save)));
    this.ref('noSaves').hidden = saves.length > 0;
  }

  openNewGame(): void {
    this.nameInput.value = '';
    this.checkName();
  }

  /** Start waits for a name; one with a saved game says what using it again will mean. */
  private checkName(): void {
    const { name } = this;
    this.ref<HTMLButtonElement>('newGameStart').disabled = !name;
    const taken = this.saves.find((save) => samePlayer(save.player, name));
    const hint = this.ref('nameHint');
    hint.textContent = taken
      ? `${taken.player} has a saved game at ${this.placeOf(taken)}. Saving this new game will replace it.`
      : 'Once you clear a level, you can save your game and come back to it later.';
    hint.classList.toggle('warn', taken !== undefined);
  }

  ask(title: string, text: string, answers: readonly Answer[]): void {
    this.answers = answers;
    this.ref('confirmTitle').textContent = title;
    this.ref('confirmText').textContent = text;
    this.ref('confirmAnswers').replaceChildren(
      ...answers.map(({ label }, i) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'btn';
        button.dataset.answer = String(i);
        button.textContent = label;
        return button;
      }),
    );
  }

  answer(index: number): void {
    this.answers[index]?.choose();
  }

  private row(save: SavedGame): HTMLElement {
    const li = document.createElement('li');
    li.dataset.row = '';
    li.innerHTML = `
      <button type="button" class="btn save">
        <span class="save-who"><b></b><small></small></span>
        <span class="pips" role="img" aria-label="Lives: ${save.lives}">${Array.from(
          { length: PLAYER.maxLives },
          (_, i) => `<i class="${i < save.lives ? 'full' : ''}"></i>`,
        ).join('')}</span>
        <span class="save-score"><b>${fmt.format(save.score)}</b><small></small></span>
      </button>
      <button type="button" class="btn aside"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6 18 18M18 6 6 18"/></svg></button>`;
    const [load, remove] = li.querySelectorAll('button');
    load.dataset.load = save.id;
    load.disabled = !savePoint(save, this.campaign);
    load.querySelector('.save-who b')!.textContent = save.player;
    load.querySelector('.save-who small')!.textContent = this.placeOf(save);
    load.querySelector('.save-score small')!.textContent = savedOn.format(save.savedAt);
    remove.dataset.delete = save.id;
    remove.setAttribute('aria-label', `Delete ${save.player}'s saved game`);
    return li;
  }
}
