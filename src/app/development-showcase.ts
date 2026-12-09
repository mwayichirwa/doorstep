export const developmentShowcaseProducts = [
  {
    slug: 'market-fresh-produce-box',
    name: 'Market-Fresh Produce Box',
    category: 'Groceries & Food',
    samplePriceMwk: 18500,
    image: 'photo-1542838132-92c53300491e',
  },
  {
    slug: 'studio-wireless-headphones',
    name: 'Studio Wireless Headphones',
    category: 'Electronics',
    samplePriceMwk: 78500,
    image: 'photo-1505740420928-5e560c06d30e',
  },
  {
    slug: 'beauty-essentials-set',
    name: 'Beauty Essentials Set',
    category: 'Beauty & Personal Care',
    samplePriceMwk: 32500,
    image: 'photo-1596462502278-27bfdc403348',
  },
  {
    slug: 'modern-accent-sofa',
    name: 'Modern Accent Sofa',
    category: 'Home & Living',
    samplePriceMwk: 495000,
    image: 'photo-1555041469-a586c61ea9bc',
  },
] as const;

export const developmentDeliveryAreas = [
  { id: 'lilongwe', name: 'Lilongwe City', zone: 'Lilongwe', feeMwk: 3000 },
  { id: 'blantyre', name: 'Blantyre City', zone: 'Blantyre', feeMwk: 3000 },
  { id: 'zomba', name: 'Zomba City', zone: null, feeMwk: null },
] as const;
