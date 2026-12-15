import { BadRequestException } from '@nestjs/common';
import {
  MAX_PAGE_SIZE,
  parseAdminUsersPageQuery,
  parseAdminUsersQuery,
} from './admin-users.query';
import { csvField } from './admin-users.csv';

describe('parseAdminUsersPageQuery', () => {
  it('gives defaults for an empty query', () => {
    expect(parseAdminUsersPageQuery({})).toEqual({
      search: '',
      filter: 'all',
      sort: 'id',
      order: 'ASC',
      page: 1,
      pageSize: 25,
    });
  });

  it('reads every parameter', () => {
    expect(
      parseAdminUsersPageQuery({
        search: '  jane ',
        filter: 'inactive',
        sort: 'lastConnectedAt',
        order: 'desc',
        page: '3',
        pageSize: '50',
      }),
    ).toEqual({
      search: 'jane',
      filter: 'inactive',
      sort: 'lastConnectedAt',
      order: 'DESC',
      page: 3,
      pageSize: 50,
    });
  });

  it.each([
    [{ sort: 'password' }],
    [{ sort: 'u.id; DROP TABLE user' }],
    [{ order: 'sideways' }],
    [{ filter: 'everyone' }],
    [{ page: '0' }],
    [{ page: '-1' }],
    [{ page: '1.5' }],
    [{ pageSize: String(MAX_PAGE_SIZE + 1) }],
    [{ search: 'x'.repeat(256) }],
    // Repeated parameters arrive as arrays.
    [{ sort: ['id', 'mail'] }],
    [{ search: ['a', 'b'] }],
  ])('refuses %j with 400', (query) => {
    expect(() => parseAdminUsersPageQuery(query)).toThrow(BadRequestException);
  });

  it('has no page for the export', () => {
    expect(parseAdminUsersQuery({ page: '2' })).not.toHaveProperty('page');
  });
});

describe('csvField', () => {
  it.each([
    [null, '""'],
    [undefined, '""'],
    [42, '"42"'],
    [true, '"true"'],
    [new Date('2026-01-02T03:04:05.000Z'), '"2026-01-02T03:04:05.000Z"'],
    ['plain', '"plain"'],
    ['say "hi"', '"say ""hi"""'],
    ['=1+1', `"'=1+1"`],
    ['+33 1', `"'+33 1"`],
    ['-x', `"'-x"`],
    ['@SUM(A1)', `"'@SUM(A1)"`],
    ['a,b\nc', '"a,b\nc"'],
  ])('writes %j as %s', (value, expected) => {
    expect(csvField(value)).toBe(expected);
  });
});
