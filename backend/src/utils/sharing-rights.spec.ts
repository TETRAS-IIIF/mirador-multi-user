import { ForbiddenException } from '@nestjs/common';
import { assertCanRemoveLink } from './sharing-rights';

describe('assertCanRemoveLink', () => {
  it.each([
    ['admin', 'admin'],
    ['admin', 'editor'],
    ['admin', 'reader'],
    ['editor', 'editor'],
    ['editor', 'reader'],
  ])('lets %s remove a %s link', (caller, link) => {
    expect(() => assertCanRemoveLink(caller, link)).not.toThrow();
  });

  it.each([
    ['editor', 'admin'],
    ['reader', 'reader'],
    [undefined, 'reader'],
    [null, null],
  ])('refuses %s removing a %s link', (caller, link) => {
    expect(() => assertCanRemoveLink(caller, link)).toThrow(ForbiddenException);
  });

  it('always lets you remove your own access', () => {
    expect(() => assertCanRemoveLink('reader', 'reader', true)).not.toThrow();
    expect(() => assertCanRemoveLink(undefined, 'admin', true)).not.toThrow();
  });
});
