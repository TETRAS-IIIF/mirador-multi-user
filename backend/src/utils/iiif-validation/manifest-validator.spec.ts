import {
  MAX_ISSUES,
  ManifestIssue,
  presentationVersion,
  validateManifest,
  validateManifestText,
} from './manifest-validator';
import {
  checkManifestBeforeSave,
  checkManifestFileBeforeSave,
  manifestValidationMode,
  parseManifestValidationMode,
} from './manifest-validation-mode';
import { BadRequestException } from '@nestjs/common';

const BASE = 'https://files.example.org/abc/m.json';

/** A Presentation 3 manifest as MMU's creation form builds it. */
function manifest3(canvases = 1): any {
  return {
    '@context': 'http://iiif.io/api/presentation/3/context.json',
    id: `${BASE}/`,
    type: 'Manifest',
    label: { en: ['My manifest'] },
    thumbnail: [{ id: 'https://files.example.org/t.jpg', type: 'Image' }],
    items: Array.from({ length: canvases }, (_, i) => {
      const id = `${BASE}/canvas/${i + 1}`;
      return {
        id,
        type: 'Canvas',
        label: { en: [`Page ${i + 1}`] },
        width: 1000,
        height: 800,
        items: [
          {
            id: `${id}/annotation-page/1`,
            type: 'AnnotationPage',
            items: [
              {
                id: `${id}/annotation/1`,
                type: 'Annotation',
                motivation: 'painting',
                target: id,
                body: {
                  id: 'https://files.example.org/p.jpg',
                  type: 'Image',
                  format: 'image/jpeg',
                  width: 1000,
                  height: 800,
                },
              },
            ],
          },
        ],
      };
    }),
  };
}

/** A Presentation 2 manifest, as uploaded from older tools. */
function manifest2(): any {
  return {
    '@context': 'http://iiif.io/api/presentation/2/context.json',
    '@id': 'https://example.org/iiif/book1/manifest',
    '@type': 'sc:Manifest',
    label: 'Book 1',
    sequences: [
      {
        '@type': 'sc:Sequence',
        canvases: [
          {
            '@id': 'https://example.org/iiif/book1/canvas/p1',
            '@type': 'sc:Canvas',
            label: 'p. 1',
            width: 750,
            height: 1000,
            images: [],
          },
        ],
      },
    ],
  };
}

const codes = (issues: ManifestIssue[]) =>
  issues.map((i) => `${i.severity}:${i.code}:${i.path}`);

