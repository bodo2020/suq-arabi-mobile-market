const digits = (value: number) => Number(value || 0).toLocaleString('ar-EG');

/**
 * Egyptian counting: "منتج واحد"، "منتجين"، "٣ منتجات"، "١٢ منتج".
 * `one` is the singular, `two` the dual, `few` the 3-10 plural.
 */
export function arabicCount(value: number, one: string, two: string, few: string): string {
  const count = Math.max(0, Math.round(Number(value) || 0));
  if (count === 1) return `${one} واحد`;
  if (count === 2) return two;
  return `${digits(count)} ${count >= 3 && count <= 10 ? few : one}`;
}

export const productsCount = (value: number) => arabicCount(value, 'منتج', 'منتجين', 'منتجات');
export const offersCount = (value: number) => arabicCount(value, 'عرض', 'عرضين', 'عروض');
