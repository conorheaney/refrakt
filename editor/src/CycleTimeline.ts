import type { AuthoredWorld } from '../../src/content/authoredWorlds';
import { FIRST_WAIT, LAST_LEVEL_WAIT } from '../../src/gameplay/ambience/AmbienceClock';
import type { AmbienceSettings, SecondsRange } from '../../src/gameplay/ambience/settings';
import { CUEABLE_HAZARDS, type CueableHazard, type HazardCue } from '../../src/gameplay/hazards/hazardCues';
import { RESPONSE_LABELS } from './HazardChoice';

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

/** Each cueable hazard's name at the head of the tag row (short, to fit beside the lane names). */
const SHORT_NAMES: Record<CueableHazard, string> = {
  snakes: 'Snakes',
  scarabs: 'Scarabs',
  wisps: 'Wisps',
  wormholes: 'Wormholes',
  kraken: 'Kraken',
};

const fmt = (n: number): string => String(Math.round(n * 10) / 10);
const seconds = ([a, b]: SecondsRange): string => (a === b ? `${fmt(a)} s` : `${fmt(a)}–${fmt(b)} s`);

/**
 * One ambience cycle (AmbienceClock) drawn across the bottom of the editor, for the world being edited: the wait from
 * the level's start to its first warning, then the cycle from its warning pulse to the next. Each phase is a bar at
 * its longest, end to end, with its range written on it (each cycle picks its own times within the ranges), and a
 * tag at each pulse the world's hazard responds to. A long calm is drawn shortened (a break on the axis) so a short
 * warning and action stay readable.
 */
export function drawCycleTimeline(box: HTMLElement, ambience: AmbienceSettings, world: AuthoredWorld): void {
  const { warning, action, calm } = ambience;
  // Each phase starts where the one before ends at its longest.
  const spans: Record<(typeof PHASES)[number]['key'], { start: number; end: number }> = {
    warning: { start: 0, end: warning[1] },
    action: { start: warning[1], end: warning[1] + action[1] },
    calm: { start: warning[1] + action[1], end: warning[1] + action[1] + calm[1] },
  };
  const total = spans.calm.end;

  const width = Math.max(400, box.clientWidth);
  const plotR = width - PAD_R;
  const plotW = plotR - PLOT_L;
  // First the wait from the level's start to its first warning (half a calm: AmbienceClock), on its own axis; then
  // the cycle, which repeats, on one starting again from that warning.
  const firstWait: SecondsRange = [calm[0] * FIRST_WAIT, calm[1] * FIRST_WAIT];
  const leadW = Math.min(0.22, Math.max(0.1, firstWait[1] / (firstWait[1] + total))) * (plotW - LEAD_GAP);
  const cycleL = PLOT_L + leadW + LEAD_GAP;
  const cycleW = plotR - cycleL;
  // Linear, unless the calm would squeeze the warning and action into a sliver: then everything up to just past
  // the exit takes a third of the width, and the rest of the calm the remainder.
  const early = spans.calm.start;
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

  /** A phase's bar from x0 to x1 with its range written on it (when it fits), and the range on hover. */
  const bar = (x0: number, x1: number, y: number, color: string, range: SecondsRange, tip: string): void => {
    const g = node('g', { fill: color });
    node('title', {}, g).textContent = tip;
    if (x1 - x0 < 2) {
      // None (no warning) or over in a moment (an instant action): a tick where it would be.
      node('rect', { x: x0 - 1, y, width: 2, height: LANE_H }, g);
      return;
    }
    node('rect', { x: x0, y, width: x1 - x0, height: LANE_H, rx: 3 }, g);
    const label = seconds(range);
    if (x1 - x0 > label.length * 7 + 8)
      text(label, { x: x0 + 5, y: y + LANE_H / 2 + 0.5, class: 'timeline-bar-label' }, g);
  };

  const lastCalm: SecondsRange = [calm[0] * LAST_LEVEL_WAIT, calm[1] * LAST_LEVEL_WAIT];
  const calmColor = PHASES[2].color;
  // The level's first wait, in the calm lane.
  bar(
    PLOT_L,
    PLOT_L + leadW,
    laneY(2),
    calmColor,
    firstWait,
    `Level start to the first warning: ${seconds(firstWait)} (last level: ${seconds([lastCalm[0] * FIRST_WAIT, lastCalm[1] * FIRST_WAIT])})`,
  );
  node('line', { x1: PLOT_L, x2: PLOT_L, y1: TAG_H - 4, y2: lanesBottom, class: 'timeline-start' });
  text('Level start', { x: PLOT_L + 4, y: TAG_H / 2 - 1, class: 'timeline-start-label' });
  PHASES.forEach((phase, i) => {
    const y = laneY(i);
    const mid = y + LANE_H / 2;
    const range = ambience[phase.key];
    text(phase.label, { x: 18, y: mid, class: 'timeline-label' });
    node('line', { x1: PLOT_L, x2: plotR, y1: mid, y2: mid, class: 'timeline-track' });
    const tip =
      `${phase.label}: ${seconds(range)} each cycle` +
      (phase.key === 'calm' ? ` (last level: ${seconds(lastCalm)})` : '');
    bar(x(spans[phase.key].start), x(spans[phase.key].end), y, phase.color, range, tip);
  });

  // A tag above the lanes at each pulse the hazard responds to, with a dashed line down through them.
  const hazard = world.hazard;
  const cueable = !!hazard && (CUEABLE_HAZARDS as readonly string[]).includes(hazard);
  const responses = (cueable && world.hazardCues?.[hazard as CueableHazard]) || {};
  const pulses: [HazardCue, number, string, string][] = [
    ['warning', 0, PHASES[0].color, 'Warning pulse: the start of each cycle'],
    ['action', spans.action.start, PHASES[1].color, `Action pulse: when the warning ends (after ${seconds(warning)})`],
    ['exit', spans.calm.start, PHASES[2].color, `Exit pulse: when the action ends (after ${seconds(action)})`],
  ];
  let tagEnd = PLOT_L + 4 + 'Level start'.length * 7;
  // The hazard is named once, at the head of the tag row; each tag is then its response and when it comes.
  if (hazard && Object.keys(responses).length)
    text(SHORT_NAMES[hazard as CueableHazard], { x: 18, y: TAG_H / 2 - 1, class: 'timeline-label timeline-hazard' });
  for (const [cue, when, color, tip] of pulses) {
    const response = responses[cue];
    // A warning of 0 never comes, so nothing is set off by it.
    if (!response || !hazard || (cue === 'warning' && warning[1] === 0)) continue;
    const g = node('g', { class: 'timeline-cue' });
    node('title', {}, g).textContent = tip;
    const tx = x(when);
    node('line', { x1: tx, x2: tx, y1: TAG_H - 4, y2: lanesBottom, stroke: color, class: 'timeline-cue-line' }, g);
    // Tags that would run into the one before sit a little further along.
    const left = Math.max(tx, tagEnd + 10);
    const label = RESPONSE_LABELS[response];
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
    const tx = PLOT_L + (t / firstWait[1]) * leadW;
    node('line', { x1: tx, x2: tx, y1: axisY, y2: axisY + 4, class: 'timeline-axis' });
    const label = t === 0 ? '0' : `${fmt(t)} s`;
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
