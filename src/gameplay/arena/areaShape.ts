import * as THREE from 'three';
import { CAMERA_HOME } from '../CameraRig';
import type { PolygonBoundary } from './boundary';

/**
 * A flat mesh shape filling the ball area as it is seen at depth `z`: for things drawn behind (or in front of) the
 * play that must stay inside the painted frame, whatever its shape. Its vertices lie in the plane z = 0, so the mesh
 * goes at `z`.
 */
export function areaGeometry(boundary: PolygonBoundary, z: number): THREE.ShapeGeometry {
  const k = (CAMERA_HOME.z - z) / CAMERA_HOME.z;
  const at = ({ x, y }: { x: number; y: number }) => new THREE.Vector2(x * k, CAMERA_HOME.y + (y - CAMERA_HOME.y) * k);
  return new THREE.ShapeGeometry(new THREE.Shape(boundary.contour().map(at)));
}
