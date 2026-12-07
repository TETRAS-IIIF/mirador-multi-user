import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  formatFields,
  termValue,
  writeMetadataIntoManifest,
} from './manifest-metadata';
import { writeMetadataIntoManifestFile } from './manifest-metadata-writer.service';
import { validateManifest } from '../../utils/iiif-validation/manifest-validator';

const fields = [
  { term: 'title', label: 'Title' },
  { term: 'creator', label: 'Creator' },
  { term: 'accessRights', label: 'Access Rights' },
  { term: 'spatial' },
];

const v3 = () => ({
  '@context': 'http://iiif.io/api/presentation/3/context.json',
  id: 'https://files.example.org/abc/codex.json',
  type: 'Manifest',
  label: { en: ['Codex Xolotl'] },
  summary: { en: ['A pictorial manuscript'] },
  items: [
    {
      id: 'https://files.example.org/abc/codex.json/canvas/1',
      type: 'Canvas',
      height: 10,
      width: 10,
      items: [
        {
          id: 'https://files.example.org/abc/codex.json/canvas/1/page',
          type: 'AnnotationPage',
          items: [
            {
              id: 'https://files.example.org/abc/codex.json/canvas/1/page/1',
              type: 'Annotation',
              motivation: 'painting',
              target: 'https://files.example.org/abc/codex.json/canvas/1',
              body: {
                id: 'https://files.example.org/abc/p1.jpg',
                type: 'Image',
                format: 'image/jpeg',
                height: 10,
                width: 10,
              },
            },
          ],
        },
      ],
    },
  ],
});

const entry = (label: string, value: string) => ({
  label: { none: [label] },
  value: { none: [value] },
});

describe('writeMetadataIntoManifest', () => {
  it('adds one Presentation 3 entry per term with a value, in the format order', () => {
    const result = writeMetadataIntoManifest(
      v3(),
      fields,
      { creator: 'Tlotzin', title: 'Codex', spatial: '', accessrights: 'Open' },
      undefined,
    );
    expect(result.changed).toBe(true);
    expect(result.json.metadata).toEqual([
      entry('Title', 'Codex'),
      entry('Creator', 'Tlotzin'),
      entry('Access Rights', 'Open'),
    ]);
  });

  it('changes nothing but metadata, and does not change its input', () => {
    const manifest = v3();
    const result = writeMetadataIntoManifest(
      manifest,
      fields,
      { title: 'Codex' },
      {},
    );
    const { metadata, ...rest } = result.json;
    expect(metadata).toEqual([entry('Title', 'Codex')]);
    expect(rest).toEqual(v3());
    expect(manifest).toEqual(v3());
  });

  it('is idempotent', () => {
    const values = { title: 'Codex', creator: 'Tlotzin' };
    const first = writeMetadataIntoManifest(v3(), fields, values, undefined);
    const second = writeMetadataIntoManifest(
      first.json,
      fields,
      values,
      values,
    );
    expect(second.changed).toBe(false);
    expect(second.json).toEqual(first.json);
  });

  it('replaces the previous MMU value and removes a term emptied', () => {
    const manifest = {
      ...v3(),
      metadata: [entry('Title', 'Old'), entry('Creator', 'Someone')],
    };
    const result = writeMetadataIntoManifest(
      manifest,
      fields,
      { title: 'New', creator: '' },
      { title: 'Old', creator: 'Someone' },
    );
    expect(result.json.metadata).toEqual([entry('Title', 'New')]);
  });

  it("keeps the manifest's own entries", () => {
    const own = [
      { label: { en: ['Shelfmark'] }, value: { en: ['MS 12'] } },
      { label: { en: ['Creator'] }, value: { en: ['Original creator'] } },
    ];
    const result = writeMetadataIntoManifest(
      { ...v3(), metadata: own },
      fields,
      { title: 'Codex', creator: '' },
      { creator: 'Emptied in MMU' },
    );
    expect(result.json.metadata).toEqual([...own, entry('Title', 'Codex')]);
  });

  it('takes over an entry of the manifest with the same label (any language, any case)', () => {
    const result = writeMetadataIntoManifest(
      {
        ...v3(),
        metadata: [{ label: { en: ['TITLE'] }, value: { en: ['Old'] } }],
      },
      fields,
      { title: 'Codex' },
      undefined,
    );
    expect(result.json.metadata).toEqual([entry('Title', 'Codex')]);
  });

  it('leaves an entry already holding the value as it is', () => {
    const own = [{ label: { en: ['Title'] }, value: { en: ['Codex'] } }];
    const result = writeMetadataIntoManifest(
      { ...v3(), metadata: own },
      fields,
      { title: 'Codex' },
      undefined,
    );
    expect(result.changed).toBe(false);
  });

  it('writes Presentation 2 entries as plain strings', () => {
    const result = writeMetadataIntoManifest(
      {
        '@context': 'http://iiif.io/api/presentation/2/context.json',
        '@id': 'https://files.example.org/abc/v2.json',
        '@type': 'sc:Manifest',
        label: 'Old',
        metadata: [{ label: 'Title', value: 'Old' }],
      },
      fields,
      { title: 'New' },
      { title: 'Old' },
    );
    expect(result.json.metadata).toEqual([{ label: 'Title', value: 'New' }]);
  });

  it('adds no metadata key when there is nothing to write', () => {
    const result = writeMetadataIntoManifest(v3(), fields, {}, undefined);
    expect(result.changed).toBe(false);
    expect('metadata' in result.json).toBe(false);
  });

  it('skips a manifest whose metadata is not a list', () => {
    const result = writeMetadataIntoManifest(
      { ...v3(), metadata: 'odd' },
      fields,
      { title: 'x' },
      undefined,
    );
    expect(result).toMatchObject({
      changed: false,
      skipped: '"metadata" is not a list',
    });
  });

  it('gives the validator no new issue', () => {
    const before = validateManifest(v3());
    const result = writeMetadataIntoManifest(
      v3(),
      fields,
      { title: 'Codex', creator: 'Tlotzin' },
      undefined,
    );
    expect(validateManifest(result.json).issues).toEqual(before.issues);
  });
});

