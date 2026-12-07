import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import { AnnotationEditModal } from '../components/AnnotationEditModal';

// The JSON editor, as a plain text area.
vi.mock('@monaco-editor/react', () => ({
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <textarea
      aria-label="json"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const renderModal = () => {
  const onClose = vi.fn();
  renderWithProviders(
    <AnnotationEditModal
      open
      annotation={{ id: 'a1', type: 'Annotation' }}
      annotationId="a1"
      onClose={onClose}
      onSave={vi.fn().mockResolvedValue(undefined)}
    />,
  );
  return onClose;
};

const editor = () => screen.getByLabelText('json') as HTMLTextAreaElement;

describe('closing the annotation edit dialog', () => {
  it('closes at once on Escape when the JSON was not edited', () => {
    const onClose = renderModal();
    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('asks before discarding edits on Escape or Cancel, and keeps them', () => {
    const onClose = renderModal();
    fireEvent.change(editor(), { target: { value: '{"id":"a1"}' } });

    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(screen.getByText('Discard unsaved changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(editor().value).toBe('{"id":"a1"}');

    fireEvent.click(screen.getByText('Cancel'));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
