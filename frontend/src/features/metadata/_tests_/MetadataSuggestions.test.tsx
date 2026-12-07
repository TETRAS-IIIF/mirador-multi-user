import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '../../../test/test-utils';
import i18n from '../../translation/i18n';
import fr from '../../translation/fr/translation.json';
import { MetadataSuggestions } from '../components/MetadataSuggestions';
import { MetadataForm } from '../components/metadataForm';
import { MetadataValues } from '../metadataValues';

const fields = [
  { term: 'subject', label: 'Subject' },
  { term: 'language', label: 'Language' },
  { term: 'coverage', label: 'Coverage' },
];
const suggestions = [
  { label: 'Subject', value: 'Maps' },
  { label: 'language', value: 'nah' },
  { label: 'Provenance', value: 'Texcoco' },
];

/** The suggestions over a form state, shown as JSON. */
const Harness = ({ onIgnore = vi.fn() }: { onIgnore?: () => void }) => {
  const [values, setValues] = useState<MetadataValues>({
    subject: 'Old maps',
    coverage: 'Texcoco',
  });
  return (
    <>
      <MetadataSuggestions
        suggestions={suggestions}
        fields={fields}
        values={values}
        onChange={setValues}
        onIgnore={onIgnore}
      />
      <output data-testid="values">{JSON.stringify(values)}</output>
    </>
  );
};
const values = () => JSON.parse(screen.getByTestId('values').textContent!);

describe('MetadataSuggestions', () => {
  it('applies one suggestion, then undoes it, without saving', () => {
    renderWithProviders(<Harness />);
    expect(values()).toEqual({ subject: 'Old maps', coverage: 'Texcoco' });

    fireEvent.click(screen.getAllByRole('button', { name: 'Apply' })[0]);
    expect(values()).toEqual({ subject: 'Maps', coverage: 'Texcoco' });
    expect(
      screen.getByText('Subject: suggestion applied, not saved yet'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(values()).toEqual({ subject: 'Old maps', coverage: 'Texcoco' });
  });

  it('applies all matching suggestions in one click, each undoable', () => {
    renderWithProviders(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Apply all (2)' }));
    expect(values()).toEqual({
      subject: 'Maps',
      language: 'nah',
      coverage: 'Texcoco',
    });
    expect(screen.queryByRole('button', { name: /apply all/i })).toBeNull();

    const undo = screen.getAllByRole('button', { name: 'Undo' });
    expect(undo).toHaveLength(2);
    // Undo "language" only: it had no value before.
    fireEvent.click(undo[1]);
    expect(values()).toEqual({
      subject: 'Maps',
      language: '',
      coverage: 'Texcoco',
    });
  });

  it('leaves a suggestion without matching field to copy, and ignores on request', () => {
    const onIgnore = vi.fn();
    renderWithProviders(<Harness onIgnore={onIgnore} />);
    expect(
      screen.getByText(/No field of the selected format matches “Provenance”/),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Ignore' })[0]);
    expect(onIgnore).toHaveBeenCalledWith('Subject');
  });
});

describe('MetadataForm labels', () => {
  it('are translated', async () => {
    const renderForm = () =>
      renderWithProviders(
        <MetadataForm
          handleSetMetadataFormData={vi.fn()}
          item={{ id: 1 }}
          metadataFormats={[]}
          loading={false}
          selectedMetadataFormat={undefined}
          setSelectedMetadataFormat={vi.fn()}
          selectedMetadataData={undefined}
          handleFileChange={vi.fn()}
        />,
      );
    i18n.addResourceBundle('fr', 'translation', fr, true, false);
    await act(() => i18n.changeLanguage('fr'));
    try {
      const { unmount } = renderForm();
      fireEvent.mouseDown(screen.getByRole('combobox'));
      expect(
        await screen.findByText('… Importer un nouveau modèle de métadonnées'),
      ).toBeTruthy();
      expect(
        screen.getByText('… Télécharger un exemple de modèles de métadonnées'),
      ).toBeTruthy();
      unmount();
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
    renderForm();
    fireEvent.mouseDown(screen.getByRole('combobox'));
    expect(
      await screen.findByText('… Upload a new metadata template'),
    ).toBeTruthy();
  });
});
