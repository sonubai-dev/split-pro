import { useState, useCallback, useRef } from 'react';

export interface HistoryStack<T> {
  past: T[];
  present: T;
  future: T[];
}

const MAX_HISTORY_ENTRIES = 30;

export function createHistoryStack<T>(initialPresent: T): HistoryStack<T> {
  return {
    past: [],
    present: initialPresent,
    future: [],
  };
}

export function pushHistorySnapshot<T>(stack: HistoryStack<T>, nextPresent: T): HistoryStack<T> {
  return {
    past: [...stack.past.slice(-(MAX_HISTORY_ENTRIES - 1)), stack.present],
    present: nextPresent,
    future: [],
  };
}

export function undoHistorySnapshot<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.past.length === 0) return stack;
  const previous = stack.past[stack.past.length - 1];
  return {
    past: stack.past.slice(0, -1),
    present: previous,
    future: [stack.present, ...stack.future],
  };
}

export function redoHistorySnapshot<T>(stack: HistoryStack<T>): HistoryStack<T> {
  if (stack.future.length === 0) return stack;
  const next = stack.future[0];
  return {
    past: [...stack.past.slice(-(MAX_HISTORY_ENTRIES - 1)), stack.present],
    present: next,
    future: stack.future.slice(1),
  };
}

export function useMotionHistory<T>(initialValue: T) {
  const [stack, setStack] = useState<HistoryStack<T>>(() => createHistoryStack<T>(initialValue));
  const stackRef = useRef<HistoryStack<T>>(stack);
  stackRef.current = stack;

  const record = useCallback((nextPresent: T) => {
    const nextStack: HistoryStack<T> = pushHistorySnapshot<T>(stackRef.current, nextPresent);
    stackRef.current = nextStack;
    setStack(nextStack);
  }, []);

  const undo = useCallback((): T | null => {
    const current: HistoryStack<T> = stackRef.current;
    if (current.past.length === 0) return null;
    const nextStack: HistoryStack<T> = undoHistorySnapshot<T>(current);
    stackRef.current = nextStack;
    setStack(nextStack);
    return nextStack.present;
  }, []);

  const redo = useCallback((): T | null => {
    const current: HistoryStack<T> = stackRef.current;
    if (current.future.length === 0) return null;
    const nextStack: HistoryStack<T> = redoHistorySnapshot<T>(current);
    stackRef.current = nextStack;
    setStack(nextStack);
    return nextStack.present;
  }, []);

  const resetHistory = useCallback((freshPresent: T) => {
    const fresh: HistoryStack<T> = createHistoryStack<T>(freshPresent);
    stackRef.current = fresh;
    setStack(fresh);
  }, []);

  return {
    present: stack.present,
    canUndo: stack.past.length > 0,
    canRedo: stack.future.length > 0,
    record,
    undo,
    redo,
    resetHistory,
  };
}
