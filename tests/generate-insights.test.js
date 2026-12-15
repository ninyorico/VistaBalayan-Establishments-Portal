import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalVisitorTotal } from '../api/generate-insights.js';

test('canonicalVisitorTotal ignores stale aggregate when sex counts are present', () => {
  assert.equal(canonicalVisitorTotal({ total_visitors: 109, total_guests: 109, total_male: 40, total_female: 50 }), 90);
});

test('canonicalVisitorTotal falls back when sex counts are unavailable', () => {
  assert.equal(canonicalVisitorTotal({ total_visitors: 15, total_guests: 99 }), 15);
});
