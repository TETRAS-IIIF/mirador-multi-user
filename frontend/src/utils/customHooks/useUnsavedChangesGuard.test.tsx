import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, renderHook, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { MMUModal } from '../../components/elements/modal';
import { useUnsavedChangesGuard } from './useUnsavedChangesGuard';

const leavePage = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe('useUnsavedChangesGuard', () => {
  it('asks before leaving the page only while there are unsaved changes', () => {
    const { rerender, unmount } = renderHook(
      ({ dirty }) => useUnsavedChangesGuard(dirty),
      { initialProps: { dirty: false } },
    );
    expect(leavePage()).toBe(false);

    rerender({ dirty: true });
    expect(leavePage()).toBe(true);

    rerender({ dirty: false });
    expect(leavePage()).toBe(false);

    rerender({ dirty: true });
    unmount();
    expect(leavePage()).toBe(false);
  });
});

/** A form inside the modal that reports its own unsaved changes. */
const Form = () => {
  const [text, setText] = useState('');
  useUnsavedChangesGuard(text !== '');
  return (
    <input
      aria-label="note"
      value={text}
      onChange={(e) => setText(e.target.value)}
    />
  );
};

const renderModal = () => {
  const setOpenModal = vi.fn();
  renderWithProviders(
    <MMUModal openModal={true} setOpenModal={setOpenModal} width={400}>
      <Form />
    </MMUModal>,
  );
  return setOpenModal;
};

const pressEscape = () =>
  fireEvent.keyDown(screen.getByLabelText('note'), { key: 'Escape' });

describe('MMUModal with unsaved changes', () => {
  it('closes at once when nothing was changed', () => {
    const setOpenModal = renderModal();
    pressEscape();
    expect(setOpenModal).toHaveBeenCalledWith(false);
    expect(screen.queryByText('Discard unsaved changes?')).toBeNull();
  });

  it('asks before closing on Escape and keeps the content', () => {
    const setOpenModal = renderModal();
    fireEvent.change(screen.getByLabelText('note'), {
      target: { value: 'draft' },
    });
    pressEscape();

    expect(screen.getByText('Discard unsaved changes?')).toBeTruthy();
    expect(setOpenModal).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(setOpenModal).not.toHaveBeenCalled();
    expect((screen.getByLabelText('note') as HTMLInputElement).value).toBe(
      'draft',
    );
  });

  it('closes once the user discards the changes', () => {
    const setOpenModal = renderModal();
    fireEvent.change(screen.getByLabelText('note'), {
      target: { value: 'draft' },
    });
    pressEscape();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(setOpenModal).toHaveBeenCalledWith(false);
  });

  it('asks before closing when the parent says it is dirty', () => {
    const setOpenModal = vi.fn();
    renderWithProviders(
      <MMUModal
        openModal={true}
        setOpenModal={setOpenModal}
        width={400}
        isDirty
      >
        <input aria-label="note" />
      </MMUModal>,
    );
    pressEscape();
    expect(screen.getByText('Discard unsaved changes?')).toBeTruthy();
    expect(setOpenModal).not.toHaveBeenCalled();
  });
});
