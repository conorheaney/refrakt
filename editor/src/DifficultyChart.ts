import { clearRate, interval, SKILLS, type Report, type Source } from './assessment';
import { clock } from '../../src/app/clock';
import { make } from './dom';

export type Measure = 'score' | 'clears' | 'time';
/** What you did on a level, from your recorded attempts. */
export interface Personal {
  score: number;
  time: number;
  clears: number;
  runs: number;
}
export interface ChartData {
  reports: Report[];
  source?: Source;
  baseline?: Source;
  you: (Personal | undefined)[];
  condition: string;
  measure: Measure;
  selected: number;
}

const SVG = 'http://www.w3.org/2000/svg';
const HEIGHT = 216;
const PLOT = { left: 44, right: 14, top: 12, bottom: 26 };
/** The players' colours, told apart by colour-blind readers too; the editor's mint is the overall result. */
const SERIES: Record<string, { name: string; color: string }> = {
  all: { name: 'Simulation', color: '#a5e7de' },
  you: { name: 'You', color: '#ffdc99' },
  beginner: { name: 'Beginner', color: '#3987e5' },
  intermediate: { name: 'Intermediate', color: '#199e70' },
  expert: { name: 'Expert', color: '#9085e9' },
};
export const skillColor = (skill: string): string => SERIES[skill].color;
const percent = (n: number): string => `${Math.round(n * 100)}%`;

interface Line {
  key: string;
  values: (number | undefined)[];
  /** Separate marks rather than a line: your attempts are few and levels apart. */
  dots?: boolean;
}

function lines(data: ChartData): Line[] {
  const { reports, source, you, measure, condition } = data;
  if (measure === 'score')
    return [
      { key: 'all', values: reports.map((r) => r.row?.score) },
      { key: 'you', values: you.map((y) => y?.score), dots: true },
    ];
  const split = reports.some((r) => r.row?.comparisons);
  const runs = (source?.runs ?? 0) / (split ? SKILLS.length : 1);
  return (split ? SKILLS : ['all']).map((key) => ({
    key,
    values: reports.map(({ row, layout, stale }) => {
      const sample = split ? row?.comparisons?.[condition]?.[key] : row;
      if (!sample) return undefined;
      if (measure === 'clears') return clearRate(sample.clears, runs);
      return stale ? undefined : sample.time / layout.seconds;
    }),
  }));
}

