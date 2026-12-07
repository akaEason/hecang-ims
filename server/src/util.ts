import type { FastifyRequest } from 'fastify';

/** 系统「今日」冻结为 2026-12-07，不使用服务器真实日期。 */
export const SYSTEM_TODAY = '2026-12-07';
export const SYSTEM_TODAY_LABEL = '2026-12-07（周一）';
export const WEEK_FROM = '2026-12-01';

export function stockLevel(qty: number, safety: number): 'severe' | 'low' | 'ok' {
  if (qty >= safety) return 'ok';
  if ((safety - qty) * 2 >= safety) return 'severe';
  return 'low';
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function nowStamp(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`;
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function clientIp(req: FastifyRequest): string {
  const xf = req.headers['x-forwarded-for'];
  if (typeof xf === 'string' && xf.trim()) return xf.split(',')[0]!.trim();
  return req.ip || '127.0.0.1';
}

export function maskPhone(input: string): string {
  const s = input.trim();
  if (!s) return '';
  if (s.includes('*')) return s;
  if (/^\d{11}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
  return s;
}

export function like(q: string): string {
  return `%${q.replace(/[%_]/g, '')}%`;
}
