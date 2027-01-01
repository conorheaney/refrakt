import { describe, expect, it } from 'vitest';
import { createWorld } from '../src/content/authoredWorlds';
import { GRID } from '../src/gameplay/config';
import { EditorModel } from '../editor/src/EditorModel';
import { readSession, SESSION_KEY, writeSession } from '../editor/src/session';
import { UNDO_LIMIT } from '../editor/src/undoSnapshot';

const FILE = { filename: 'test-world.json', revision: 'r1' };
const cell = (row: number, col: number): number => row * GRID.cols + col;

/** A model with a saved world open, as the editor has after loading one from the game folder. */
function opened(): EditorModel {
  const model = new EditorModel(createWorld('start'));
  model.open(createWorld('saved'), true, FILE);
  return model;
}

describe('editor model', () => {
  it('opens a saved world clean, on its first level, with no history', () => {
    const model = opened();
    expect(model.dirty).toBe(false);
    expect(model.file).toEqual(FILE);
    expect(model.selected).toBe(0);
    expect(model.canUndo).toBe(false);
    expect(model.canRedo).toBe(false);
  });

  it('fills in the play areas of a draft without them, which is a change to save', () => {
    const draft = createWorld('draft');
    delete draft.playAreas;
    const model = new EditorModel(createWorld('start'));
    model.open(draft, true, FILE);
    expect(model.data.playAreas?.ball).toBeDefined();
    expect(model.data.playAreas?.paddle).toBeDefined();
    expect(model.dirty).toBe(true);
    // The world handed in is left alone.
    expect(draft.playAreas).toBeUndefined();
  });

  it('paints a stroke as one undo step, and repainting a cell changes nothing', () => {
    const model = opened();
    model.snapshot();
    expect(model.paint(cell(0, 0), '1')).toBe(true);
    expect(model.paint(cell(0, 1), '1')).toBe(true);
    expect(model.paint(cell(0, 1), '1')).toBe(false);
    expect(model.level.rows[0].slice(0, 3)).toBe('11.');
    expect(model.dirty).toBe(true);
    expect(model.history(true)).toBe(true);
    expect(model.level.rows[0].slice(0, 3)).toBe('...');
    expect(model.canUndo).toBe(false);
    expect(model.history(false)).toBe(true);
    expect(model.level.rows[0].slice(0, 3)).toBe('11.');
  });

  it('undoes and redoes mixed edits in order, and a new edit drops the redo steps', () => {
    const model = opened();
    model.setWorldName('First');
    model.fillRow(2, 'S');
    model.setLevelName('ROW TWO');
    model.history(true);
    model.history(true);
    expect(model.data.world.name).toBe('First');
    expect(model.level.rows[2]).toBe('.'.repeat(GRID.cols));
    expect(model.level.name).toBe('LEVEL 1');
    model.history(false);
    expect(model.level.rows[2]).toBe('S'.repeat(GRID.cols));
    expect(model.canRedo).toBe(true);
    model.clearLevel();
    expect(model.canRedo).toBe(false);
    expect(model.level.rows.every((row) => row === '.'.repeat(GRID.cols))).toBe(true);
    expect(model.history(false)).toBe(false);
  });

  it(`keeps the last ${UNDO_LIMIT} steps`, () => {
    const model = opened();
    for (let i = 0; i < UNDO_LIMIT + 5; i++) model.setWorldName(`Name ${i}`);
    let steps = 0;
    while (model.history(true)) steps++;
    expect(steps).toBe(UNDO_LIMIT);
    expect(model.data.world.name).toBe('Name 4');
  });

  it('edits only the selected level, which stays within the world', () => {
    const model = opened();
    model.selectLevel(42);
    expect(model.selected).toBe(14);
    model.selectLevel(-3);
    expect(model.selected).toBe(0);
    model.selectLevel(4);
    model.snapshot();
    model.paint(cell(1, 1), 'X');
    expect(model.data.levels[4].rows[1][1]).toBe('X');
    expect(model.data.levels[3].rows[1][1]).toBe('.');
  });

  it("sets a level's time goal, storing it only when it is not the default", () => {
    const model = opened();
    expect(model.timeLimit).toBe(60);
    model.setTimeLimit(90);
    expect(model.timeLimit).toBe(90);
    expect(model.data.levels[1].timeLimit).toBeUndefined();
    model.setTimeLimit(60);
    expect('timeLimit' in model.level).toBe(false);
    model.history(true);
    expect(model.timeLimit).toBe(90);
    model.selectLevel(5);
    expect(model.timeLimit).toBe(90);
    model.selectLevel(10);
    expect(model.timeLimit).toBe(120);
  });

  it('sets how many power-ups a level lets the player pick, storing it only when it is not the default', () => {
    const model = opened();
    const picks = model.data.levels.map((_, i) => {
      model.selectLevel(i);
      return model.picks;
    });
    expect(picks).toEqual([1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3]);
    model.selectLevel(0);
    model.setPicks(4);
    expect([model.picks, model.level.powerUpDrops]).toEqual([4, 4]);
    model.setPicks(1);
    expect('powerUpDrops' in model.level).toBe(false);
    model.history(true);
    expect(model.picks).toBe(4);
  });

  it("turns a level's own drops on and off, storing them only when not the default", () => {
    const model = opened();
    const levels = (drop: 'extraLife' | 'slow') =>
      model.data.levels.flatMap((_, i) => {
        model.selectLevel(i);
        return model.levelDrops.includes(drop) ? [i + 1] : [];
      });
    expect(levels('extraLife')).toEqual([5, 10]);
    expect(levels('slow')).toEqual([3, 8, 13]);
    model.selectLevel(4);
    model.setLevelDrop('extraLife', false);
    expect([model.levelDrops, model.level.extraLife]).toEqual([[], false]);
    model.setLevelDrop('extraLife', true);
    expect('extraLife' in model.level).toBe(false);
    model.history(true);
    expect(model.levelDrops).toEqual([]);
    model.selectLevel(1);
    model.setLevelDrop('extraLife', true);
    model.setLevelDrop('slow', true);
    expect(model.levelDrops).toEqual(['extraLife', 'slow']);
  });

  it('undoes a background upload and its removal', () => {
    const model = opened();
    model.setBackground('data:image/jpeg;base64,AAAA');
    model.removeBackground();
    expect(model.data.backgroundImage).toBeUndefined();
    model.history(true);
    expect(model.data.backgroundImage).toBe('data:image/jpeg;base64,AAAA');
    model.history(true);
    expect(model.data.backgroundImage).toBeUndefined();
  });

  it('takes hazards, areas and ambience from the tools as one undo step each, dropping empty ones', () => {
    const model = opened();
    model.commitHazards([{ kind: 'wisps' }]);
    expect(model.data.hazards).toEqual([{ kind: 'wisps' }]);
    model.commitHazards([]);
    expect(model.data.hazards).toBeUndefined();
    model.commitHazardParts({ hazard: 'wisps', hazards: [], hazardCues: { wisps: { action: 'appear' } } });
    expect(model.data.hazard).toBe('wisps');
    expect(model.data.hazards).toBeUndefined();
    expect(model.data.hazardCues).toEqual({ wisps: { action: 'appear' } });
    const paddle = {
      points: [
        { x: -5, y: -9 },
        { x: 5, y: -9 },
        { x: 5, y: -8 },
        { x: -5, y: -8 },
      ],
      radius: 0,
    };
    model.commitArea('paddle', paddle);
    expect(model.data.playAreas?.paddle).toEqual(paddle);
    expect(model.data.playAreas?.paddle).not.toBe(paddle);
    model.commitAmbience(undefined);
    expect(model.data.ambience).toBeUndefined();
    let steps = 0;
    while (model.history(true)) steps++;
    expect(steps).toBe(5);
  });

  it('stays unsaved after a save when it was edited while the save was being written', () => {
    const model = new EditorModel(createWorld('new'));
    expect(model.dirty).toBe(true);
    const copy = structuredClone(model.data);
    model.saved(copy, FILE);
    expect(model.dirty).toBe(false);
    expect(model.file).toEqual(FILE);
    const second = structuredClone(model.data);
    model.setWorldName('Changed meanwhile');
    model.saved(second, { ...FILE, revision: 'r2' });
    expect(model.dirty).toBe(true);
    expect(model.file?.revision).toBe('r2');
  });
});

describe('editor session', () => {
  it('round-trips through storage, and reads damaged or missing storage as empty', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    };
    expect(readSession(storage)).toEqual({});
    writeSession(storage, { world: 'a.json', level: 3, intent: 'arena', arena: 'paddle', guides: false });
    expect(readSession(storage)).toEqual({
      world: 'a.json',
      level: 3,
      intent: 'arena',
      arena: 'paddle',
      guides: false,
    });
    values.set(SESSION_KEY, '{not json');
    expect(readSession(storage)).toEqual({});
    values.set(SESSION_KEY, '7');
    expect(readSession(storage)).toEqual({});
    // Storage that refuses writes (private mode, full) is not an error.
    expect(() =>
      writeSession(
        {
          setItem: () => {
            throw new Error('full');
          },
        },
        {},
      ),
    ).not.toThrow();
  });
});
