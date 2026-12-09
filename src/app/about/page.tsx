import Link from 'next/link';

const sections = [
  {
    id: 'about-us',
    title: 'About Us',
    body: 'DOORSTEP is a marketplace for discovering products from local sellers across Malawi. Only approved vendors and active product listings are shown publicly.',
  },
  {
    id: 'contact-us',
    title: 'Contact Us',
    body: 'For questions about an order, sign in and open My Orders to check its current status and details. DOORSTEP does not currently publish a separate support phone number or email address.',
  },
  {
    id: 'help-centre',
    title: 'Help Centre',
    body: 'Product availability depends on the seller’s current stock. Delivery is offered only for addresses covered by an active delivery zone; confirm your address and delivery options during checkout.',
  },
  {
    id: 'returns',
    title: 'Returns and Refunds',
    body: 'The current marketplace does not provide a self-service return or refund workflow. Review your order details before checkout and retain your order reference if you need assistance.',
  },
  {
    id: 'privacy-policy',
    title: 'Privacy Policy',
    body: 'DOORSTEP uses account details to provide marketplace features. Depending on your use of the service, account profile, saved products, cart contents, delivery details and order records are stored to support those features.',
  },
  {
    id: 'terms',
    title: 'Terms and Conditions',
    body: 'Product listings and prices are provided by marketplace sellers and may change. Orders are subject to product availability, seller approval and delivery coverage in an active zone. Prices are displayed in Malawian Kwacha.',
  },
];

export default function AboutPage() {
  return (
    <article className="info-page">
      <header>
        <p className="eyebrow">Good things, closer to home</p>
        <h1>DOORSTEP Information</h1>
        <p>Marketplace information and helpful links for customers across Malawi.</p>
      </header>
      <nav className="info-toc" aria-label="Information sections">
        {sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
      </nav>
      <div className="info-sections">
        {sections.map((section) => (
          <section id={section.id} key={section.id}>
            <h2>{section.title}</h2>
            <p>{section.body}</p>
            {section.id === 'contact-us' && <Link href="/orders">Go to My Orders <span aria-hidden="true">→</span></Link>}
            {section.id === 'help-centre' && <Link href="/#categories">Browse product categories <span aria-hidden="true">→</span></Link>}
          </section>
        ))}
      </div>
    </article>
  );
}
