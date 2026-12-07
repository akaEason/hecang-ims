import { getDb, type DocStatus, type DocType, type ProductRow, type UserRow } from './db.js';
import type { Db } from './sql.js';
import { isIsoDate, nowStamp, round2 } from './util.js';

export interface Shortage {
  productId: number;
  name: string;
  code: string;
  unit: string;
  onHand: number;
  requested: number;
  shortfall: number;
}

export class StockError extends Error {
  shortages: Shortage[];
  constructor(shortages: Shortage[]) {
    super('insufficient_stock');
    this.shortages = shortages;
  }
}

export class InputError extends Error {
  fields: Record<string, string>;
  constructor(message: string, fields: Record<string, string> = {}) {
    super(message);
    this.fields = fields;
  }
}

export interface LineInput {
  productId: number;
  qty: number;
  unitPrice: number;
}

export interface DocInput {
  partner: string;
  docDate: string;
  note: string;
  lines: LineInput[];
  post: boolean;
}

interface ResolvedLine extends LineInput {
  product: ProductRow;
  amount: number;
}

async function resolveLines(d: Db, lines: LineInput[]): Promise<ResolvedLine[]> {
  if (!lines.length) throw new InputError('请至少添加一条商品明细', { lines: '请至少添加一条商品明细' });
  const out: ResolvedLine[] = [];
  for (const line of lines) {
    if (!Number.isInteger(line.qty) || line.qty <= 0) {
      throw new InputError('数量须为正整数', { qty: '数量须为正整数' });
    }
    if (!Number.isFinite(line.unitPrice) || line.unitPrice < 0) {
      throw new InputError('单价不能为负数', { price: '单价不能为负数' });
    }
    const product = await d.prepare<ProductRow>('SELECT * FROM products WHERE id = ?').get(line.productId);
    if (!product) throw new InputError('商品不存在或已删除');
    out.push({ ...line, unitPrice: round2(line.unitPrice), product, amount: round2(line.qty * line.unitPrice) });
  }
  return out;
}

function salesShortages(lines: ResolvedLine[]): Shortage[] {
  const grouped = new Map<number, { product: ProductRow; requested: number }>();
  for (const line of lines) {
    const prev = grouped.get(line.productId);
    if (prev) prev.requested += line.qty;
    else grouped.set(line.productId, { product: line.product, requested: line.qty });
  }
  const shortages: Shortage[] = [];
  for (const { product, requested } of grouped.values()) {
    if (requested > product.qty_on_hand) {
      shortages.push({
        productId: product.id,
        name: product.name,
        code: product.code,
        unit: product.unit,
        onHand: product.qty_on_hand,
        requested,
        shortfall: requested - product.qty_on_hand,
      });
    }
  }
  return shortages;
}

async function nextDocNo(d: Db, type: DocType, docDate: string): Promise<string> {
  const prefix = `${type === 'purchase' ? 'CG' : 'XS'}${docDate.replace(/-/g, '')}`;
  const row = await d.prepare<{ doc_no: string }>('SELECT doc_no FROM documents WHERE doc_no LIKE ? ORDER BY doc_no DESC LIMIT 1').get(`${prefix}%`);
  const seq = row ? Number(row.doc_no.slice(prefix.length)) + 1 : 1;
  return prefix + String(seq).padStart(3, '0');
}

async function insertLines(d: Db, documentId: number, lines: ResolvedLine[]): Promise<void> {
  const stmt = d.prepare(`INSERT INTO document_lines
    (document_id, line_no, product_id, product_code, product_name, spec, unit, qty, unit_price, amount, qty_before, qty_after)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`);
  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i]!;
    await stmt.run(documentId, i + 1, ln.product.id, ln.product.code, ln.product.name, ln.product.spec, ln.product.unit, ln.qty, ln.unitPrice, ln.amount);
  }
}

