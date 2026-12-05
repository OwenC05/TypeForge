import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sessionDate, shortDate } from '../src/display-date.ts';

test('charts and saved results share a local day-first date and sessions add the local time', () => {
  const iso = new Date(2026, 11, 5, 14, 3).toISOString();
  assert.equal(shortDate(iso), '5 Dec');
  assert.equal(sessionDate(iso), '5 Dec 2026, 14:03');
});
