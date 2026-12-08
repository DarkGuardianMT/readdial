/**
 * Dollar amounts without the "$". Requests often cost a fraction of a cent,
 * so small amounts keep more decimals instead of showing as 0.00.
 */
export function formatUsd(value: number): string {
  if (value === 0) return '0.00';
  if (value < 0.01) return value.toFixed(6).replace(/0+$/, '');
  if (value < 1) return value.toFixed(4).replace(/0{1,2}$/, '');
  return value.toFixed(2);
}