export async function writeAudit(d: Db, user: UserRow, type: string, summary: string, ip: string, at = nowStamp()): Promise<void> {
  await d.prepare(`INSERT INTO audit_logs (occurred_at, operator_name, operator_role, action_type, summary, ip, user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(at, user.name, user.role === 'admin' ? '管理员' : '业务员', type, summary, ip, user.id);
}

/** 必须在已开启的事务内调用。销售不足或乐观锁冲突时抛出 StockError，由外层整单回滚。 */
export async function applyPost(d: Db, documentId: number, user: UserRow, ip: string): Promise<void> {
  const doc = await d.prepare<{
    id: number; doc_no: string; doc_type: DocType; status: DocStatus; handler_name: string;
  }>('SELECT * FROM documents WHERE id = ?').get(documentId);
  if (!doc) throw new InputError('单据不存在');
  if (doc.status !== 'draft') throw new InputError('只有草稿可以过账');
  const dbLines = await d.prepare<{
    id: number; product_id: number; qty: number; product_code: string; product_name: string; unit: string;
  }>('SELECT * FROM document_lines WHERE document_id = ? ORDER BY line_no').all(documentId);
  if (!dbLines.length) throw new InputError('请至少添加一条商品明细');

  const products = new Map<number, ProductRow>();
  for (const line of dbLines) {
    if (!products.has(line.product_id)) {
      const p = await d.prepare<ProductRow>('SELECT * FROM products WHERE id = ?').get(line.product_id);
      if (!p) throw new InputError(`商品不存在：${line.product_name}`);
      products.set(line.product_id, p);
    }
  }
  if (doc.doc_type === 'sales') {
    const resolved: ResolvedLine[] = dbLines.map((line) => ({
      productId: line.product_id,
      qty: line.qty,
      unitPrice: 0,
      amount: 0,
      product: products.get(line.product_id)!,
    }));
    const shortages = salesShortages(resolved);
    if (shortages.length) throw new StockError(shortages);
  }

  const running = new Map<number, number>();
  const at = nowStamp();
  const upd = d.prepare('UPDATE products SET qty_on_hand = ?, updated_at = ? WHERE id = ? AND qty_on_hand = ?');
  const updLine = d.prepare('UPDATE document_lines SET qty_before = ?, qty_after = ? WHERE id = ?');
  const insLed = d.prepare(`INSERT INTO stock_ledger
    (occurred_at, doc_type, doc_no, document_id, product_id, product_name, product_code, delta, qty_before, qty_after, operator_name)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  for (const line of dbLines) {
    const product = products.get(line.product_id)!;
    const before = running.has(line.product_id) ? running.get(line.product_id)! : product.qty_on_hand;
    const delta = doc.doc_type === 'purchase' ? line.qty : -line.qty;
    const after = before + delta;
    if (after < 0) {
      throw new StockError([{
        productId: product.id,
        name: product.name,
        code: product.code,
        unit: product.unit,
        onHand: product.qty_on_hand,
        requested: line.qty,
        shortfall: line.qty - product.qty_on_hand,
      }]);
    }
    const changed = await upd.run(after, at, product.id, before);
    if (changed.changes !== 1) {
      throw new StockError([{
        productId: product.id,
        name: product.name,
        code: product.code,
        unit: product.unit,
        onHand: before,
        requested: line.qty,
        shortfall: Math.max(line.qty - before, 0),
      }]);
    }
    running.set(line.product_id, after);
    await updLine.run(before, after, line.id);
    await insLed.run(at, doc.doc_type, doc.doc_no, doc.id, product.id, product.name, product.code, delta, before, after, doc.handler_name);
  }

  await d.prepare(`UPDATE documents SET status = 'posted', posted_at = ? WHERE id = ? AND status = 'draft'`).run(at, documentId);
  const label = doc.doc_type === 'purchase' ? '采购入库单' : '销售出库单';
  await writeAudit(d, user, '单据过账', `${label} ${doc.doc_no} 过账成功`, ip, at);
}

function normalizeInput(input: DocInput, type: DocType): { partner: string; docDate: string; note: string; lines: LineInput[] } {
  const partner = input.partner.trim();
  const fields: Record<string, string> = {};
  if (!partner) fields.partner = type === 'purchase' ? '请填写供应商' : '请填写客户';
  if (!isIsoDate(input.docDate)) fields.docDate = type === 'purchase' ? '请填写入库日期' : '请填写出库日期';
  if (Object.keys(fields).length) {
    throw new InputError(`请修正以下问题后再保存：${Object.values(fields).join('；')}`, fields);
  }
  return { partner, docDate: input.docDate, note: input.note.trim(), lines: input.lines };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505';
}

export async function createDocument(type: DocType, input: DocInput, user: UserRow, ip: string): Promise<number> {
  const d = getDb();
  // 两笔同时开单可能抢到同一个单号。单号冲突只重试这一步；库存不足仍是 409，不会因为重试而超卖。
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await insertDocument(d, type, input, user, ip);
    } catch (err) {
      if (attempt < 4 && isUniqueViolation(err)) continue;
      throw err;
    }
  }
  throw new InputError('单号冲突，请重试');
}

