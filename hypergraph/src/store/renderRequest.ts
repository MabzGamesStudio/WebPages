/**
 * "Something changed that is not in a store: draw again." Called when a picture finishes loading
 * and after a script started an animation or set a value (the animation engine is not a store);
 * the canvas render loop subscribes and schedules one frame. A module of its own so both the
 * renderer and the engines can use it without knowing about React.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function requestRender(): void {
  for (const listener of listeners) listener();
}

/** Returns the function that unsubscribes. */
export function subscribeRenderRequests(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
