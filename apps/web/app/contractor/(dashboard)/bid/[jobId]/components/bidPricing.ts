import type { LineItem } from './bidSubmissionTypes';

export const money = (value: number) =>
  '£' +
  value.toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
export const pricePattern = /^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/;
export const newLine = (id: string): LineItem => ({
  id,
  description: '',
  type: 'labor',
  quantity: 1,
  unitPrice: Number.NaN,
  total: 0,
});

export function linePence(item: LineItem) {
  if (!Number.isFinite(item.unitPrice)) return 0;
  return Math.round(Math.round(item.unitPrice * 100) * item.quantity);
}

export function validLine(item: LineItem) {
  return (
    !!item.description.trim() &&
    item.quantity > 0 &&
    Number.isFinite(item.quantity) &&
    pricePattern.test(String(item.unitPrice)) &&
    Number.isSafeInteger(linePence(item))
  );
}

// Only one mode contributes to the submitted bid. Keep both drafts intact.
export function calculateBid(amount: string, rate: string, items?: LineItem[]) {
  const validRate = pricePattern.test(rate) && Number(rate) <= 100;
  const taxRate = validRate ? Number(rate) : 0;
  const pence = items
    ? items.reduce((sum, item) => sum + linePence(item), 0)
    : pricePattern.test(amount)
      ? Math.round(Number(amount) * 100)
      : 0;
  const vat = Math.round((pence * Math.round(taxRate * 100)) / 10000);
  const validPrice =
    pence > 0 &&
    Number.isSafeInteger(pence + vat) &&
    (!items || items.every(validLine));
  return {
    validRate,
    validPrice,
    subtotal: pence / 100,
    taxRate,
    taxAmount: vat / 100,
    totalAmount: (pence + vat) / 100,
  };
}
