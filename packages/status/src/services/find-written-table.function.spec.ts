import { describe, expect, it } from 'vitest';

import { findUpdatedColumns, findWrittenTable, isQuery } from './find-written-table.function.js';

describe('findWrittenTable (F50, task 1723)', () => {
  it.each([
    ['INSERT INTO incident (id) VALUES (?1)', 'incident'],
    ['insert or replace into incident (id) VALUES (?1)', 'incident'],
    ['REPLACE INTO "incident" (id) VALUES (?1)', 'incident'],
    ['UPDATE\n  incident SET name = ?1', 'incident'],
    ['UPDATE OR IGNORE incident SET name = ?1', 'incident'],
    ['UPDATE"incident"SET name = ?1', 'incident'],
    ['DELETE FROM[incident]', 'incident'],
    ['WITH old AS (SELECT id FROM session) DELETE FROM incident WHERE id IN old', 'incident'],
    ['WITH "update session" AS (SELECT 1) UPDATE incident SET name = ?1', 'incident'],
    ["WITH \"it's\" AS (SELECT 1) UPDATE incident SET name = 'delete from session'", 'incident'],
    ['/* UPDATE session */ UPDATE incident SET name = ?1', 'incident'],
    ["INSERT INTO lease (id) VALUES ('x') ON CONFLICT (id) DO UPDATE SET holder = ?1", 'lease'],
  ])('finds the table of %s', (sql, table) => {
    expect(findWrittenTable(sql)).toBe(table);
    expect(isQuery(sql)).toBe(false);
  });

  it.each([
    'SELECT updatedAt FROM incident',
    "SELECT id FROM incident WHERE name = 'please update incident now'",
    'WITH a AS (SELECT 1), b AS (SELECT 2) SELECT * FROM a, b',
  ])('knows the query %s', (sql) => {
    expect(findWrittenTable(sql)).toBeNull();
    expect(isQuery(sql)).toBe(true);
  });

  it.each([
    'UPDATE main.session SET expiresAt = 0',
    'UPDATE "main"."session" SET expiresAt = 0',
    'UPDATE "it\'s" SET a = 1',
    "UPDATE 'session' SET expiresAt = 0",
    'WITH replace AS (SELECT 1) DELETE FROM incident',
    'UPDATE "session SET expiresAt = 0',
    "SELECT 'one",
    'SELECT [one',
    'DELETE FROM [incident',
    'SELECT [',
    'DROP TABLE incident',
    'PRAGMA user_version = 1',
    '',
  ])('is not sure of %s, so it is neither a query nor a write of a table', (sql) => {
    expect(findWrittenTable(sql)).toBeNull();
    expect(isQuery(sql)).toBe(false);
  });

  it('takes no longer for a statement with many brackets that never end', () => {
    const startedAt = performance.now();

    expect(isQuery(`SELECT ${'['.repeat(100_000)}`)).toBe(false);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });
});

describe('findUpdatedColumns (F50, task 1724)', () => {
  it.each([
    ['UPDATE incident SET name = ?1', ['name']],
    ["UPDATE incident SET a = 'x, b = 1 WHERE', b = MAX(1, (SELECT 2)) WHERE id = ?1", ['a', 'b']],
    ['update incident\n  set a = 1, b = c\n  where d = 1 and e = 2', ['a', 'b']],
    ['UPDATE incident SET a = other.a, b = 2 FROM other WHERE other.id = 1', ['a', 'b']],
  ])('finds the columns of %s', (sql, columns) => {
    expect(findUpdatedColumns(sql)).toEqual(columns);
  });

  it.each([
    'DELETE FROM incident',
    'UPDATE incident SET (a, b) = (1, 2)',
    'UPDATE incident SET a = 1, "b" = 2',
    'INSERT INTO incident (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET a = 1',
    'WITH old AS (SELECT 1) UPDATE incident SET a = 1',
    'UPDATE incident SET a = b IS DISTINCT FROM c, name = 1',
  ])('reads none from %s', (sql) => {
    expect(findUpdatedColumns(sql)).toBeNull();
  });
});
