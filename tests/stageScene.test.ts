import * as THREE from 'three';
import { expect, it } from 'vitest';
import { StageScene } from '../src/engine/render/StageScene';

/** Where `o` is in the world, as the renderer would find it. */
const placeOf = (o: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(o.matrixWorld).toArray();

function stage() {
  const scene = new StageScene();
  const group = new THREE.Group();
  const part = new THREE.Object3D();
  part.position.set(0, 2, 0);
  group.add(part);
  scene.add(group);
  return { scene, group, part };
}

it('places what is visible, parts and all, just as a plain scene does', () => {
  const { scene, group, part } = stage();
  group.position.set(3, 0, 0);
  part.visible = false;
  scene.updateMatrixWorld();
  expect(placeOf(group)).toEqual([3, 0, 0]);
  expect(placeOf(part)).toEqual([3, 2, 0]);
});

it('leaves a hidden object alone, and has it in place in the first frame it is shown', () => {
  const { scene, group, part } = stage();
  scene.updateMatrixWorld();
  group.visible = false;
  group.position.set(5, 1, 0);
  part.position.set(0, 4, 0);
  scene.updateMatrixWorld();
  expect(placeOf(part)).toEqual([0, 2, 0]);
  group.visible = true;
  scene.updateMatrixWorld();
  expect(placeOf(group)).toEqual([5, 1, 0]);
  expect(placeOf(part)).toEqual([5, 5, 0]);
});
