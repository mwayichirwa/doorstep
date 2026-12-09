import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteOrder, resolveCommissionBps, commissionMwk, formatMwk, type CommissionRule } from './pricing.ts';

const past = new Date('2026-01-01');
const rules: CommissionRule[] = [
  { scope: 'global', rateBps: 1000, effectiveFrom: past },
  { scope: 'category', categoryId: 2, rateBps: 1500, effectiveFrom: past },
  { scope: 'vendor', vendorId: 2, rateBps: 500, effectiveFrom: past },
];
const zone = { deliveryFeeMwk: 3000, extraPickupFeeMwk: 1000 };

test('matches the database test scenario exactly', () => {
  const q = quoteOrder(
    [
      { vendorId: 1, categoryId: 1, unitPriceMwk: 10000, quantity: 2 },
      { vendorId: 2, categoryId: 2, unitPriceMwk: 2500, quantity: 1 },
    ],
    rules,
    zone,
  );
  assert.equal(q.productsTotalMwk, 22500);
  assert.equal(q.deliveryFeeMwk, 4000);
  assert.equal(q.grandTotalMwk, 26500);
  assert.deepEqual(q.vendors[0], { vendorId: 1, subtotalMwk: 20000, commissionRateBps: 1000, commissionMwk: 2000, netVendorMwk: 18000 });
  assert.equal(q.vendors[1].commissionMwk, 125);
});

test('vendor override beats category beats global', () => {
  assert.equal(resolveCommissionBps(rules, 2, 2), 500);
  assert.equal(resolveCommissionBps(rules, 9, 2), 1500);
  assert.equal(resolveCommissionBps(rules, 9, 1), 1000);
  assert.equal(resolveCommissionBps([], 9, 1), 1000);
});

test('future-dated rules do not apply yet; newest past rule wins', () => {
  const r: CommissionRule[] = [
    { scope: 'global', rateBps: 1000, effectiveFrom: past },
    { scope: 'global', rateBps: 1200, effectiveFrom: new Date('2026-06-01') },
    { scope: 'global', rateBps: 2000, effectiveFrom: new Date('2099-01-01') },
  ];
  assert.equal(resolveCommissionBps(r, 1, null, new Date('2026-07-01')), 1200);
  assert.equal(resolveCommissionBps(r, 1, null, new Date('2026-03-01')), 1000);
});

test('commission floors and commission + net always equals subtotal', () => {
  assert.equal(commissionMwk(999, 1000), 99);
  for (const sub of [1, 7, 333, 12345, 999999]) {
    for (const bps of [0, 1, 500, 1234, 10000]) {
      const c = commissionMwk(sub, bps);
      assert.ok(Number.isInteger(c) && c >= 0 && c <= sub);
    }
  }
});

test('single-vendor order pays only the base delivery fee', () => {
  const q = quoteOrder([{ vendorId: 1, categoryId: 1, unitPriceMwk: 500, quantity: 3 }], rules, zone);
  assert.equal(q.deliveryFeeMwk, 3000);
  assert.equal(q.grandTotalMwk, 4500);
});

test('rejects floats, zero quantity and empty carts', () => {
  assert.throws(() => quoteOrder([{ vendorId: 1, categoryId: 1, unitPriceMwk: 10.5, quantity: 1 }], rules, zone));
  assert.throws(() => quoteOrder([{ vendorId: 1, categoryId: 1, unitPriceMwk: 100, quantity: 0 }], rules, zone));
  assert.throws(() => quoteOrder([], rules, zone));
  assert.throws(() => commissionMwk(100, 10001));
});

test('formatMwk', () => {
  assert.equal(formatMwk(1250000), 'MWK 1,250,000');
});