/** One point per level: the world's difficulty curve, or each player's clear rate or share of the clock. */
export function drawChart(box: HTMLElement, data: ChartData, pick: (stage: number) => void): void {
  const { reports, measure, selected, source, baseline } = data;
  const width = Math.max(420, box.clientWidth);
  const n = reports.length;
  const slot = (width - PLOT.left - PLOT.right) / n;
  const x = (i: number): number => PLOT.left + slot * (i + 0.5);
  const [low, high] = measure === 'score' ? [2.5, 9.5] : [0, 1];
  const bottom = HEIGHT - PLOT.bottom;
  const y = (v: number): number =>
    bottom - ((Math.max(low, Math.min(high, v)) - low) / (high - low)) * (bottom - PLOT.top);
  const svg = document.createElementNS(SVG, 'svg');
  const node = (name: string, attrs: Record<string, string | number>, text = ''): SVGElement => {
    const element = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
    element.textContent = text;
    svg.append(element);
    return element;
  };
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(HEIGHT));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'The level table below holds the same values');

  node('rect', { class: 'chart-selected', x: x(selected) - slot / 2, y: 4, width: slot, height: HEIGHT - 4, rx: 5 });
  for (const tick of measure === 'score' ? [3, 5, 7, 9] : [0, 0.25, 0.5, 0.75, 1]) {
    node('line', { class: 'chart-grid', x1: PLOT.left, x2: width - PLOT.right, y1: y(tick), y2: y(tick) });
    node(
      'text',
      { class: 'chart-label', x: PLOT.left - 9, y: y(tick), 'text-anchor': 'end', 'dominant-baseline': 'middle' },
      measure === 'score' ? String(tick) : percent(tick),
    );
  }
  reports.forEach((_, i) =>
    node(
      'text',
      {
        class: i === selected ? 'chart-label current' : 'chart-label',
        x: x(i),
        y: HEIGHT - 8,
        'text-anchor': 'middle',
      },
      String(i + 1),
    ),
  );
  const path = (values: (number | undefined)[]): string => {
    let gap = true;
    return values
      .map((v, i) => {
        if (v === undefined) {
          gap = true;
          return '';
        }
        const point = `${gap ? 'M' : 'L'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`;
        gap = false;
        return point;
      })
      .join('');
  };

  const drawn = lines(data);
  const has = (line: Line) => line.values.some((v) => v !== undefined);
  const legend = make('div', 'chart-legend');
  const key = (name: string, className: string, color = '') => {
    const mark = make('i', className);
    mark.style.color = color;
    legend.append(make('span', '', mark, name));
  };
  if (measure === 'score' && source) {
    node('path', { class: 'chart-even', d: path(reports.map((_, i) => 3 + (6 * i) / Math.max(1, n - 1))) });
    if (baseline) node('path', { class: 'chart-before', d: path(baseline.rows.map((row) => row.score)) });
  }
  for (const line of drawn.filter(has)) {
    const { name, color } = SERIES[line.key];
    key(name, line.dots ? 'dot' : 'line', color);
    if (!line.dots) node('path', { class: 'chart-line', d: path(line.values), stroke: color });
    line.values.forEach((v, i) => {
      if (v === undefined) return;
      const hollow = !line.dots && reports[i].stale;
      node('circle', {
        class: 'chart-dot',
        cx: x(i),
        cy: y(v),
        r: hollow ? 4 : 4.5,
        fill: hollow ? '#0e1a2b' : color,
        stroke: hollow ? color : '#0e1a2b',
      });
    });
  }
  if (measure === 'score' && source) {
    if (baseline) key('Before', 'line before');
    key('Even climb', 'line even');
  }
  if (reports.some((r) => r.stale)) key('Edited since', 'dot hollow');

  const tip = make('div', 'chart-tip');
  tip.hidden = true;
  const hover = (i: number): void => {
    const { row, layout, stale } = reports[i];
    const rows = drawn.flatMap((line) => {
      const v = line.values[i];
      if (v === undefined) return [];
      const mark = make('i', line.dots ? 'dot' : 'line');
      mark.style.color = SERIES[line.key].color;
      let value = measure === 'score' ? v.toFixed(1) : percent(v);
      if (measure === 'time') value += ` · ${clock(v * layout.seconds)}`;
      if (measure === 'clears' && source) {
        const runs = line.key === 'all' ? source.runs : source.runs / SKILLS.length;
        const [from, to] = interval(Math.round(v * runs), runs);
        value += ` (${percent(from)}–${percent(to)})`;
      }
      return [make('div', '', mark, `${SERIES[line.key].name} `, make('b', '', value))];
    });
    if (measure === 'score' && baseline?.rows[i])
      rows.push(make('div', '', make('i', 'line before'), 'Before ', make('b', '', baseline.rows[i].score.toFixed(1))));
    tip.replaceChildren(make('strong', '', `${i + 1} · ${layout.level.name}`), ...rows);
    if (stale) tip.append(make('small', '', 'Edited since this was simulated'));
    else if (!row) tip.append(make('small', '', 'Not simulated yet'));
    tip.hidden = false;
    const left = x(i) + 14;
    tip.style.left = `${left + tip.offsetWidth > width ? x(i) - 14 - tip.offsetWidth : left}px`;
  };
  // Whole columns take the pointer, so no dot has to be hit exactly.
  reports.forEach((_, i) => {
    const target = node('rect', { class: 'chart-hit', x: x(i) - slot / 2, y: 0, width: slot, height: HEIGHT });
    target.addEventListener('pointerenter', () => hover(i));
    target.addEventListener('pointerleave', () => (tip.hidden = true));
    target.addEventListener('click', () => pick(i));
  });
  const plot = make('div', 'chart-plot', svg, tip);
  if (!drawn.some(has)) plot.append(make('p', 'chart-empty', 'Run a simulation to see how this world climbs.'));
  box.replaceChildren(legend, plot);
}
