import { describe, expect, it } from 'vitest';
import { FLIGHT_TIME, FLIGHT_TRAIL, flightPose, ScoreFlights } from '../src/app/scoreFlights';

describe('combo bonuses flying to the score', () => {
  it('holds the points back until the bonus lands', () => {
    const flights = new ScoreFlights();
    flights.add(250, 0.5);
    expect(flights.held).toBe(250);
    expect(flights.advance(0.4)).toEqual({ launched: [], landed: [] });
    const { launched, landed } = flights.advance(0.2);
    expect(launched.map((f) => f.points)).toEqual([250]);
    expect(landed).toEqual([]);
    expect(flights.held).toBe(250);
    expect(flights.progress(launched[0])).toBeCloseTo(0.1 / FLIGHT_TIME);
    expect(flights.advance(FLIGHT_TIME).landed.map((f) => f.points)).toEqual([250]);
    expect(flights.held).toBe(0);
  });

  it('stays put while no time passes (a pause)', () => {
    const flights = new ScoreFlights();
    flights.add(250, 0.5);
    for (let i = 0; i < 100; i++) flights.advance(0);
    expect(flights.held).toBe(250);
  });

  it('settles a bonus still being read, but lets one in the air finish', () => {
    const flights = new ScoreFlights();
    flights.add(250, 0.1);
    flights.advance(0.2);
    flights.add(900, 0.8);
    flights.settle();
    expect(flights.held).toBe(250);
    expect(flights.advance(FLIGHT_TIME).landed).toHaveLength(1);
  });

  it('lands as soon as it has been read with reduced motion', () => {
    const flights = new ScoreFlights(0);
    flights.add(250, 0.5);
    expect(flights.advance(0.4).landed).toHaveLength(0);
    expect(flights.advance(0.2).landed).toHaveLength(1);
    expect(flights.held).toBe(0);
  });

  it('flies nothing for a combo that paid nothing', () => {
    const flights = new ScoreFlights();
    flights.add(0, 0.5);
    expect(flights.flights).toHaveLength(0);
  });
});

describe("a bonus's flight path", () => {
  const from = { x: 900, y: 500 };
  const to = { x: 960, y: 40 };

  it('lifts off where the number was read, at its size, and lands on the score at the score size', () => {
    expect(flightPose(0, from, to, 0.5)).toEqual({ x: 900, y: 500, scaleX: 1, scaleY: 1 });
    const end = flightPose(1, from, to, 0.5);
    expect(end.x).toBeCloseTo(960);
    expect(end.y).toBeCloseTo(40);
    expect(end.scaleX).toBeCloseTo(0.5);
    expect(end.scaleY).toBeCloseTo(0.75); // stretched tall as it arrives
  });

  it('dips back a touch before it shoots up', () => {
    const early = flightPose(0.2, from, to, 0.5);
    expect(early.y).toBeGreaterThan(from.y);
    expect(early.x).toBeLessThan(from.x);
  });

  it('trails fainter copies further behind, the number itself first and solid', () => {
    expect(FLIGHT_TRAIL[0]).toEqual({ lag: 0, opacity: 1 });
    for (let i = 1; i < FLIGHT_TRAIL.length; i++) {
      expect(FLIGHT_TRAIL[i].lag).toBeGreaterThan(FLIGHT_TRAIL[i - 1].lag);
      expect(FLIGHT_TRAIL[i].opacity).toBeLessThan(FLIGHT_TRAIL[i - 1].opacity);
    }
  });
});
