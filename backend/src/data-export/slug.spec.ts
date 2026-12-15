import { slug } from './data-export.service';

describe('slug', () => {
  it.each([
    ['Ma Thèse : chapitre 1', 'ma-these-chapitre-1'],
    ['photo.JPG', 'photo-jpg'],
    ['../../etc/passwd', 'etc-passwd'],
    ['  ', 'untitled'],
    [null, 'untitled'],
    ['日本語', 'untitled'],
    ['a'.repeat(60), 'a'.repeat(40)],
    ['word '.repeat(10), 'word-word-word-word-word-word-word-word'],
  ])('%p → %s', (title, expected) => {
    expect(slug(title)).toBe(expected);
  });
});
