import { describe, expect, it } from 'vitest';

import { findWrittenTable } from './find-written-table.function.js';

describe('findWrittenTable (F50, task 1723)', () => {
  it.each([
    ['INSERT INTO incident (id) VALUES (?1)', 'incident'],
    ['insert or replace into incident (id) VALUES (?1)', 'incident'],
    ['REPLACE INTO "incident" (id) VALUES (?1)', 'incident'],
    ['UPDATE\n  incident SET name = ?1', 'incident'],
    ['UPDATE OR IGNORE incident SET name = ?1', 'incident'],
    ['WITH old AS (SELECT id FROM session) DELETE FROM incident WHERE id IN old', 'incident'],
    ['/* UPDATE session */ UPDATE incident SET name = ?1', 'incident'],
    ["INSERT INTO lease (id) VALUES ('x') ON CONFLICT (id) DO UPDATE SET holder = ?1", 'lease'],
  ])('finds the table of %s', (sql, table) => {
    expect(findWrittenTable(sql)).toBe(table);
  });

  it.each([
    'SELECT updatedAt FROM incident',
    "SELECT id FROM incident WHERE name = 'please update incident now'",
    'DROP TABLE incident',
  ])('finds none in %s', (sql) => {
    expect(findWrittenTable(sql)).toBeNull();
  });

  it('does not give the table behind a schema name, so no list has it', () => {
    expect(findWrittenTable('UPDATE main.session SET expiresAt = 0')).toBe('main');
  });
});
