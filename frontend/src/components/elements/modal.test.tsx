import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { MMUModal } from './modal';

/** Pretends the window is a phone (below `sm`) or a desktop. */
const stubScreen = (phone: boolean) => {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        // MUI asks `(max-width:599.95px)` for `down('sm')`.
        matches: phone && query.includes('max-width'),
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }) as unknown as MediaQueryList,
  );
};

const renderModal = (fullScreenOnMobile?: boolean) =>
  renderWithProviders(
    <MMUModal
      openModal
      setOpenModal={() => undefined}
      width={1000}
      fullScreenOnMobile={fullScreenOnMobile}
    >
      <p>content</p>
    </MMUModal>,
  );

const paper = () => screen.getByText('content').parentElement!;

describe('MMUModal on small screens', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('fills the screen on a phone when asked to', () => {
    stubScreen(true);
    renderModal(true);
    expect(paper().dataset.fullscreen).toBe('true');
    const style = getComputedStyle(paper());
    expect(style.width).toBe('100%');
    expect(style.top).toBe('0px');
  });

  it('stays a centred box on a desktop', () => {
    stubScreen(false);
    renderModal(true);
    expect(paper().dataset.fullscreen).toBeUndefined();
    expect(getComputedStyle(paper()).width).toBe('1000px');
  });

  it('keeps other modals unchanged on a phone', () => {
    stubScreen(true);
    renderModal();
    expect(paper().dataset.fullscreen).toBeUndefined();
    expect(getComputedStyle(paper()).width).toBe('1000px');
  });
});
