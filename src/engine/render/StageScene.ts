import * as THREE from 'three';

/**
 * A scene that leaves its hidden objects where they were until they are shown. three.js works out every object's place
 * in the world each frame, hidden or not, and most of what the game keeps ready is hidden: other worlds' hazards,
 * spare balls, drops and effects, some 400 of 460 objects (review 007 P8).
 *
 * Only what is put straight into the scene is looked at; a hidden part of a visible object is still kept up. An object
 * shown again is in its place in the same frame, as places are worked out when the frame is drawn. The scene itself
 * stays at the origin. Overrides Object3D.updateMatrixWorld (three r0.187): check it when three changes.
 */
export class StageScene extends THREE.Scene {
  override updateMatrixWorld(force?: boolean): void {
    for (const child of this.children) if (child.visible) child.updateMatrixWorld(force);
  }
}
