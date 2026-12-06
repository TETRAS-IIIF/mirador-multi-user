import {
  MediaAccessService,
  parseImageIdentifier,
} from './media-access.service';
import { createImageToken } from './image-token';

describe('parseImageIdentifier', () => {
  it('reads <hash>/<file> and <hash>~<file>', () => {
    expect(parseImageIdentifier('h1/photo one.jpg')).toEqual({
      hash: 'h1',
      fileName: 'photo one.jpg',
    });
    expect(parseImageIdentifier('h1~a.png')).toEqual({
      hash: 'h1',
      fileName: 'a.png',
    });
  });

  it('refuses anything else', () => {
    for (const bad of [
      undefined,
      '',
      'h1',
      'h1/',
      '/a.png',
      'a/b/c.png',
      '../a.png',
      'h1/..',
      'h1\\a.png',
    ]) {
      expect(parseImageIdentifier(bad)).toBeNull();
    }
  });
});

describe('MediaAccessService', () => {
  const SECRET = 'image-secret';
  const media = [{ hash: 'h1', path: 'a.jpg' }];
  const manifests = [{ hash: 'hm' }];
  const repo = (rows: any[]) => ({
    exists: jest.fn(async ({ where }) =>
      rows.some((r) => Object.entries(where).every(([k, v]) => r[k] === v)),
    ),
  });
  let mediaRepo: ReturnType<typeof repo>;
  let service: MediaAccessService;

  beforeEach(() => {
    process.env.IIIF_IMAGE_TOKEN_SECRET = SECRET;
    mediaRepo = repo(media);
    service = new MediaAccessService(mediaRepo as any, repo(manifests) as any);
  });

  afterAll(() => {
    delete process.env.IIIF_IMAGE_TOKEN_SECRET;
  });

  const token = () => createImageToken(3, SECRET).token;

  it('allows a logged-in user on an uploaded media', async () => {
    expect((await service.decide('h1/a.jpg', token())).status).toBe(200);
  });

  it('allows other files of a media or manifest folder', async () => {
    expect((await service.decide('h1/b.jpg', token())).status).toBe(200);
    expect((await service.decide('hm/c.jpg', token())).status).toBe(200);
  });

  it('answers 401 without a valid token, before any lookup', async () => {
    expect((await service.decide('h1/a.jpg', undefined)).status).toBe(401);
    expect((await service.decide('h1/a.jpg', 'v1.x.y')).status).toBe(401);
    expect(mediaRepo.exists).not.toHaveBeenCalled();
  });

  it('answers 401 when tokens are disabled', async () => {
    const t = token();
    delete process.env.IIIF_IMAGE_TOKEN_SECRET;
    expect((await service.decide('h1/a.jpg', t)).status).toBe(401);
  });

  it('answers 404 for files that are not MMU uploads', async () => {
    expect((await service.decide('zz/a.jpg', token())).status).toBe(404);
    expect((await service.decide('../a.jpg', token())).status).toBe(404);
  });
});
