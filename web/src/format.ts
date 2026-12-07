export const SYSTEM_TODAY = '2026-12-07';
export const SYSTEM_TODAY_LABEL = '2026-12-07（周一）';
export const WEEK_FROM = '2026-12-01';

export function money(n: number): string {
  const neg = n < 0;
  const [a, b] = Math.abs(n).toFixed(2).split('.');
  return `${neg ? '-' : ''}¥${a.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${b}`;
}

export function price(n: number): string {
  return Number(n).toFixed(2);
}

export function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

export function minute(s?: string | null): string {
  return s ? s.slice(0, 16) : '';
}

export function clock(s?: string | null): string {
  return s ? s.slice(5, 16) : '';
}

export function md(s?: string | null): string {
  return s ? s.slice(5) : '';
}

export function qtyColor(level: string): string | undefined {
  if (level === 'severe') return 'var(--danger)';
  if (level === 'low') return 'var(--warn)';
  return undefined;
}
