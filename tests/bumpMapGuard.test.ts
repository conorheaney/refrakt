import * as THREE from 'three';
import { expect, it } from 'vitest';
import { guardBumpMap } from '../src/engine/render/bumpMapGuard';

it('fits the bump mapping code of the three.js in use, and says so if that code changes', () => {
  const code = guardBumpMap(THREE.ShaderChunk.bumpmap_pars_fragment);
  expect(code).not.toMatch(/normalize\( dFd[xy]/);
  expect(code).toContain('return surf_norm;');
  expect(() => guardBumpMap('something else')).toThrow('has changed');
});
