import { describe, expect, it, vi } from 'vitest';

vi.stubEnv('VITE_CADDY_URL', 'http://files.test');

import {
  canvasPreview,
  libraryCandidates,
  mediaPreview,
  webUrl,
} from './mentionCandidates.ts';

describe('mention previews', () => {
  it('keeps only web URLs', () => {
    expect(webUrl('https://e.org/a.jpg')).toBe('https://e.org/a.jpg');
    expect(webUrl('javascript:alert(1)')).toBeUndefined();
    expect(webUrl('data:image/png;base64,xx')).toBeUndefined();
    expect(webUrl(undefined)).toBeUndefined();
  });

  it('media: uploaded file and its thumbnail, or the link', () => {
    expect(
      mediaPreview({
        id: 1,
        title: 'a',
        mediaTypes: 'image',
        hash: 'h1',
        path: 'a.jpg',
      }),
    ).toEqual({
      thumbnail: 'http://files.test/h1/thumbnail.webp',
      href: 'http://files.test/h1/a.jpg',
    });
    expect(
      mediaPreview({
        id: 2,
        title: 'doc',
        mediaTypes: 'other',
        hash: 'h2',
        path: 'd.pdf',
      }),
    ).toEqual({ thumbnail: undefined, href: 'http://files.test/h2/d.pdf' });
    expect(
      mediaPreview({
        id: 3,
        title: 'l',
        mediaTypes: 'image',
        url: 'https://e.org/p.jpg',
      }),
    ).toEqual({
      thumbnail: 'https://e.org/p.jpg',
      href: 'https://e.org/p.jpg',
    });
    expect(
      mediaPreview({
        id: 4,
        title: 'x',
        mediaTypes: 'image',
        url: 'javascript:x',
      }),
    ).toEqual({ thumbnail: undefined, href: undefined });
  });

  it('pages: IIIF thumbnail, image service (v2 and v3) or plain image', () => {
    const v3 = {
      items: [
        {
          items: [
            {
              body: {
                type: 'Choice',
                items: [
                  {
                    id: 'https://e.org/vis.jpg',
                    service: [
                      { id: 'https://iiif.e.org/vis/', type: 'ImageService3' },
                    ],
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    expect(canvasPreview(v3)).toEqual({
      thumbnail: 'https://iiif.e.org/vis/full/!240,240/0/default.jpg',
      href: 'https://iiif.e.org/vis/full/max/0/default.jpg',
    });
    const v2 = {
      thumbnail: { '@id': 'https://e.org/t.jpg' },
      images: [
        {
          resource: {
            '@id': 'https://e.org/f.jpg',
            service: { '@id': 'https://iiif.e.org/f' },
          },
        },
      ],
    };
    expect(canvasPreview(v2)).toEqual({
      thumbnail: 'https://e.org/t.jpg',
      href: 'https://iiif.e.org/f/full/full/0/default.jpg',
    });
    expect(
      canvasPreview({
        items: [{ items: [{ body: { id: 'https://e.org/x.jpg' } }] }],
      }),
    ).toEqual({
      thumbnail: 'https://e.org/x.jpg',
      href: 'https://e.org/x.jpg',
    });
    expect(canvasPreview({})).toEqual({
      thumbnail: undefined,
      href: undefined,
    });
  });

  it('MMU manifests: their thumbnail', () => {
    expect(
      libraryCandidates({
        manifests: [
          { id: 7, title: 'Codex', thumbnailUrl: 'https://e.org/c.jpg' },
        ],
      }),
    ).toEqual([
      {
        kind: 'manifest',
        id: '7',
        label: 'Codex',
        thumbnail: 'https://e.org/c.jpg',
        href: 'https://e.org/c.jpg',
      },
    ]);
  });

  it('groups and people: names, the groups they share, a safe thumbnail', () => {
    expect(
      libraryCandidates({
        groups: [
          {
            id: 20,
            title: 'Seminar 2027',
            thumbnailUrl: 'https://e.org/g.png',
            members: ['a', 'b', 'c', 'd', 'e', 'f'].map((name, i) => ({
              id: i + 1,
              name,
            })),
          },
          {
            id: 30,
            title: 'Texcoco',
            thumbnailUrl: 'javascript:alert(1)',
            members: [],
          },
        ],
        people: [{ id: 4, name: 'bob', groups: ['Seminar 2027', 'Texcoco'] }],
      }),
    ).toEqual([
      {
        kind: 'user',
        id: '4',
        label: 'bob',
        detail: 'Seminar 2027, Texcoco',
      },
      {
        kind: 'group',
        id: '20',
        label: 'Seminar 2027',
        detail: 'a, b, c, d, e, …',
        thumbnail: 'https://e.org/g.png',
      },
      {
        kind: 'group',
        id: '30',
        label: 'Texcoco',
        detail: undefined,
        thumbnail: undefined,
      },
    ]);
  });
});
