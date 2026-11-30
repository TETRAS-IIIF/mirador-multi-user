import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { useFitToWindow } from './useFitToWindow.ts';

let top = 50;

function Panel({ enabled = true }: { enabled?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const height = useFitToWindow(ref, enabled);
  return (
    <div ref={ref} data-testid="panel">
      {String(height)}
    </div>
  );
}

describe('useFitToWindow', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    top = 50;
  });

  const setUp = () => {
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(900);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      () => ({ top }) as DOMRect,
    );
  };

  it('ends the panel at the bottom of the window', () => {
    setUp();
    render(<Panel />);
    expect(screen.getByTestId('panel').textContent).toBe('850');
  });

  it('follows the page scroll (sticky panel reaching the top)', () => {
    setUp();
    render(<Panel />);
    top = -30;
    act(() => {
      document.body.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByTestId('panel').textContent).toBe('900');
  });

  it('keeps a minimum height on very small windows', () => {
    setUp();
    top = 700;
    render(<Panel />);
    expect(screen.getByTestId('panel').textContent).toBe('320');
  });

  it('does nothing when off (panel inside a modal)', () => {
    setUp();
    render(<Panel enabled={false} />);
    expect(screen.getByTestId('panel').textContent).toBe('null');
  });
});
