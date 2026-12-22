import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { UsageLine } from './components/UsageLine';

const show = (leftUsd: number) =>
  renderWithProviders(
    <UsageLine
      usage={{
        tokensThisMonth: 1000,
        requestsToday: 1,
        costThisMonthUsd: 5 - leftUsd,
        limits: { tokensPerMonth: 0, requestsPerDay: 0 },
        blockedReason: null,
        credit: {
          monthUsd: 5,
          usedUsd: 5 - leftUsd,
          leftUsd,
          renewsAt: '2027-01-01T00:00:00.000Z',
        },
      }}
    />,
  );

describe('AI credit line', () => {
  it('says what is left', () => {
    show(3);
    const line = screen.getByTestId('assistant-usage');
    expect(line).toHaveTextContent('AI credit: $3.00 left of $5.00');
    expect(line).toHaveTextContent('1/1/2027');
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('warns from 80% used, with a link to the plan', () => {
    show(1);
    expect(screen.getByTestId('assistant-usage')).toHaveTextContent(
      'almost used up: $1.00',
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/app/settings/plan',
    );
  });

  it('says when it is used up, and until when', () => {
    show(0);
    expect(screen.getByTestId('assistant-usage')).toHaveTextContent(
      /is used up. The assistant is back on 1\/1\/2027/,
    );
  });
});
