import {
  cardDefaults,
  cleanTags,
  thumbnailCandidates,
  withDefaults,
} from './card-defaults';

const v3Manifest = {
  id: 'https://example.org/m3',
  rights: 'http://creativecommons.org/licenses/by/4.0/',
  items: [
    {
      items: [
        {
          items: [
            {
              body: {
                id: 'https://example.org/img/1/full/max/0/default.jpg',
                service: [
                  { id: 'https://example.org/iiif/1/', type: 'ImageService3' },
                ],
              },
            },
          ],
        },
      ],
    },
    {
      items: [{ items: [{ body: { id: 'https://example.org/plain.png' } }] }],
    },
  ],
};

const v2Manifest = {
  '@id': 'https://example.org/m2',
  license: ['https://rightsstatements.org/vocab/InC/1.0/'],
  thumbnail: { '@id': 'https://example.org/thumb2.jpg' },
  sequences: [
    {
      canvases: [
        {
          images: [
            {
              resource: {
                '@id': 'https://example.org/v2/full.jpg',
                service: { '@id': 'https://example.org/iiif2/a' },
              },
            },
          ],
        },
      ],
    },
  ],
};

const project = (extra = {}) => ({
  description: '  A project  ',
  tags: ['maps', ' maps ', '', 42, 'history'],
  thumbnailUrl: 'https://example.org/project-thumb.webp',
  userWorkspace: {
    manifests: {
      a: { json: v3Manifest },
      b: { json: v2Manifest },
      c: { json: null },
    },
  },
  ...extra,
});

describe('card defaults', () => {
  it('takes description, tags, Dublin Core terms and manifest rights from the project', () => {
    expect(
      cardDefaults({
        project: project(),
        metadataValues: [
          { Date: '16th century', publisher: 'BNF', creator: 'Ana' },
        ],
        creator: 'owner',
      }),
    ).toEqual({
      description: 'A project',
      tags: ['maps', 'history'],
      period: '16th century',
      institution: 'BNF',
      authorName: 'Ana',
      rights: 'http://creativecommons.org/licenses/by/4.0/',
    });
  });

  it('falls back to the snapshot creator and v2 license; empty project gives nulls', () => {
    const d = cardDefaults({
      project: project({
        userWorkspace: { manifests: { b: { json: v2Manifest } } },
      }),
      metadataValues: [],
      creator: 'owner',
    });
    expect(d.authorName).toBe('owner');
    expect(d.rights).toBe('https://rightsstatements.org/vocab/InC/1.0/');
    expect(
      cardDefaults({ project: null, metadataValues: [], creator: null }),
    ).toEqual({
      description: null,
      tags: null,
      period: null,
      institution: null,
      authorName: null,
      rights: null,
    });
  });

  it('offers the project thumbnail, manifest thumbnails and first canvases, IIIF service first', () => {
    expect(
      thumbnailCandidates({ project: project(), metadataValues: [] }),
    ).toEqual([
      'https://example.org/project-thumb.webp',
      'https://example.org/iiif/1/full/!600,600/0/default.jpg',
      'https://example.org/plain.png',
      'https://example.org/thumb2.jpg',
      'https://example.org/iiif2/a/full/!600,600/0/default.jpg',
    ]);
  });

  it('never offers a non-http URL', () => {
    expect(
      thumbnailCandidates({
        project: project({
          thumbnailUrl: 'data:image/png;base64,AAAA',
          userWorkspace: {
            manifests: {
              a: {
                json: {
                  items: [
                    {
                      items: [
                        { items: [{ body: { id: 'file:///etc/passwd' } }] },
                      ],
                    },
                  ],
                },
              },
            },
          },
        }),
        metadataValues: [],
      }),
    ).toEqual([]);
  });

  it('reads a workspace without a manifests key', () => {
    expect(
      thumbnailCandidates({
        project: { userWorkspace: { x: { json: v3Manifest } } },
        metadataValues: [],
      }),
    ).toContain('https://example.org/plain.png');
  });

  it('fills only empty fields and says which', () => {
    const { card, defaulted } = withDefaults(
      {
        description: 'Mine',
        tags: [],
        period: '',
        institution: null,
        authorName: 'Me',
        rights: null,
      },
      {
        description: 'Project',
        tags: ['t'],
        period: '1500',
        institution: null,
        authorName: 'Other',
        rights: 'r',
      },
    );
    expect(card).toEqual({
      description: 'Mine',
      tags: ['t'],
      period: '1500',
      institution: null,
      authorName: 'Me',
      rights: 'r',
    });
    expect(defaulted).toEqual(['tags', 'period', 'rights']);
  });

  it('cleans tags', () => {
    expect(cleanTags('x')).toBeNull();
    expect(cleanTags([])).toBeNull();
    expect(
      cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`)),
    ).toHaveLength(20);
    expect(cleanTags(['a'.repeat(80)])![0]).toHaveLength(50);
  });
});