describe('validateManifest', () => {
  it('accepts a valid Presentation 3 manifest without any issue', () => {
    expect(validateManifest(manifest3(3))).toEqual({
      valid: true,
      version: 3,
      issues: [],
    });
  });

  it('accepts the https form of the context and a context list', () => {
    const json = manifest3();
    json['@context'] = [
      'http://www.w3.org/ns/anno.jsonld',
      'https://iiif.io/api/presentation/3/context.json',
    ];
    expect(validateManifest(json).issues).toEqual([]);
  });

  it('refuses something that is not an object', () => {
    for (const value of [null, 'x', 3, []]) {
      const result = validateManifest(value);
      expect(result.valid).toBe(false);
      expect(codes(result.issues)).toEqual(['error:not-an-object:']);
    }
  });

  it('reports a missing id, type, label and items as errors', () => {
    const json = manifest3();
    delete json.id;
    delete json.type;
    delete json.label;
    delete json.items;
    const result = validateManifest(json);
    expect(result.valid).toBe(false);
    expect(codes(result.issues)).toEqual([
      'error:missing-id:/id',
      'error:wrong-type:/type',
      'error:missing-label:/label',
      'error:missing-items:/items',
    ]);
    expect(result.issues.map((i) => i.message)).toEqual([
      'The manifest has no "id".',
      'The manifest has no "type": it should be "Manifest".',
      'The manifest has no "label".',
      'The manifest has no "items" (the list of canvases).',
    ]);
  });

  it('reports a wrong type and a missing context', () => {
    const json = manifest3();
    json.type = 'Collection';
    delete json['@context'];
    const result = validateManifest(json);
    expect(codes(result.issues)).toEqual([
      'error:missing-context:/@context',
      'error:wrong-type:/type',
    ]);
    expect(result.issues[1]).toMatchObject({
      message:
        'The "type" of the manifest is "Collection": it should be "Manifest".',
      params: { field: 'type', expected: 'Manifest' },
    });
  });

  it('warns about a string label, a non-http id and an empty manifest', () => {
    const json = manifest3();
    json.label = 'Title';
    json.id = 'urn:x';
    json.items = [];
    const result = validateManifest(json);
    expect(result.valid).toBe(true);
    expect(codes(result.issues)).toEqual([
      'warning:id-not-http:/id',
      'warning:invalid-label:/label',
      'warning:empty-items:/items',
    ]);
  });

  it('refuses items that are not a list', () => {
    const json = manifest3();
    json.items = { id: 'x' };
    expect(codes(validateManifest(json).issues)).toEqual([
      'error:not-an-array:/items',
    ]);
  });

  describe('canvases', () => {
    it('reports a canvas without size', () => {
      const json = manifest3(2);
      delete json.items[1].width;
      delete json.items[1].height;
      const result = validateManifest(json);
      expect(result.valid).toBe(false);
      expect(result.issues).toEqual([
        {
          severity: 'error',
          code: 'missing-dimensions',
          path: '/items/1',
          message:
            'Canvas 2 has no size: give "width" and "height" (images) or "duration" (audio).',
        },
      ]);
    });

    it('reports a width without height', () => {
      const json = manifest3();
      delete json.items[0].height;
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:incomplete-dimensions:/items/0/height',
      ]);
    });

    it('reports dimensions that are not positive whole numbers', () => {
      const json = manifest3();
      json.items[0].width = '1000';
      json.items[0].height = -5;
      json.items[0].duration = 0;
      const result = validateManifest(json);
      expect(codes(result.issues)).toEqual([
        'error:invalid-dimension:/items/0/width',
        'error:invalid-dimension:/items/0/height',
        'error:invalid-duration:/items/0/duration',
      ]);
      expect(result.issues[0].message).toBe(
        'The "width" of canvas 1 must be a positive whole number.',
      );
    });

    it('accepts an audio canvas with a duration only', () => {
      const json = manifest3();
      delete json.items[0].width;
      delete json.items[0].height;
      json.items[0].duration = 12.5;
      expect(validateManifest(json).issues).toEqual([]);
    });

    it('accepts a video canvas with size and duration', () => {
      const json = manifest3();
      json.items[0].duration = 60;
      expect(validateManifest(json).issues).toEqual([]);
    });

    it('reports a canvas without id or with a wrong type', () => {
      const json = manifest3(2);
      delete json.items[0].id;
      json.items[1].type = 'Image';
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:missing-id:/items/0/id',
        'error:wrong-type:/items/1/type',
      ]);
    });

    it('only warns about a canvas without label or content', () => {
      const json = manifest3();
      delete json.items[0].label;
      json.items[0].items = [];
      const result = validateManifest(json);
      expect(result.valid).toBe(true);
      expect(codes(result.issues)).toEqual([
        'warning:missing-label:/items/0/label',
        'warning:empty-items:/items/0/items',
      ]);
    });

    it('warns about two canvases with the same id', () => {
      const json = manifest3(2);
      json.items[1] = { ...json.items[1], id: json.items[0].id };
      json.items[1].items[0].items[0].target = json.items[0].id;
      expect(validateManifest(json).issues).toMatchObject([
        {
          severity: 'warning',
          code: 'duplicate-id',
          path: '/items/1/id',
          message:
            'Canvas 2 has the same "id" as canvas 1: Mirador cannot tell them apart.',
        },
      ]);
    });

    it('checks the painting annotations', () => {
      const json = manifest3();
      const page = json.items[0].items[0];
      page.items.push(
        { id: 'https://x/a2', type: 'Annotation', target: 'https://other' },
        'oops',
      );
      page.items[0].type = 'TextualBody';
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:wrong-type:/items/0/items/0/items/0/type',
        'warning:missing-body:/items/0/items/0/items/1/body',
        'warning:target-mismatch:/items/0/items/0/items/1/target',
        'error:not-an-object:/items/0/items/0/items/2',
      ]);
    });

    it('accepts a target with a fragment or a SpecificResource', () => {
      const json = manifest3(2);
      json.items[0].items[0].items[0].target = `${json.items[0].id}#xywh=0,0,10,10`;
      json.items[1].items[0].items[0].target = {
        type: 'SpecificResource',
        source: { id: json.items[1].id, type: 'Canvas' },
      };
      expect(validateManifest(json).issues).toEqual([]);
    });
  });

  it('stops listing after MAX_ISSUES', () => {
    const json = manifest3();
    json.items = Array.from({ length: MAX_ISSUES + 50 }, () => ({}));
    const { issues, valid } = validateManifest(json);
    expect(valid).toBe(false);
    expect(issues).toHaveLength(MAX_ISSUES + 1);
    expect(issues[MAX_ISSUES]).toMatchObject({
      severity: 'warning',
      code: 'too-many-issues',
    });
  });

  describe('Presentation 2', () => {
    it('tolerates a valid Presentation 2 manifest', () => {
      expect(validateManifest(manifest2())).toEqual({
        valid: true,
        version: 2,
        issues: [],
      });
    });

    it('is recognised by @type when the context is missing', () => {
      const json = manifest2();
      delete json['@context'];
      expect(presentationVersion(json)).toBe(2);
      expect(validateManifest(json).issues).toEqual([]);
    });

    it('reports only what Mirador cannot do without', () => {
      const json = manifest2();
      delete json['@id'];
      delete json.label;
      delete json.sequences[0].canvases[0].width;
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:missing-id:/@id',
        'warning:missing-label:/label',
        'warning:incomplete-dimensions:/sequences/0/canvases/0/width',
      ]);
    });

    it('reports a manifest without canvases', () => {
      const json = manifest2();
      delete json.sequences;
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:missing-items:/sequences',
      ]);
      json.sequences = [{}];
      expect(codes(validateManifest(json).issues)).toEqual([
        'error:missing-items:/sequences/0/canvases',
      ]);
    });
  });

  it('validateManifestText reports invalid JSON', () => {
    const result = validateManifestText('{ "id": ');
    expect(result.valid).toBe(false);
    expect(result.issues[0]).toMatchObject({
      severity: 'error',
      code: 'invalid-json',
      path: '',
    });
    expect(validateManifestText(JSON.stringify(manifest3())).issues).toEqual(
      [],
    );
  });
});

