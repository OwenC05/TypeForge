import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gapAmount, gapPhrase } from '../src/gap-wording.ts';

test('gap wording switches from a percentage to a multiple at 1.5×', () => {
  assert.equal(gapPhrase(Math.log(1.1)), 'takes about 10% longer than expected');
  assert.equal(gapPhrase(Math.log(1.49)), 'takes about 49% longer than expected');
  assert.equal(gapPhrase(Math.log(1.5)), 'takes about 1.5× as long as expected');
  assert.equal(gapPhrase(Math.log(2.21)), 'takes about 2.2× as long as expected');
  assert.equal(gapAmount(Math.log(2)), 'about 2× as long');
  assert.equal(gapAmount(Math.log(1.006)), 'about 1% longer');
  assert.equal(gapPhrase(0), 'takes no longer than expected');
  // A later figure can keep an earlier figure's unit.
  assert.equal(gapAmount(Math.log(1.4), 'times'), 'about 1.4× as long');
  assert.equal(gapPhrase(Math.log(1.03), 'times'), 'takes about as long as expected');
  assert.equal(gapAmount(Math.log(1.6), 'percent'), 'about 60% longer');
  assert.equal(gapAmount(0, 'times'), 'no longer');
});
