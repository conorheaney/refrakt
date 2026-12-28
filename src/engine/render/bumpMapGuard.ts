import * as THREE from 'three';

/**
 * three's bump mapping (r0.187) divides by zero where a surface does not change between neighbouring pixels or is seen
 * exactly edge-on, which happens now and then at the screen's edges. The pixel comes out about as bright as the frame
 * can hold, and the bloom spreads it into a white flash over a third of the screen. There, keep the smooth normal.
 */
const GUARDS: readonly (readonly [string, string])[] = [
  [
    'vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );',
    `vec3 alongX = dFdx( surf_pos.xyz );
		vec3 alongY = dFdy( surf_pos.xyz );
		if ( dot( alongX, alongX ) < 1e-16 || dot( alongY, alongY ) < 1e-16 ) return surf_norm;
		vec3 vSigmaX = normalize( alongX );`,
  ],
  ['vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );', 'vec3 vSigmaY = normalize( alongY );'],
  [
    'return normalize( abs( fDet ) * surf_norm - vGrad );',
    `vec3 bumped = abs( fDet ) * surf_norm - vGrad;
		return dot( bumped, bumped ) < 1e-12 ? surf_norm : normalize( bumped );`,
  ],
];

/** three's bump mapping shader code with the guards in. Throws if three's code has changed and they no longer fit. */
export function guardBumpMap(chunk: string): string {
  for (const [from, to] of GUARDS) {
    if (!chunk.includes(from)) throw new Error(`three's bump mapping has changed: no "${from}"`);
    chunk = chunk.replace(from, to);
  }
  return chunk;
}

let guarded = false;

/** Puts the guards into every bump-mapped material. Call before any shader is built. */
export function installBumpMapGuard(): void {
  if (guarded) return;
  THREE.ShaderChunk.bumpmap_pars_fragment = guardBumpMap(THREE.ShaderChunk.bumpmap_pars_fragment);
  guarded = true;
}
