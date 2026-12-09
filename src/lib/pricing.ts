// Pure pricing logic. Mirrors the SQL in supabase/migrations/0003_functions.sql so the UI can
// preview totals; the database function remains the source of truth at order time.
// All money is integer MWK. Rates are integer basis points (100 bps = 1%).

export type Mwk = number;

export interface CartLine {
  vendorId: number;
  categoryId: number | null;
  unitPriceMwk: Mwk;
  quantity: number;
}

export interface CommissionRule {
  scope: 'global' | 'category' | 'vendor';
  categoryId?: number | null;
  vendorId?: number | null;
  rateBps: number;
  effectiveFrom: Date;
}

export interface Zone {
  deliveryFeeMwk: Mwk;
  extraPickupFeeMwk: Mwk;
}

export interface VendorSplit {
  vendorId: number;
  subtotalMwk: Mwk;
  commissionRateBps: number;
  commissionMwk: Mwk;
  netVendorMwk: Mwk;
}

export interface OrderQuote {
  vendors: VendorSplit[];
  productsTotalMwk: Mwk;
  deliveryFeeMwk: Mwk;
  grandTotalMwk: Mwk;
}

export const DEFAULT_COMMISSION_BPS = 1000;

function assertMoney(n: number, label: string): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`${label} must be a non-negative integer MWK amount`);
}

/** Vendor override > category rule > global > default. Latest effective rule not in the future wins. */
export function resolveCommissionBps(
  rules: CommissionRule[],
  vendorId: number,
  categoryId: number | null,
  now: Date = new Date(),
): number {
  const latest = (pred: (r: CommissionRule) => boolean): number | undefined =>
    rules
      .filter((r) => r.effectiveFrom <= now && pred(r))
      .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0]?.rateBps;
  return (
    latest((r) => r.scope === 'vendor' && r.vendorId === vendorId) ??
    latest((r) => r.scope === 'category' && categoryId !== null && r.categoryId === categoryId) ??
    latest((r) => r.scope === 'global') ??
    DEFAULT_COMMISSION_BPS
  );
}

/** Floor division: any sub-kwacha remainder stays with the vendor. */
export function commissionMwk(subtotalMwk: Mwk, rateBps: number): Mwk {
  assertMoney(subtotalMwk, 'subtotal');
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000) throw new Error('rateBps must be 0..10000');
  return Math.floor((subtotalMwk * rateBps) / 10000);
}

export function deliveryFeeMwk(zone: Zone, vendorCount: number): Mwk {
  assertMoney(zone.deliveryFeeMwk, 'delivery fee');
  assertMoney(zone.extraPickupFeeMwk, 'extra pickup fee');
  return zone.deliveryFeeMwk + zone.extraPickupFeeMwk * Math.max(vendorCount - 1, 0);
}

export function quoteOrder(lines: CartLine[], rules: CommissionRule[], zone: Zone, now: Date = new Date()): OrderQuote {
  if (lines.length === 0) throw new Error('cart is empty');
  const byVendor = new Map<number, CartLine[]>();
  for (const l of lines) {
    assertMoney(l.unitPriceMwk, 'unit price');
    if (!Number.isInteger(l.quantity) || l.quantity < 1) throw new Error('quantity must be a positive integer');
    byVendor.set(l.vendorId, [...(byVendor.get(l.vendorId) ?? []), l]);
  }
  const vendors: VendorSplit[] = [...byVendor.entries()]
    .sort(([a], [b]) => a - b)
    .map(([vendorId, vlines]) => {
      const subtotalMwk = vlines.reduce((s, l) => s + l.unitPriceMwk * l.quantity, 0);
      const rate = resolveCommissionBps(rules, vendorId, vlines[0].categoryId, now);
      const comm = commissionMwk(subtotalMwk, rate);
      return { vendorId, subtotalMwk, commissionRateBps: rate, commissionMwk: comm, netVendorMwk: subtotalMwk - comm };
    });
  const productsTotalMwk = vendors.reduce((s, v) => s + v.subtotalMwk, 0);
  const fee = deliveryFeeMwk(zone, vendors.length);
  return { vendors, productsTotalMwk, deliveryFeeMwk: fee, grandTotalMwk: productsTotalMwk + fee };
}

export function formatMwk(n: Mwk): string {
  return `MWK ${n.toLocaleString('en-US')}`;
}
