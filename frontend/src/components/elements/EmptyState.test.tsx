import { describe, expect, it, vi } from 'vitest';
import type { ComponentType } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/test-utils';
import { EmptyState } from './EmptyState';
import {
  AnnotationsEmptyState,
  AssistantRunsEmptyState,
  GroupsEmptyState,
  ManifestsEmptyState,
  MediaEmptyState,
  ProjectsEmptyState,
  ReviewEmptyState,
  SearchEmptyState,
} from './ListEmptyStates';

const buttons = () =>
  screen.queryAllByRole('button').map((button) => button.textContent);

describe('EmptyState', () => {
  it('shows the sentence and runs the next steps', () => {
    const first = vi.fn();
    const second = vi.fn();
    renderWithProviders(
      <EmptyState
        text="Nothing here yet."
        actions={[
          { label: 'Do this', onClick: first },
          { label: 'Or that', onClick: second },
        ]}
      />,
    );
    expect(screen.getByText('Nothing here yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Or that' }));
    expect(second).toHaveBeenCalledWith();
    expect(first).not.toHaveBeenCalled();
  });

  it('shows no button without next steps', () => {
    renderWithProviders(<EmptyState text="Nothing here yet." />);
    expect(buttons()).toEqual([]);
  });
});

describe('the empty lists', () => {
  it('projects: what a project is, and create the first one', () => {
    const onCreate = vi.fn();
    renderWithProviders(<ProjectsEmptyState onCreate={onCreate} />);
    expect(screen.getByText(/A project is your workspace/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Create your first project' }),
    );
    expect(onCreate).toHaveBeenCalled();
  });

  it('manifests: create one with the wizard, or add one from its link', () => {
    const onCreate = vi.fn();
    const onLink = vi.fn();
    renderWithProviders(
      <ManifestsEmptyState onCreate={onCreate} onLink={onLink} />,
    );
    expect(screen.getByText(/A manifest lists, in order/)).toBeInTheDocument();
    expect(buttons()).toEqual([
      'Create your first manifest',
      'Add a manifest from its link',
    ]);
    fireEvent.click(
      screen.getByRole('button', { name: 'Create your first manifest' }),
    );
    expect(onCreate).toHaveBeenCalled();
  });

  it('media: upload some', () => {
    const onUpload = vi.fn();
    renderWithProviders(<MediaEmptyState onUpload={onUpload} />);
    expect(screen.getByText(/Media are the images/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Upload media' }));
    expect(onUpload).toHaveBeenCalled();
  });

  it('media: no upload button while one cannot upload', () => {
    renderWithProviders(<MediaEmptyState />);
    expect(buttons()).toEqual([]);
  });

  it('groups: what a group is for, and create one', () => {
    const onCreate = vi.fn();
    renderWithProviders(<GroupsEmptyState onCreate={onCreate} />);
    expect(screen.getByText(/A group lets you share/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Create a group' }));
    expect(onCreate).toHaveBeenCalled();
  });

  it.each([
    ['projects', ProjectsEmptyState, 'No project matches your search.'],
    ['manifests', ManifestsEmptyState, 'No manifest matches your search.'],
    ['media', MediaEmptyState, 'No media matches your search or filters.'],
    ['groups', GroupsEmptyState, 'No group matches your search.'],
  ])(
    '%s hidden by the search: only "Clear filters", no create button',
    (_, List, text) => {
      // Each list takes its own create prop: give them all.
      const Component = List as ComponentType<Record<string, unknown>>;
      const onClear = vi.fn();
      renderWithProviders(
        <Component
          filtered
          onClearFilters={onClear}
          onCreate={vi.fn()}
          onUpload={vi.fn()}
        />,
      );
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(buttons()).toEqual(['Clear filters']);
      fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
      expect(onClear).toHaveBeenCalled();
    },
  );

  it('annotations: a writer is led to the projects', () => {
    renderWithProviders(
      <AnnotationsEmptyState canAnnotate onOpenProjects={vi.fn()} />,
    );
    expect(buttons()).toEqual(['Go to my projects']);
  });

  it('annotations: a reader gets no button', () => {
    renderWithProviders(
      <AnnotationsEmptyState canAnnotate={false} onOpenProjects={vi.fn()} />,
    );
    expect(
      screen.getByText(/projects shared with you are listed here/),
    ).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });

  it('review queue: what waits here, and back to all annotations', () => {
    const onShowAll = vi.fn();
    renderWithProviders(<ReviewEmptyState onShowAll={onShowAll} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'See all annotations' }),
    );
    expect(onShowAll).toHaveBeenCalled();
  });

  it('assistant runs: ask the assistant only when one may', () => {
    const { unmount } = renderWithProviders(
      <AssistantRunsEmptyState onAskAssistant={vi.fn()} />,
    );
    expect(buttons()).toEqual(['Ask the assistant']);
    unmount();
    renderWithProviders(<AssistantRunsEmptyState />);
    expect(
      screen.getByText(/Each time the assistant writes annotations/),
    ).toBeInTheDocument();
    expect(buttons()).toEqual([]);
  });

  it('search with no result: clear the search', () => {
    const onClear = vi.fn();
    renderWithProviders(<SearchEmptyState onClear={onClear} />);
    expect(screen.getByText('Nothing found. Try other words.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }));
    expect(onClear).toHaveBeenCalled();
  });
});
