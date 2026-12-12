import test from 'node:test';
import assert from 'node:assert/strict';
import { koreanMobile,kstDate,monthGrid,shiftMonth } from '../src/domain.ts';

test('normalizes Korean mobile numbers without accepting other inputs',()=>{
  assert.equal(koreanMobile('010-1234-5678'),'+821012345678');
  assert.equal(koreanMobile('+82 10 1234 5678'),'+821012345678');
  assert.equal(koreanMobile('02-123-4567'),null);
  assert.equal(koreanMobile('010-1234-5678 ext 3'),null);
});

test('calendar aligns weeks and handles year and leap-day boundaries',()=>{
  const grid=monthGrid('2024-02');
  assert.equal(grid.length,42);
  assert.equal(grid[0],'2024-01-28');
  assert.ok(grid.includes('2024-02-29'));
  assert.equal(shiftMonth('2026-12',1),'2027-01');
  assert.equal(shiftMonth('2026-01',-1),'2025-12');
  assert.equal(kstDate('2026-12-31T15:00:00Z'),'2027-01-01');
});
