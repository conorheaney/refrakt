import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { FIRST_WAIT, LAST_LEVEL_WAIT } from '../../src/gameplay/ambience/AmbienceClock';
import type { AmbienceSettings, SecondsRange } from '../../src/gameplay/ambience/settings';
import { CUEABLE_HAZARDS, type CueableHazard, type HazardCue } from '../../src/gameplay/hazards/hazards';
import { HAZARDS, RESPONSE_LABELS } from './HazardChoice';

const SVG = 'http://www.w3.org/2000/svg';

/** The strip's layout, in pixels: lane names on the left, a row for the hazard's tags, the lanes, then the axis. */
const PLOT_L = 104;
const PAD_R = 28;
const TAG_H = 20;
const LANE_H = 14;
const LANE_GAP = 6;
/** The gap between the level's first wait and the cycle, where the axis starts again. */
const LEAD_GAP = 26;

/** Each phase's colour: the warning amber (like the drain), the action pink (like the ambience lines), calm teal. */
const PHASES = [
  { key: 'warning', label: 'Warning', color: '#ffc46b' },
  { key: 'action', label: 'Action', color: '#ff6fd8' },
  { key: 'calm', label: 'Calm', color: '#88dcff' },
] as const;

const fmt = (n: number): string => String(Math.round(n * 10) / 10);
const seconds = ([a, b]: SecondsRange): string => (a === b ? `${fmt(a)} s` : `${fmt(a)}–${fmt(b)} s`);
const plus = (a: SecondsRange, b: SecondsRange): SecondsRange => [a[0] + b[0], a[1] + b[1]];

/**
 * One ambience cycle (AmbienceClock) drawn across the bottom of the editor, from its warning pulse to the next: a
 * lane for each phase, solid where it is certain to be under way and faded where it may be (each cycle picks its
 * own times within the ranges), and a tag at each pulse the world's hazard responds to. Exact times are in each
 * bar's tooltip. A long calm is drawn shortened (a break on the axis) so a short warning and action stay readable.
 */
