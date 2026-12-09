export function normalizeMalawiContactPhone(input: string): string | null {
  const phone = input.trim().replace(/[()\s-]/g, '');
  if (!phone) return null;
  if (/^0\d{9}$/.test(phone)) return `+265${phone.slice(1)}`;
  if (/^265\d{9}$/.test(phone)) return `+${phone}`;
  if (/^\+265\d{9}$/.test(phone)) return phone;
  return null;
}