describe('manifest validation mode', () => {
  const invalid = { type: 'Manifest' };

  it('defaults to warn; unknown values count as warn', () => {
    expect(manifestValidationMode({})).toBe('warn');
    expect(manifestValidationMode({ MANIFEST_VALIDATION: ' Reject ' })).toBe(
      'reject',
    );
    expect(manifestValidationMode({ MANIFEST_VALIDATION: 'strict' })).toBe(
      'warn',
    );
    expect(parseManifestValidationMode('strict')).toBeNull();
  });

  it('off: no check', () => {
    expect(checkManifestBeforeSave(invalid, 'off')).toBeUndefined();
    const read = jest.fn(() => '{');
    expect(checkManifestFileBeforeSave(read, 'off')).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
  });

  it('warn: returns the problems, never throws', () => {
    const result = checkManifestBeforeSave(invalid, 'warn');
    expect(result?.valid).toBe(false);
    expect(checkManifestFileBeforeSave(() => '{', 'warn')?.valid).toBe(false);
  });

  it('reject: a 400 with the problems on errors, warnings pass', () => {
    let error: BadRequestException | undefined;
    try {
      checkManifestBeforeSave(invalid, 'reject');
    } catch (e) {
      error = e as BadRequestException;
    }
    expect(error).toBeInstanceOf(BadRequestException);
    const body = error!.getResponse() as any;
    expect(body.message).toBe(
      'The manifest is not valid IIIF: The manifest has no "@context": it should be "http://iiif.io/api/presentation/3/context.json". (and 3 more errors)',
    );
    expect(body.validation.issues).toHaveLength(4);

    const warningsOnly = manifest3();
    warningsOnly.label = 'Title';
    expect(checkManifestBeforeSave(warningsOnly, 'reject')?.issues).toEqual([
      expect.objectContaining({ code: 'invalid-label' }),
    ]);
  });
});
