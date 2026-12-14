import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { duplicateProject } from './duplicateProject.ts';

const fetchMock = vi.fn();

describe('duplicateProject', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ project: { id: 8 } }), { status: 201 }),
    );
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the annotations to be copied by default', async () => {
    await duplicateProject(7);
    const url: string = fetchMock.mock.calls[0][0];
    expect(url).toMatch(/\/link-group-project\/project\/duplicate\/7$/);
  });

  it('leaves the annotations out when asked to', async () => {
    await duplicateProject(7, false);
    const url: string = fetchMock.mock.calls[0][0];
    expect(url).toMatch(
      /\/link-group-project\/project\/duplicate\/7\?copyAnnotations=false$/,
    );
  });
});
