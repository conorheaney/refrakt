import { expect, it } from 'vitest';
import { parseLaunchOptions } from '../src/app/launchOptions';

it('reads no flags as the defaults', () => {
  expect(parseLaunchOptions('')).toEqual({
    level: null,
    autopilot: false,
    editorPreview: null,
    debug: false,
    debugArena: false,
    debugWisps: false,
    debugLights: false,
    debugPower: null,
  });
});

it('reads each flag', () => {
  expect(parseLaunchOptions('?level=12&autopilot&debug&debugArena&debugWisps&debugLights&debugPower=magnet')).toEqual({
    level: 12,
    autopilot: true,
    editorPreview: null,
    debug: true,
    debugArena: true,
    debugWisps: true,
    debugLights: true,
    debugPower: 'MAGNET',
  });
  expect(parseLaunchOptions('?editorPreview=1&stage=3').editorPreview).toEqual({ stage: 3 });
});

it('treats malformed numbers as absent', () => {
  for (const level of ['abc', '', '2.5', ' ']) expect(parseLaunchOptions(`?level=${level}`).level).toBeNull();
  // The editor's test play always has a stage: level 1 when the given one is missing or invalid.
  for (const stage of ['', 'x', '-1', '1.5']) {
    expect(parseLaunchOptions(`?editorPreview&stage=${stage}`).editorPreview).toEqual({ stage: 0 });
  }
  expect(parseLaunchOptions('?editorPreview').editorPreview).toEqual({ stage: 0 });
});

it('starts in debug mode under the dev server unless ?debug=0; production builds need ?debug', () => {
  expect(parseLaunchOptions('', true).debug).toBe(true);
  expect(parseLaunchOptions('?debug=0', true).debug).toBe(false);
  expect(parseLaunchOptions('').debug).toBe(false);
  expect(parseLaunchOptions('?debug').debug).toBe(true);
  expect(parseLaunchOptions('?debug=0').debug).toBe(false);
  // Nothing else changes with the dev server.
  expect({ ...parseLaunchOptions('', true), debug: false }).toEqual(parseLaunchOptions(''));
});
