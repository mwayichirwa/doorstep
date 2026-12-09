export default function Loading() {
  return (
    <div className="storefront-loading" role="status" aria-label="Loading DOORSTEP">
      <span className="loading-skeleton loading-hero" />
      <span className="loading-skeleton loading-heading" />
      <div className="loading-card-grid">
        {Array.from({ length: 4 }, (_, index) => <span className="loading-skeleton loading-card" key={index} />)}
      </div>
      <span className="visually-hidden">Loading marketplace…</span>
    </div>
  );
}
