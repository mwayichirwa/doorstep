'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { formatMwk } from '@/lib/pricing';

export default function DemoCheckoutForm({
  productSlug,
  productName,
  quantity,
  unitPriceMwk,
  areaId,
  areaName,
  deliveryFeeMwk,
  productsTotalMwk,
  totalMwk,
}: {
  productSlug: string;
  productName: string;
  quantity: number;
  unitPriceMwk: number;
  areaId: string;
  areaName: string;
  deliveryFeeMwk: number;
  productsTotalMwk: number;
  totalMwk: number;
}) {
  const [paymentMethod, setPaymentMethod] = useState('cod');
  const [completed, setCompleted] = useState(false);
  const cartHref = `/cart?preview=${productSlug}&previewQty=${quantity}&deliveryArea=${areaId}`;

  function completePracticeCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCompleted(true);
  }

  return (
    <div className="cart-page demo-checkout-page">
      <header className="cart-page-heading">
        <div><p className="eyebrow">Practice mode · no real order</p><h1>Checkout</h1></div>
        <Link className="section-link" href={cartHref}>Back to cart</Link>
      </header>
      {completed ? (
        <section className="market-empty demo-checkout-complete" role="status">
          <strong>Practice checkout complete.</strong>
          <span>No order was created and no payment was taken. Your entered details were not saved.</span>
          <span>Selected payment method: {paymentMethod === 'cod' ? 'Cash on delivery' : 'Mobile money simulation'}.</span>
          <p>Practice total: {formatMwk(totalMwk)}</p>
          <Link className="market-hero-cta" href={cartHref}>Practice again</Link>
        </section>
      ) : (
        <form className="demo-checkout-form" autoComplete="off" onSubmit={completePracticeCheckout}>
          <p className="storefront-alert" role="status">
            This is a safe practice checkout. Do not enter real payment details; nothing is sent to Doorstep or saved.
          </p>
          <section className="checkout-address-card">
            <h2>Delivery details</h2>
            <p>Practice destination: <strong>{areaName}</strong></p>
            <label>Recipient name<input type="text" placeholder="Practice name" required /></label>
            <label>Phone number<input type="tel" placeholder="Practice phone number" required /></label>
            <label>Street, area or landmark<input type="text" placeholder="Practice delivery address" required /></label>
          </section>
          <section className="checkout-address-card">
            <h2>Payment method</h2>
            <label className="demo-payment-option">
              <input type="radio" name="practice-payment" value="cod" checked={paymentMethod === 'cod'} onChange={() => setPaymentMethod('cod')} />
              Cash on delivery · practice only
            </label>
            <label className="demo-payment-option">
              <input type="radio" name="practice-payment" value="mobile-money" checked={paymentMethod === 'mobile-money'} onChange={() => setPaymentMethod('mobile-money')} />
              Mobile money · simulated, no payment
            </label>
          </section>
          <section className="cart-total-card" aria-label="Practice order summary">
            <h2>Order summary</h2>
            <p><span>{productName} · {formatMwk(unitPriceMwk)} × {quantity}</span><strong>{formatMwk(productsTotalMwk)}</strong></p>
            <p><span>Doorstep delivery · {areaName}</span><strong>{formatMwk(deliveryFeeMwk)}</strong></p>
            <p className="cart-grand-total"><span>Estimated total</span><strong>{formatMwk(totalMwk)}</strong></p>
            <p className="cart-delivery-note">Sample rate only: MWK 3,000 for this seeded one-seller practice zone. Live rates and availability may differ.</p>
            <button type="submit" className="cart-checkout-button">Complete practice checkout · {formatMwk(totalMwk)}</button>
          </section>
        </form>
      )}
    </div>
  );
}
