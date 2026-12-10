import { ReactElement } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** The key, with its options, so tests can tell same-key labels apart. */
export const t = ((key: string, options?: Record<string, unknown>) =>
  options && 'index' in options ? `${key}:${options.index}` : key) as never;

/** Images "load" at once with this size (happy-dom loads no image). */
export class FakeImage {
  naturalWidth = 0;
  naturalHeight = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_url: string) {
    setTimeout(() => {
      this.naturalWidth = 4000;
      this.naturalHeight = 3000;
      this.onload?.();
    });
  }
}

const client = new QueryClient();

/** Renders with a query client; `rerender` keeps it. */
export const renderWizard = (ui: ReactElement) => {
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>{node}</QueryClientProvider>
  );
  const result = render(wrap(ui));
  return {
    ...result,
    rerender: (next: ReactElement) => result.rerender(wrap(next)),
  };
};

export const next = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'manifestWizard.next' }));

/** Adds an external media from step 1. */
export const pasteUrl = async (
  user: ReturnType<typeof userEvent.setup>,
  url: string,
) => {
  await user.click(
    screen.getByRole('textbox', { name: 'manifestWizard.urlLabel' }),
  );
  await user.paste(url);
  await user.click(
    screen.getByRole('button', { name: 'manifestWizard.addUrl' }),
  );
};
