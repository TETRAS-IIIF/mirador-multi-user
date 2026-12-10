import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18next from 'i18next';
import en from '../../translation/en/translation.json';
import fr from '../../translation/fr/translation.json';
import type { CanvasListT } from '../component/CanvasListEditor.tsx';
import { ManifestIssueList } from '../validation/ManifestIssueList.tsx';
import { ManifestJsonChecks } from '../validation/ManifestJsonChecks.tsx';
import { issueLocation } from '../validation/issueText.ts';
import {
  ManifestSaveError,
  type ManifestIssue,
  type ManifestValidation,
} from '../validation/manifestValidation.ts';
import { updateManifestJson } from '../api/updateManifestJson.ts';
import { uploadManifest } from '../api/uploadManifest.ts';
import { toastManifestSaveError } from '../validation/toastManifestSaveError.tsx';
import { OBJECT_ORIGIN } from '../../../utils/mmu_types.ts';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('react-hot-toast', () => ({ default: { error: toastError } }));

let tEn: CanvasListT;
let tFr: CanvasListT;
beforeAll(async () => {
  const make = async (lng: string, translation: object) => {
    const instance = i18next.createInstance();
    await instance.init({
      lng,
      resources: { [lng]: { translation } },
      interpolation: { escapeValue: false },
    });
    return instance.t.bind(instance) as unknown as CanvasListT;
  };
  tEn = await make('en', en);
  tFr = await make('fr', fr);
});

const issues: ManifestIssue[] = [
  {
    severity: 'warning',
    code: 'id-not-http',
    path: '/items/2/id',
    message: 'The "id" of canvas 3 should be an http(s) URI.',
    params: { field: 'id' },
  },
  {
    severity: 'error',
    code: 'wrong-type',
    path: '/items/0/items/0/items/1/type',
    message: 'English text',
    params: { field: 'type', expected: 'Annotation' },
  },
  {
    severity: 'warning',
    code: 'duplicate-id',
    path: '/items/1/id',
    message: 'Same id',
    params: { other: '/items/0' },
  },
  {
    severity: 'error',
    code: 'some-new-code',
    path: '',
    message: 'A problem this version does not know.',
  },
];

const response = (status: number, body: unknown) =>
  ({
    ok: status < 400,
    status,
    json: async () => body,
  }) as Response;

describe('manifest issues', () => {
  it('says where an issue is, in plain words', () => {
    expect(issueLocation(tEn, '')).toBe('Manifest');
    expect(issueLocation(tEn, '/label')).toBe('Manifest › label');
    expect(issueLocation(tEn, '/items/2')).toBe('Canvas 3');
    expect(issueLocation(tEn, '/items/0/items/0/items/1/target')).toBe(
      'Canvas 1 › Annotation page 1 › Annotation 2 › target',
    );
    expect(issueLocation(tEn, '/sequences/0/canvases/4/width')).toBe(
      'Canvas 5 › width',
    );
    expect(issueLocation(tFr, '/items/2/label')).toBe('Canevas 3 › label');
  });

  it('lists issues by severity, translated by code with their values', async () => {
    const onSelectPath = vi.fn();
    render(
      <ManifestIssueList issues={issues} t={tEn} onSelectPath={onSelectPath} />,
    );
    const errors = screen.getByTestId('manifest-issues-error');
    expect(within(errors).getByText('2 errors')).toBeTruthy();
    expect(
      within(errors).getByText('"type" should be "Annotation".'),
    ).toBeTruthy();
    // An unknown code shows the server's English text.
    expect(
      within(errors).getByText('A problem this version does not know.'),
    ).toBeTruthy();
    const warnings = screen.getByTestId('manifest-issues-warning');
    expect(within(warnings).getByText('2 warnings')).toBeTruthy();
    expect(
      within(warnings).getByText(
        'Same id as Canvas 1: the viewer cannot tell them apart.',
      ),
    ).toBeTruthy();
    // Errors come first; each with its place and JSON path.
    const all = screen.getAllByRole('button');
    expect(all[0].textContent).toContain(
      'Canvas 1 › Annotation page 1 › Annotation 2 › type',
    );
    expect(all[0].textContent).toContain('/items/0/items/0/items/1/type');
    await userEvent.click(
      within(warnings).getByText(
        '"id" should be a web address (http or https).',
      ),
    );
    expect(onSelectPath).toHaveBeenCalledWith('/items/2/id');
  });

  it('is translated in French', () => {
    render(<ManifestIssueList issues={issues.slice(0, 2)} t={tFr} />);
    expect(
      screen.getByText('« type » devrait valoir « Annotation ».'),
    ).toBeTruthy();
    expect(screen.getByText('1 avertissement')).toBeTruthy();
  });
});

