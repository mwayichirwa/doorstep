import { redirect } from 'next/navigation';

export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ zone?: string }>;
}) {
  const { zone } = await searchParams;
  redirect(zone ? `/?zone=${encodeURIComponent(zone)}#categories` : '/#categories');
}