async function insertDocument(d: Db, type: DocType, input: DocInput, user: UserRow, ip: string): Promise<number> {
  return d.transaction(async () => {
    const norm = normalizeInput(input, type);
    const lines = await resolveLines(d, norm.lines);
    if (type === 'sales' && input.post) {
      const shortages = salesShortages(lines);
      if (shortages.length) throw new StockError(shortages);
    }
    const docNo = await nextDocNo(d, type, norm.docDate);
    const now = nowStamp();
    const totalQty = lines.reduce((s, ln) => s + ln.qty, 0);
    const totalAmount = round2(lines.reduce((s, ln) => s + ln.amount, 0));
    const info = await d.prepare(`INSERT INTO documents
      (doc_no, doc_type, partner, doc_date, handler_name, handler_user_id, note, status, posted_at, item_count, total_qty, total_amount, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', NULL, ?, ?, ?, ?, ?)
      RETURNING id`).run(
      docNo, type, norm.partner, norm.docDate, user.name, user.id, norm.note,
      lines.length, totalQty, totalAmount, now, user.id,
    );
    const id = Number(info.lastInsertRowid);
    await insertLines(d, id, lines);
    if (input.post) await applyPost(d, id, user, ip);
    return id;
  });
}

export async function updateDraft(id: number, type: DocType, input: DocInput, user: UserRow, ip: string): Promise<void> {
  const d = getDb();
  await d.transaction(async () => {
    const doc = await d.prepare<{ id: number; status: DocStatus }>('SELECT * FROM documents WHERE id = ? AND doc_type = ?').get(id, type);
    if (!doc) throw new InputError('单据不存在');
    if (doc.status !== 'draft') throw new InputError('已过账单据不能修改');
    const norm = normalizeInput(input, type);
    const lines = await resolveLines(d, norm.lines);
    if (type === 'sales' && input.post) {
      const shortages = salesShortages(lines);
      if (shortages.length) throw new StockError(shortages);
    }
    const totalQty = lines.reduce((s, ln) => s + ln.qty, 0);
    const totalAmount = round2(lines.reduce((s, ln) => s + ln.amount, 0));
    await d.prepare(`UPDATE documents SET partner = ?, doc_date = ?, note = ?, item_count = ?, total_qty = ?, total_amount = ? WHERE id = ?`).run(
      norm.partner, norm.docDate, norm.note, lines.length, totalQty, totalAmount, id,
    );
    await d.prepare('DELETE FROM document_lines WHERE document_id = ?').run(id);
    await insertLines(d, id, lines);
    if (input.post) await applyPost(d, id, user, ip);
  });
}

export async function postDraft(id: number, type: DocType, user: UserRow, ip: string): Promise<void> {
  const d = getDb();
  await d.transaction(async () => {
    const doc = await d.prepare<{ id: number; doc_type: DocType; status: DocStatus }>('SELECT id, doc_type, status FROM documents WHERE id = ?').get(id);
    if (!doc || doc.doc_type !== type) throw new InputError('单据不存在');
    await applyPost(d, id, user, ip);
  });
}