describe('live check of the JSON editor', () => {
  afterEach(() => vi.useRealTimers());

  it('asks MMU once the edits stop, for the latest JSON only', async () => {
    vi.useFakeTimers();
    const validation: ManifestValidation = {
      valid: false,
      version: 3,
      issues: [issues[1]],
    };
    const check = vi.fn<
      (json: unknown, signal: AbortSignal) => Promise<ManifestValidation>
    >(async () => validation);
    const { rerender } = render(
      <ManifestJsonChecks json={{ a: 1 }} t={tEn} check={check} />,
    );
    await act(async () => vi.advanceTimersByTime(300));
    rerender(<ManifestJsonChecks json={{ a: 2 }} t={tEn} check={check} />);
    await act(async () => vi.advanceTimersByTime(300));
    rerender(<ManifestJsonChecks json={{ a: 3 }} t={tEn} check={check} />);
    expect(check).not.toHaveBeenCalled();
    expect(screen.getByText('Checking the manifest…')).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(600));
    expect(check).toHaveBeenCalledTimes(1);
    expect(check.mock.calls[0][0]).toEqual({ a: 3 });
    expect(
      screen.getByText(
        'This is not a valid IIIF Presentation 3 manifest: some viewers may not show it.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('"type" should be "Annotation".')).toBeTruthy();
    // The same JSON again: no new request.
    rerender(<ManifestJsonChecks json={{ a: 3 }} t={tEn} check={check} />);
    await act(async () => vi.advanceTimersByTime(1000));
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('says when the check itself failed, without blocking anything', async () => {
    vi.useFakeTimers();
    const check = vi.fn(async () => {
      throw new Error('offline');
    });
    render(<ManifestJsonChecks json={{}} t={tEn} check={check} />);
    await act(async () => vi.advanceTimersByTime(700));
    expect(
      screen.getByText(
        'The manifest could not be checked right now. You can still save it.',
      ),
    ).toBeTruthy();
  });
});

describe('saves refused by MMU', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    toastError.mockReset();
  });

  const refused = {
    statusCode: 400,
    message: 'The manifest is not valid IIIF: The manifest has no "label".',
    validation: {
      valid: false,
      version: 3,
      issues: [
        {
          severity: 'error',
          code: 'missing-label',
          path: '/label',
          message: 'The manifest has no "label".',
        },
        {
          severity: 'warning',
          code: 'invalid-label',
          path: '/items/0/label',
          message: 'x',
        },
      ],
    },
  };

  it('a JSON edit refused in reject mode shows its errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(400, refused)),
    );
    const error = await updateManifestJson({
      manifestId: 5,
      json: {},
      origin: OBJECT_ORIGIN.UPLOAD,
      path: 'm.json',
      hash: 'h',
    }).catch((e) => e);
    expect(error).toBeInstanceOf(ManifestSaveError);
    expect(error.status).toBe(400);
    expect(error.validation.issues).toHaveLength(2);

    toastManifestSaveError(error, tEn, 'Generic failure');
    expect(toastError).toHaveBeenCalledTimes(1);
    render(toastError.mock.calls[0][0]);
    expect(
      screen.getByText('The manifest was not saved: it is not valid IIIF.'),
    ).toBeTruthy();
    expect(screen.getByText('There is no title ("label").')).toBeTruthy();
    // Only the errors: warnings did not stop the save.
    expect(screen.queryByTestId('manifest-issues-warning')).toBeNull();
    expect(screen.queryByText('Generic failure')).toBeNull();
  });

  it('an upload refused shows the server message, not a wrong format', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        response(400, { statusCode: 400, message: 'File too large.' }),
      ),
    );
    const error = await uploadManifest({
      idCreator: 1,
      file: new File(['{}'], 'm.json'),
    } as never).catch((e) => e);
    expect(error).toBeInstanceOf(ManifestSaveError);
    toastManifestSaveError(error, tEn, 'The manifest could not be uploaded.');
    render(toastError.mock.calls[0][0]);
    expect(screen.getByText('File too large.')).toBeTruthy();
    expect(screen.queryByText(/PDF/)).toBeNull();
  });

  it('an upload refused as invalid IIIF lists its errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(400, refused)),
    );
    const error = await uploadManifest({
      idCreator: 1,
      file: new File(['{}'], 'm.json'),
    } as never).catch((e) => e);
    toastManifestSaveError(error, tEn, 'x');
    render(toastError.mock.calls[0][0]);
    expect(screen.getByText('There is no title ("label").')).toBeTruthy();
  });

  it('a failure without message falls back to the given text', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response(500, null)),
    );
    const error = await uploadManifest({
      idCreator: 1,
      file: new File(['{}'], 'm.json'),
    } as never).catch((e) => e);
    toastManifestSaveError(error, tEn, 'The manifest could not be uploaded.');
    render(toastError.mock.calls[0][0]);
    expect(
      screen.getByText('The manifest could not be uploaded.'),
    ).toBeTruthy();
  });
});
