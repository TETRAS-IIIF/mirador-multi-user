import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { renderWithProviders } from '../../test/test-utils';
import { ErrorBoundary } from './ErrorBoundary';

let broken: boolean;
const Page = ({ name }: { name: string }) => {
  if (broken && name === 'projects') {
    throw new Error('no <title> here');
  }
  return <p>page {name}</p>;
};

const App = () => {
  const [page, setPage] = useState('projects');
  return (
    <>
      <button onClick={() => setPage('media')}>menu</button>
      <ErrorBoundary resetKey={page}>
        <Page name={page} />
      </ErrorBoundary>
    </>
  );
};

describe('ErrorBoundary', () => {
  beforeEach(() => {
    broken = true;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the page when nothing crashes', () => {
    broken = false;
    renderWithProviders(<App />);
    expect(screen.getByText('page projects')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the error in place of the page and keeps the rest', () => {
    renderWithProviders(<App />);
    expect(screen.getByRole('alert')).toHaveTextContent('no <title> here');
    expect(screen.getByText('menu')).toBeInTheDocument();
  });

  it('tries again when asked', () => {
    renderWithProviders(<App />);
    broken = false;
    fireEvent.click(
      screen.getByRole('button', { name: /try again|réessayer/i }),
    );
    expect(screen.getByText('page projects')).toBeInTheDocument();
  });

  it('goes away when another page is opened', () => {
    renderWithProviders(<App />);
    fireEvent.click(screen.getByText('menu'));
    expect(screen.getByText('page media')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