export function drawCycleTimeline(box: HTMLElement, ambience: AmbienceSettings, world: AuthoredWorld): void {
  const { warning, action, calm } = ambience;
  const spans: Record<(typeof PHASES)[number]['key'], { start: SecondsRange; end: SecondsRange }> = {
    warning: { start: [0, 0], end: warning },
    action: { start: warning, end: plus(warning, action) },
    calm: { start: plus(warning, action), end: plus(plus(warning, action), calm) },
  };
  const total = spans.calm.end[1];

  const width = Math.max(400, box.clientWidth);
  const plotR = width - PAD_R;
  const plotW = plotR - PLOT_L;
  // First the wait from the level's start to its first warning (half a calm: AmbienceClock), on its own axis; then
  // the cycle, which repeats, on one starting again from that warning.
  const firstWait: SecondsRange = [calm[0] * FIRST_WAIT, calm[1] * FIRST_WAIT];
  const leadW = Math.min(0.22, Math.max(0.1, firstWait[1] / (firstWait[1] + total))) * (plotW - LEAD_GAP);
  const leadX = (t: number): number => PLOT_L + (t / firstWait[1]) * leadW;
  const cycleL = PLOT_L + leadW + LEAD_GAP;
  const cycleW = plotR - cycleL;
  // Linear, unless the calm would squeeze the warning and action into a sliver: then everything up to just past
  // the latest exit takes a third of the width, and the rest of the calm the remainder.
  const early = spans.calm.start[1];
  const breakAt = early > 0 ? early + Math.max(1, early * 0.15) : 0;
  const broken = breakAt > 0 && breakAt / total < 0.25;
  const x = (t: number): number => {
    if (!broken) return cycleL + (t / total) * cycleW;
    const first = cycleW / 3;
    return t <= breakAt
      ? cycleL + (t / breakAt) * first
      : cycleL + first + ((t - breakAt) / (total - breakAt)) * (cycleW - first);
  };

  const svg = document.createElementNS(SVG, 'svg');
  const node = (name: string, attrs: Record<string, string | number>, parent: Element = svg): SVGElement => {
    const n = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
    parent.append(n);
    return n;
  };
  const text = (content: string, attrs: Record<string, string | number>, parent: Element = svg): void => {
    node('text', attrs, parent).textContent = content;
  };
  const laneY = (i: number): number => TAG_H + i * (LANE_H + LANE_GAP);
  const lanesBottom = laneY(PHASES.length) - LANE_GAP;

  const lastCalm: SecondsRange = [calm[0] * LAST_LEVEL_WAIT, calm[1] * LAST_LEVEL_WAIT];
  const calmColor = PHASES[2].color;
  {
    // The level's first wait, in the calm lane: certain up to its shortest, faded up to its longest.
    const y = laneY(2);
    const g = node('g', { fill: calmColor });
    node('title', {}, g).textContent =
      `Level start to the first warning: ${seconds(firstWait)} (level 10: ${seconds([lastCalm[0] * FIRST_WAIT, lastCalm[1] * FIRST_WAIT])})`;
    node('rect', { x: PLOT_L, y, width: leadW, height: LANE_H, rx: 3, 'fill-opacity': 0.3 }, g);
    node('rect', { x: PLOT_L, y, width: leadX(firstWait[0]) - PLOT_L, height: LANE_H, rx: 3 }, g);
    node('line', {
      x1: PLOT_L,
      x2: PLOT_L,
      y1: TAG_H - 4,
      y2: laneY(PHASES.length) - LANE_GAP,
      class: 'timeline-start',
    });
    text('Level start', { x: PLOT_L + 4, y: TAG_H / 2 - 1, class: 'timeline-start-label' });
  }
  PHASES.forEach((phase, i) => {
    const y = laneY(i);
    const mid = y + LANE_H / 2;
    const { start, end } = spans[phase.key];
    const range = ambience[phase.key];
    text(phase.label, { x: 18, y: mid, class: 'timeline-label' });
    node('line', { x1: PLOT_L, x2: plotR, y1: mid, y2: mid, class: 'timeline-track' });
    const g = node('g', { fill: phase.color, stroke: phase.color });
    node('title', {}, g).textContent =
      `${phase.label}: ${seconds(range)}` + (phase.key === 'calm' ? ` (level 10: ${seconds(lastCalm)})` : '');
    if (range[1] === 0) {
      // None (no warning) or over in a moment (an instant action): a tick where it would start.
      node('rect', { x: x(start[0]) - 1, y, width: 2, height: LANE_H, stroke: 'none' }, g);
      return;
    }
    // Faded: it may be under way. Solid: it certainly is (from its latest start to its earliest end).
    const w = x(end[1]) - x(start[0]);
    node('rect', { x: x(start[0]), y, width: w, height: LANE_H, rx: 3, 'fill-opacity': 0.3, stroke: 'none' }, g);
    if (end[0] > start[1])
      node('rect', { x: x(start[1]), y, width: x(end[0]) - x(start[1]), height: LANE_H, rx: 3, stroke: 'none' }, g);
  });

  // A tag above the lanes at each pulse the hazard responds to, with a dashed line down through them.
  const hazard = world.hazard;
  const cueable = !!hazard && (CUEABLE_HAZARDS as readonly string[]).includes(hazard);
  const responses = (cueable && world.hazardCues?.[hazard as CueableHazard]) || {};
  const pulses: [HazardCue, SecondsRange, string][] = [
    ['warning', [0, 0], PHASES[0].color],
    ['action', spans.action.start, PHASES[1].color],
    ['exit', spans.calm.start, PHASES[2].color],
  ];
  let tagEnd = PLOT_L + 4 + 'Level start'.length * 7;
  for (const [cue, when, color] of pulses) {
    const response = responses[cue];
    // A warning of 0 never comes, so nothing is set off by it.
    if (!response || !hazard || (cue === 'warning' && warning[1] === 0)) continue;
    const g = node('g', { class: 'timeline-cue' });
    node('title', {}, g).textContent = `${cue[0].toUpperCase()}${cue.slice(1)} pulse at ${seconds(when)}`;
    const tx = x(when[0]);
    node('line', { x1: tx, x2: tx, y1: TAG_H - 4, y2: lanesBottom, stroke: color, class: 'timeline-cue-line' }, g);
    // Tags that would run into the one before sit a little further along.
    const left = Math.max(tx, tagEnd + 10);
    const label = `${HAZARDS[hazard].label} ${RESPONSE_LABELS[response].toLowerCase()}`;
    text(label, { x: left + 4, y: TAG_H / 2 - 1, fill: color, class: 'timeline-cue-label' }, g);
    tagEnd = left + 4 + label.length * 7;
  }

  // The axis and its ticks, with the break if the calm is shortened.
  const axisY = lanesBottom + 5;
  node('line', { x1: PLOT_L, x2: PLOT_L + leadW, y1: axisY, y2: axisY, class: 'timeline-axis' });
  node('line', { x1: cycleL, x2: plotR, y1: axisY, y2: axisY, class: 'timeline-axis' });
  for (const [t, anchor] of [
    [0, 'start'],
    [firstWait[1], 'end'],
  ] as const) {
    const tx = leadX(t);
    node('line', { x1: tx, x2: tx, y1: axisY, y2: axisY + 4, class: 'timeline-axis' });
    const label = t === 0 ? '0' : `${seconds(firstWait)}`;
    text(label, { x: tx, y: axisY + 15, class: 'timeline-tick-label', style: `text-anchor: ${anchor}` });
  }
  const tickTo = broken ? breakAt : total;
  const step = niceStep(tickTo, Math.max(3, Math.round((x(tickTo) - PLOT_L) / 90)));
  const ticks = new Set<number>([0, total]);
  for (let t = step; t < tickTo - step * 0.3; t += step) ticks.add(t);
  if (broken) {
    const farStep = niceStep(total - breakAt, Math.max(2, Math.round((plotR - x(breakAt)) / 90)));
    for (let t = Math.ceil(breakAt / farStep) * farStep; t < total; t += farStep) ticks.add(t);
  }
  let lastX = -Infinity;
  for (const t of [...ticks].sort((a, b) => a - b)) {
    const tx = x(t);
    node('line', { x1: tx, x2: tx, y1: axisY, y2: axisY + 4, class: 'timeline-axis' });
    // Labels that would crowd the one before, or the end's (always labelled), are left out.
    if (t !== total && (tx - lastX < 44 || x(total) - tx < 44)) continue;
    text(t === total ? `${fmt(t)} s` : fmt(t), { x: tx, y: axisY + 15, class: 'timeline-tick-label' });
    lastX = tx;
  }
  if (broken) {
    const bx = x(breakAt);
    for (const dx of [-3, 3])
      node('line', { x1: bx + dx - 3, x2: bx + dx + 3, y1: axisY + 5, y2: axisY - 5, class: 'timeline-break' });
  }
  const height = axisY + 20;
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  box.replaceChildren(svg);
  box.setAttribute(
    'aria-label',
    `One ambience cycle: warning ${seconds(warning)}, action ${seconds(action)}, calm ${seconds(calm)}.`,
  );
}

/** A round step (1, 2 or 5 times a power of ten) giving about `count` ticks across `span`. */
function niceStep(span: number, count: number): number {
  if (span <= 0) return 1;
  const rough = span / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const unit = rough / power;
  return (unit < 1.5 ? 1 : unit < 3.5 ? 2 : unit < 7.5 ? 5 : 10) * power;
}
