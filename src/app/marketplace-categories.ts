export const categoryTiles = [
  { slug: 'groceries', label: 'Groceries & Food', image: 'photo-1542838132-92c53300491e' },
  { slug: 'electronics', label: 'Electronics', image: 'photo-1498049794561-7780e7231661' },
  { slug: 'phones-accessories', label: 'Phones & Accessories', image: 'photo-1511707171634-5f897ff02aa9' },
  { slug: 'fashion', label: 'Fashion', image: 'photo-1483985988355-763728e1935b' },
  { slug: 'health-beauty', label: 'Beauty & Personal Care', image: 'photo-1596462502278-27bfdc403348' },
  { slug: 'home-living', label: 'Home & Living', image: 'photo-1616486338812-3dadae4b4ace' },
  { slug: 'shoes-bags', label: 'Shoes & Bags', image: 'photo-1542291026-7eec264c27ff' },
  { slug: 'books-stationery', label: 'Books & Stationery', image: 'photo-1455390582262-044c8588d7e2' },
  { slug: 'agriculture', label: 'Agriculture', image: 'photo-1500382017468-9049fed747ef' },
  { slug: 'health-wellness', label: 'Health & Wellness', image: 'photo-1505751172876-fa1923c5c528' },
  { slug: 'furniture', label: 'Furniture', image: 'photo-1555041469-a586c61ea9bc' },
  { slug: 'other-products', label: 'Other Products', image: 'photo-1494438639946-1ebd1d20bf85' },
];

export const marketplaceImageUrl = (photo: string, width: number) =>
  `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=${width}&q=80`;
