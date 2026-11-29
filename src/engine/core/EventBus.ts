type Handler<P> = (payload: P) => void;

/**
 * Strongly typed synchronous event bus. A failing listener is isolated so one
 * broken subscriber (e.g. audio) can never take down the simulation; for that
 * reason the simulation calls its own systems directly, not through the bus.
 *
 * Subscribing and unsubscribing replace a type's handler list rather than
 * changing it, so a listener that unsubscribes (itself or another) or
 * subscribes while an event is being dispatched never makes that dispatch skip
 * or repeat a listener: it runs over the list as it was when it began. Emitting
 * allocates nothing.
 */
export class EventBus<E extends object> {
  private readonly handlers = new Map<keyof E, Handler<never>[]>();

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    const list = this.handlers.get(type) ?? [];
    this.handlers.set(type, [...list, handler as Handler<never>]);
    return () => this.off(type, handler);
  }

  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void {
    const list = this.handlers.get(type);
    if (!list) return;
    const i = list.indexOf(handler as Handler<never>);
    if (i >= 0) this.handlers.set(type, [...list.slice(0, i), ...list.slice(i + 1)]);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const list = this.handlers.get(type);
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      try {
        (list[i] as Handler<E[K]>)(payload);
      } catch (err) {
        console.error(`[EventBus] listener for "${String(type)}" failed`, err);
      }
    }
  }
}
