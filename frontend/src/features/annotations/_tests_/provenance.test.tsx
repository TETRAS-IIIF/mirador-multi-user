import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import i18n from '../../translation/i18n';
import fr from '../../translation/fr/translation.json';
import { creatorName, provenanceLabel } from '../provenance';
import { AnnotationDetailPanel } from '../components/AnnotationDetailPanel';
import { Annotation, AnnotationMeta } from '../types';

describe('creatorName', () => {
  it('reads a string, an agent, a list, and ignores anything else', () => {
    expect(creatorName('Ada')).toBe('Ada');
    expect(creatorName({ type: 'Person', name: 'Ada' })).toBe('Ada');
    expect(creatorName({ type: 'Person', nickname: 'ada' })).toBe('ada');
    expect(creatorName(['Ada', { type: 'Person', name: 'Bob' }, 3])).toBe(
      'Ada, Bob',
    );
    expect(creatorName({ type: 'Person' })).toBe('');
    expect(creatorName(undefined)).toBe('');
    expect(creatorName(42)).toBe('');
  });
});

describe('provenanceLabel', () => {
  const t = i18n.getFixedT('en');
  const ai = { origin: 'ai' as const, model: 'claude-opus-5-5' };

  it('says a draft is not yet checked', () => {
    expect(provenanceLabel({ ...ai, status: 'draft' }, {}, t)).toBe(
      'Suggested by AI (claude-opus-5-5) · not yet checked',
    );
  });

  it('names the reviewer and the day', () => {
    expect(
      provenanceLabel(
        {
          ...ai,
          status: 'published',
          acceptedBy: 'Bob',
          acceptedAt: '2026-12-07T10:00:00.000Z',
        },
        {},
        t,
        'en-GB',
      ),
    ).toBe('Suggested by AI (claude-opus-5-5) · checked by Bob on 7 Dec 2026');
  });

  it("falls back on the annotation's reviewedBy, then on a plain 'checked'", () => {
    expect(
      provenanceLabel(
        { origin: 'ai', status: 'published', model: null },
        {
          generator: { type: 'Software', model: 'm1' },
          reviewedBy: { type: 'Person', name: 'Carol' },
        },
        t,
      ),
    ).toBe('Suggested by AI (m1) · checked by Carol');
    expect(provenanceLabel({ ...ai, status: 'published' }, {}, t)).toBe(
      'Suggested by AI (claude-opus-5-5) · checked by a person',
    );
  });

  it('says nothing for an annotation written by a person', () => {
    expect(
      provenanceLabel({ origin: 'human', status: 'published' }, {}, t),
    ).toBeNull();
    expect(provenanceLabel(undefined, {}, t)).toBeNull();
  });

  it('is translated', () => {
    i18n.addResourceBundle('fr', 'translation', fr, true, false);
    expect(
      provenanceLabel({ ...ai, status: 'draft' }, {}, i18n.getFixedT('fr')),
    ).toBe("Suggestion de l'IA (claude-opus-5-5) · pas encore vérifiée");
  });
});

describe('annotation detail panel', () => {
  it('shows an agent creator by name and who checked the suggestion', async () => {
    await i18n.changeLanguage('en');
    const meta: AnnotationMeta = {
      rowId: 1,
      annotationPageId: 'c1/annotationPage',
      status: 'published',
      origin: 'ai',
      batchId: null,
      model: 'claude-opus-5-5',
      editedByHuman: false,
      hasOriginal: false,
      uncertain: false,
      createdById: 1,
      acceptedById: 2,
      acceptedBy: 'Bob',
      acceptedAt: null,
    };
    const anno: Annotation = {
      id: 'a1',
      projectId: 1,
      creator: { type: 'Person', name: 'Ada' },
      body: [{ type: 'TextualBody', purpose: 'describing', value: 'A dog' }],
      mmu: meta,
    };
    renderWithProviders(
      <AnnotationDetailPanel
        anno={anno}
        canEdit={false}
        position={{ index: 0, total: 1 }}
        searchQuery=""
        onClose={vi.fn()}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
        onAccept={vi.fn()}
        onReject={vi.fn()}
        onEdit={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    expect(screen.getByText(/^Ada/)).toBeTruthy();
    expect(screen.queryByText(/object Object/)).toBeNull();
    expect(screen.getByTestId('panel-provenance').textContent).toBe(
      'Suggested by AI (claude-opus-5-5) · checked by Bob',
    );
  });
});
