/**
 * Restarts CSS animations without forcing a layout.
 *
 * The usual idiom (remove the class, read `offsetWidth`, add it back) makes the browser lay out the whole page there
 * and then, mid-frame. The HUD did it for every brick's points popup and every rise of the score: up to 150 layouts a
 * second as a combo started (review 005 P3).
 *
 * Instead: an element still animating has its CSS animations rewound and played again; one whose animation has
 * finished (nothing left to rewind) loses its class now and gets it back on the next `flush`, a frame later, which
 * starts the animation afresh. Both `replay` and `flush` belong in the frame loop: the browser has to draw one frame
 * without the class in between, or adding it back restarts nothing.
 */
export class AnimationReplayer {
  private pending: { el: Element; cls: string }[] = [];

  /**
   * Starts `el`'s animation, given by its class `cls`, from the beginning. With `name`, only the CSS animation of that
   * name is rewound, so others running on the element (a slot still filling in) carry on.
   */
  replay(el: Element, cls = 'show', name?: string): void {
    // Already starting afresh next frame: adding the class back now would undo that.
    if (this.pending.some((p) => p.el === el && p.cls === cls)) return;
    if (!el.classList.contains(cls)) {
      el.classList.add(cls);
      return;
    }
    let rewound = false;
    for (const animation of el.getAnimations({ subtree: true })) {
      if (!(animation instanceof CSSAnimation) || (name !== undefined && animation.animationName !== name)) continue;
      animation.cancel();
      animation.play();
      rewound = true;
    }
    if (rewound) return;
    el.classList.remove(cls);
    this.pending.push({ el, cls });
  }

  /** Puts back the classes taken off last frame: call once a frame, before anything replays. */
  flush(): void {
    if (this.pending.length === 0) return;
    for (const { el, cls } of this.pending) el.classList.add(cls);
    this.pending = [];
  }

  /** Forgets pending replays (the HUD is being cleared). */
  clear(): void {
    this.pending = [];
  }
}
