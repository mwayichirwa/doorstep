'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { formatMwk } from '@/lib/pricing';

type PaymentMethodId =
  | 'cod'
  | 'airtel_money'
  | 'tnm_mpamba'
  | 'nbm'
  | 'nbs'
  | 'fdh'
  | 'standard'
  | 'ecobank'
  | 'centenary'
  | 'other_bank';

type PaymentMethod = {
  id: PaymentMethodId;
  label: string;
  mark: string;
  style: string;
  detail: string;
};

const paymentMethodGroups: { label: string; methods: PaymentMethod[] }[] = [
  {
    label: 'Cash',
    methods: [
      { id: 'cod', label: 'Cash on delivery', mark: 'COD', style: 'cod', detail: 'Practice only · no payment taken' },
    ],
  },
  {
    label: 'Mobile money',
    methods: [
      { id: 'airtel_money', label: 'Airtel Money', mark: 'A', style: 'airtel', detail: 'Simulated · no payment taken' },
      { id: 'tnm_mpamba', label: 'TNM Mpamba', mark: 'MP', style: 'mpamba', detail: 'Simulated · no payment taken' },
    ],
  },
  {
    label: 'Bank transfer',
    methods: [
      { id: 'nbm', label: 'National Bank of Malawi', mark: 'NBM', style: 'nbm', detail: 'Practice only · no transfer made' },
      { id: 'nbs', label: 'NBS Bank', mark: 'NBS', style: 'nbs', detail: 'Practice only · no transfer made' },
      { id: 'fdh', label: 'FDH Bank', mark: 'FDH', style: 'fdh', detail: 'Practice only · no transfer made' },
      { id: 'standard', label: 'Standard Bank Malawi', mark: 'SB', style: 'standard', detail: 'Practice only · no transfer made' },
      { id: 'ecobank', label: 'Ecobank Malawi', mark: 'ECO', style: 'ecobank', detail: 'Practice only · no transfer made' },
      { id: 'centenary', label: 'Centenary Bank', mark: 'CB', style: 'centenary', detail: 'Practice only · no transfer made' },
      { id: 'other_bank', label: 'Other local bank', mark: 'BANK', style: 'other-bank', detail: 'Practice only · no transfer made' },
    ],
  },
];

const paymentMethods = paymentMethodGroups.flatMap((group) => group.methods);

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
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('cod');
  const [completed, setCompleted] = useState(false);
  const cartHref = `/cart?preview=${productSlug}&previewQty=${quantity}&deliveryArea=${areaId}`;
  const selectedMethod = paymentMethods.find((method) => method.id === paymentMethod) ?? paymentMethods[0];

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
          <span>Selected payment method: {selectedMethod.label} · practice only.</span>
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
            <p className="demo-payment-help">Choose a practice option. No payment or bank transfer will be made.</p>
            <details className="demo-payment-dropdown">
              <summary className="demo-payment-summary" aria-label={`Selected payment method: ${selectedMethod.label}. Open payment methods`}>
                <span className={`demo-payment-icon demo-payment-icon--${selectedMethod.style}`} aria-hidden="true">{selectedMethod.mark}</span>
                <span className="demo-payment-summary-text">
                  <strong>{selectedMethod.label}</strong>
                  <small>{selectedMethod.detail}</small>
                </span>
                <svg className="demo-payment-chevron" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </summary>
              <div className="demo-payment-menu" aria-label="Available practice payment methods">
                {paymentMethodGroups.map((group) => (
                  <div className="demo-payment-group" key={group.label}>
                    <strong>{group.label}</strong>
                    {group.methods.map((method) => (
                      <button
                        type="button"
                        className="demo-payment-option"
                        key={method.id}
                        aria-pressed={paymentMethod === method.id}
                        onClick={(event) => {
                          setPaymentMethod(method.id);
                          event.currentTarget.closest('details')?.removeAttribute('open');
                        }}
                      >
                        <span className={`demo-payment-icon demo-payment-icon--${method.style}`} aria-hidden="true">{method.mark}</span>
                        <span className="demo-payment-option-text">
                          <strong>{method.label}</strong>
                          <small>{method.detail}</small>
                        </span>
                        {paymentMethod === method.id && (
                          <svg className="demo-payment-check" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m5 12 4 4L19 6" />
                          </svg>
                        )}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </details>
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
