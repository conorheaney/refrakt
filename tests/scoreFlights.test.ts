import { describe, expect, it } from 'vitest';
import { FLIGHT_TIME, ScoreFlights } from '../src/app/scoreFlights';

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
