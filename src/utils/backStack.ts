import { useEffect, useRef } from 'react';

interface BackEntry {
  id: number;
  priority: number;
  handler: () => void;
}

let nextId = 1;
const stack: BackEntry[] = [];

export function dispatchBackAction(): boolean {
  if (stack.length === 0) return false;
  // Pick the highest-priority entry; on ties, pick the most recently registered (LIFO)
  let bestIdx = stack.length - 1;
  for (let i = stack.length - 2; i >= 0; i--) {
    if (stack[i].priority > stack[bestIdx].priority) {
      bestIdx = i;
    }
  }
  const entry = stack[bestIdx];
  entry.handler();
  return true;
}

/**
 * Registers a back-button handler while `active` is true.
 * Higher `priority` or later-mounted modals intercept Android back gesture first.
 */
export function useBackHandler(
  active: boolean,
  handler: () => void,
  priority = 0
): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!active) return;
    const id = nextId++;
    const entry: BackEntry = {
      id,
      priority,
      handler: () => handlerRef.current()
    };
    stack.push(entry);
    return () => {
      const idx = stack.findIndex((e) => e.id === id);
      if (idx !== -1) stack.splice(idx, 1);
    };
  }, [active, priority]);
}
