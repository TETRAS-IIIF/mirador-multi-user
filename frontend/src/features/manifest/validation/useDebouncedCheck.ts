import { useEffect, useRef, useState } from 'react';

/** Delay after the last change before asking MMU (ms). */
export const CHECK_DELAY = 600;

export interface DebouncedCheck<R> {
  /** Result for the latest input checked; kept while the next one runs. */
  result: R | null;
  /** A check is waiting or running. */
  checking: boolean;
  /** The latest check failed; its error. */
  error: unknown;
}

/**
 * Runs `run(input)` `delay` ms after `input` last changed (compared by its
 * JSON), cancelling the request of an older input. Nothing runs while
 * `enabled` is false.
 */
export function useDebouncedCheck<I, R>(
  input: I,
  run: (input: I, signal: AbortSignal) => Promise<R>,
  { enabled = true, delay = CHECK_DELAY } = {},
): DebouncedCheck<R> {
  const [state, setState] = useState<DebouncedCheck<R>>({
    result: null,
    checking: false,
    error: null,
  });
  const runRef = useRef(run);
  runRef.current = run;
  const inputRef = useRef(input);
  inputRef.current = input;
  const key = enabled ? JSON.stringify(input) : null;

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    setState((prev) => ({ ...prev, checking: true }));
    const timer = setTimeout(() => {
      runRef
        .current(inputRef.current, controller.signal)
        .then((result) => {
          if (!controller.signal.aborted) {
            setState({ result, checking: false, error: null });
          }
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            setState({ result: null, checking: false, error });
          }
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delay]);

  return state;
}
