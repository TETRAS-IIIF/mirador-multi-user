import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

vi.mock('./components/BatchOutcome.tsx', () => ({ BatchOutcome: () => null }));

import { renderWithProviders } from '../../test/test-utils.tsx';
import { newJob } from './jobs.ts';
import { JobStatusCard, JobStatusIcon } from './components/JobStatus.tsx';

describe('job status outside the project', () => {
  const job = { ...newJob('r1', 'Codex'), costUsd: 0.3071, total: 3, done: 1 };

  it('the status card shows the cost', () => {
    renderWithProviders(
      <JobStatusCard job={job} onOpenProject={vi.fn()} onDismiss={vi.fn()} />,
    );
    expect(screen.getByTestId('assistant-job-card-cost').textContent).toBe(
      'Cost: $0.31',
    );
  });

  it('the card shows the estimate too, and no cost line before any', () => {
    const { rerender } = renderWithProviders(
      <JobStatusCard
        job={{ ...job, estimateUsd: 1.5 }}
        onOpenProject={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByTestId('assistant-job-card-cost').textContent).toBe(
      'Cost: $0.31 (estimate $1.50)',
    );
    rerender(
      <JobStatusCard
        job={newJob('r2', 'Codex')}
        onOpenProject={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('assistant-job-card-cost')).toBeNull();
  });

  it("the assistant icon's tooltip shows the cost", () => {
    renderWithProviders(<JobStatusIcon job={job} onOpen={vi.fn()} />);
    expect(
      screen.getByTestId('assistant-strip-job').getAttribute('aria-label'),
    ).toMatch(/ · Cost: \$0\.31$/);
  });
});