describe('formatFields and termValue', () => {
  it('reads terms and labels, ignoring broken fields', () => {
    expect(
      formatFields([{ term: 'a', label: ' A ' }, { term: 'b' }, 3]),
    ).toEqual([
      { term: 'a', label: 'A' },
      { term: 'b', label: 'b' },
    ]);
    expect(formatFields(null)).toEqual([]);
  });

  it('matches terms ignoring case and keeps only text', () => {
    expect(termValue({ accessrights: ' x ' }, 'accessRights')).toBe('x');
    expect(termValue({ title: 3 }, 'title')).toBe('');
    expect(termValue(null, 'title')).toBe('');
  });
});

describe('writeMetadataIntoManifestFile', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mmu-manifest-metadata-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('writes the file keeping its layout, and only with apply', async () => {
    const file = path.join(dir, 'm.json');
    fs.writeFileSync(file, `${JSON.stringify(v3(), null, 4)}\n`);
    const original = fs.readFileSync(file, 'utf8');

    expect(
      await writeMetadataIntoManifestFile(
        file,
        fields,
        { title: 'x' },
        null,
        false,
      ),
    ).toEqual({ status: 'written' });
    expect(fs.readFileSync(file, 'utf8')).toBe(original);

    await writeMetadataIntoManifestFile(file, fields, { title: 'x' }, null);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toMatch(/^\{\n {4}"@context"/);
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text).metadata).toEqual([entry('Title', 'x')]);

    expect(
      await writeMetadataIntoManifestFile(file, fields, { title: 'x' }, null),
    ).toEqual({ status: 'unchanged' });
  });

  it('skips a file that is not JSON', async () => {
    const file = path.join(dir, 'broken.json');
    fs.writeFileSync(file, '{ not json');
    expect(
      await writeMetadataIntoManifestFile(file, fields, { title: 'x' }, null),
    ).toEqual({ status: 'skipped', reason: 'not JSON' });
  });
});
