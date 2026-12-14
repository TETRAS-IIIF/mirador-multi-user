import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Drawer } from '@mui/material';
import { sideBarInset, useSideBarDrawerProps } from './useSideBarInset.ts';
import { getSideBarLayout, initSideBar, resetSideBar, showSidePanel } from './sideBarStore.ts';
import { DEFAULT_WIDTH } from './sideBarLayout.ts';

function Form() {
  const props = useSideBarDrawerProps();
  return (
    <Drawer anchor="bottom" open {...props}>
      <div data-testid="form" />
    </Drawer>
  );
}

const paper = () =>
  screen.getByTestId('form').closest('.MuiDrawer-paper') as HTMLElement;

describe('useSideBarDrawerProps', () => {
  afterEach(() => resetSideBar());

  it('keeps the full width while the bar is closed, then follows it', () => {
    initSideBar(['assistant']);
    render(<Form />);
    expect(paper()).toHaveStyle({ right: '0px' });
    act(() => showSidePanel('assistant'));
    expect(sideBarInset(getSideBarLayout())).toContain(`${DEFAULT_WIDTH + 6}px`);
    act(() => resetSideBar());
    expect(paper()).toHaveStyle({ right: '0px' });
  });
});
