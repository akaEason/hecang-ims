import type { FastifyInstance, FastifyReply } from 'fastify';
import ExcelJS from 'exceljs';
import { authenticate, currentUser, publicUser, requireAdmin } from './auth.js';
import type { DocumentRow, LineRow, ProductRow, UserRow } from './db.js';
import { getDb } from './db.js';
import { hashPassword, verifyPassword } from './password.js';
import { InputError, StockError, createDocument, postDraft, updateDraft, writeAudit, type DocInput } from './posting.js';
import { SYSTEM_TODAY, SYSTEM_TODAY_LABEL, clientIp, isIsoDate, like, maskPhone, nowStamp, round2, stockLevel } from './util.js';

const auth = { preHandler: authenticate };
const admin = { preHandler: [authenticate, requireAdmin] };

function sendKnown(reply: FastifyReply, err: unknown): boolean {
  if (err instanceof StockError) {
    reply.code(409).send({ error: 'insufficient_stock', message: '库存不足，无法过账', lines: err.shortages });
    return true;
  }
  if (err instanceof InputError) {
    reply.code(400).send({ error: 'validation', message: err.message, fields: err.fields });
    return true;
  }
  return false;
}

function mapProduct(p: ProductRow) {
  const level = stockLevel(p.qty_on_hand, p.safety_stock);
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    spec: p.spec,
    unit: p.unit,
    category: p.category,
    purchasePrice: p.purchase_price,
    salePrice: p.sale_price,
    safetyStock: p.safety_stock,
    qtyOnHand: p.qty_on_hand,
    status: p.status,
    statusLabel: p.status === 'active' ? '启用' : '停用',
    level,
    gap: p.qty_on_hand - p.safety_stock,
  };
}

function cmpLevel(a: ReturnType<typeof mapProduct>, b: ReturnType<typeof mapProduct>): number {
  const rank = { severe: 0, low: 1, ok: 2 };
  if (rank[a.level] !== rank[b.level]) return rank[a.level] - rank[b.level];
  if (a.gap !== b.gap) return a.gap - b.gap;
  return a.code.localeCompare(b.code, 'en');
}

function mapDoc(doc: DocumentRow) {
  return {
    id: doc.id,
    docNo: doc.doc_no,
    docType: doc.doc_type,
    partner: doc.partner,
    docDate: doc.doc_date,
    handlerName: doc.handler_name,
    note: doc.note,
    status: doc.status,
    statusLabel: doc.status === 'posted' ? '已过账' : '草稿',
    postedAt: doc.posted_at,
    itemCount: doc.item_count,
    totalQty: doc.total_qty,
    totalAmount: doc.total_amount,
  };
}

function readDocInput(body: Record<string, unknown>): DocInput {
  const raw = Array.isArray(body.lines) ? body.lines : [];
  return {
    partner: String(body.partner ?? ''),
    docDate: String(body.docDate ?? ''),
    note: String(body.note ?? ''),
    post: Boolean(body.post),
    lines: raw.map((ln) => {
      const row = ln as Record<string, unknown>;
      return { productId: Number(row.productId), qty: Number(row.qty), unitPrice: Number(row.unitPrice) };
    }),
  };
}

interface ProductFields {
  name: string;
  code: string;
  spec: string;
  unit: string;
  category: string;
  purchasePrice: number;
  salePrice: number;
  safetyStock: number;
  status: 'active' | 'disabled';
}

async function parseProduct(body: Record<string, unknown>, selfId?: number): Promise<ProductFields> {
  const issues: string[] = [];
  const fields: Record<string, string> = {};
  const name = String(body.name ?? '').trim();
  const code = String(body.code ?? '').trim();
  const spec = String(body.spec ?? '').trim();
  const unit = String(body.unit ?? '').trim();
  const category = String(body.category ?? '').trim();
  if (!name) {
    issues.push('商品名称不能为空');
    fields.name = '请填写商品名称';
  }
  if (!code) {
    issues.push('商品编码不能为空');
    fields.code = '请填写商品编码';
  }
  if (!unit) {
    issues.push('请选择单位');
    fields.unit = '请选择单位';
  }
  const purchase = parsePrice(body.purchasePrice);
  const sale = parsePrice(body.salePrice);
  if (purchase == null) {
    issues.push('采购价不能为空');
    fields.purchasePrice = '请填写采购价';
  } else if (purchase < 0) {
    issues.push('采购价不能为负数');
    fields.purchasePrice = '采购价不能为负数';
  }
  if (sale == null) {
    issues.push('销售价不能为空');
    fields.salePrice = '请填写销售价';
  } else if (sale < 0) {
    issues.push('销售价不能为负数');
    fields.salePrice = '销售价不能为负数';
  }
  if (purchase != null && sale != null && purchase >= 0 && sale >= 0 && sale <= purchase) {
    issues.push('销售价须大于采购价');
    fields.salePrice = `销售价须大于采购价（当前采购价 ${purchase.toFixed(2)}）`;
  }
  const safety = parseSafety(body.safetyStock);
  if (safety == null) {
    issues.push('安全库存须为非负整数');
    fields.safetyStock = '安全库存须为 ≥ 0 的整数';
  }
  const status = normalizeStatus(body.status);
  if (!status) {
    issues.push('状态不正确');
    fields.status = '请选择状态';
  }
  if (code) {
    const dup = await getDb().prepare('SELECT id FROM products WHERE code = ? AND id != ?').get(code, selfId ?? 0) as { id: number } | undefined;
    if (dup) {
      issues.push('商品编码已存在');
      fields.code = '商品编码已存在';
    }
  }
  if (issues.length || purchase == null || sale == null || safety == null || !status) {
    throw new InputError(`请修正以下问题后再保存：${issues.join('；')}。`, fields);
  }
  return { name, code, spec, unit, category, purchasePrice: purchase, salePrice: sale, safetyStock: safety, status };
}

function parsePrice(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return round2(v);
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v.trim()))) return round2(Number(v.trim()));
  return null;
}

function parseSafety(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
  if (typeof v === 'string' && /^(0|[1-9]\d*)$/.test(v.trim())) return Number(v.trim());
  return null;
}

function normalizeStatus(v: unknown): 'active' | 'disabled' | null {
  const s = String(v ?? '').trim();
  if (s === 'active' || s === '启用') return 'active';
  if (s === 'disabled' || s === '停用') return 'disabled';
  return null;
}

function paging(q: Record<string, unknown>) {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(200, Math.max(1, Number(q.pageSize) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function registerRoutes(app: FastifyInstance): void {
  app.get('/api/health', async () => ({ ok: true, today: SYSTEM_TODAY }));

  app.post('/api/auth/login', async (req, reply) => {
    const body = (req.body ?? {}) as { username?: string; password?: string };
    const username = String(body.username ?? '').trim();
    const password = String(body.password ?? '');
    if (!username || !password) {
      return reply.code(400).send({ error: 'validation', message: '请填写账号和密码' });
    }
    const user = await getDb().prepare('SELECT * FROM users WHERE username = ?').get(username) as UserRow | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ error: 'invalid', message: '账号或密码不正确' });
    }
    if (user.status !== 'active') {
      return reply.code(403).send({ error: 'disabled', message: '该账号已停用，无法登录。已产生的单据与日志仍保留。' });
    }
    const at = nowStamp();
    const ip = clientIp(req);
    const d = getDb();
    await d.transaction(async () => {
      await d.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(at, user.id);
      await writeAudit(d, user, '登录', '登录成功', ip, at);
    });
    const token = await reply.jwtSign({ uid: user.id }, { expiresIn: '12h' });
    const fresh = await d.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
    return { token, user: publicUser(fresh) };
  });

  app.get('/api/auth/me', auth, async (req) => ({ user: publicUser(currentUser(req)) }));

  app.get('/api/dashboard', auth, async () => {
    const d = getDb();
    const products = (await d.prepare('SELECT * FROM products').all() as ProductRow[]).map(mapProduct);
    const low = products.filter((p) => p.level !== 'ok').sort(cmpLevel);
    const activeProducts = products.filter((p) => p.status === 'active').length;
    const sumDay = async (type: string) => (await d.prepare(
      `SELECT COUNT(*) AS docs, COALESCE(SUM(total_qty),0) AS qty, COALESCE(SUM(total_amount),0) AS amount
       FROM documents WHERE doc_type = ? AND status = 'posted' AND doc_date = ?`,
    ).get(type, SYSTEM_TODAY)) as { docs: number; qty: number; amount: number };
    const unitOf = async (type: string) => {
      const rows = (await d.prepare(
        `SELECT dl.unit AS unit FROM document_lines dl
         JOIN documents doc ON doc.id = dl.document_id
         WHERE doc.doc_type = ? AND doc.status = 'posted' AND doc.doc_date = ?`,
      ).all(type, SYSTEM_TODAY)) as { unit: string }[];
      if (!rows.length) return '箱';
      return rows.every((r) => r.unit === rows[0]!.unit) ? rows[0]!.unit : '件';
    };
    const inbound = await sumDay('purchase');
    const outbound = await sumDay('sales');
    const recent = (await d.prepare(
      `SELECT * FROM documents WHERE status = 'posted' ORDER BY posted_at DESC, id DESC LIMIT 5`,
    ).all() as DocumentRow[]).map(mapDoc);
    return {
      today: SYSTEM_TODAY,
      todayLabel: SYSTEM_TODAY_LABEL,
      merchant: '青禾商行',
      alertCount: low.length,
      alertNames: low.map((p) => p.name),
      inbound: { docs: inbound.docs, qty: inbound.qty, amount: inbound.amount, unit: await unitOf('purchase') },
      outbound: { docs: outbound.docs, qty: outbound.qty, amount: outbound.amount, unit: await unitOf('sales') },
      activeProducts,
      totalProducts: products.length,
      lowStock: low,
      recent,
    };
  });

  app.get('/api/products', auth, async (req) => {
    const q = req.query as Record<string, unknown>;
    const { page, pageSize, offset } = paging(q);
    const where: string[] = [];
    const args: unknown[] = [];
    const keyword = String(q.q ?? '').trim();
    if (keyword) {
      where.push('(name LIKE ? OR code LIKE ?)');
      args.push(like(keyword), like(keyword));
    }
    const category = String(q.category ?? '').trim();
    if (category && category !== 'all') {
      where.push('category = ?');
      args.push(category);
    }
    const status = String(q.status ?? '').trim();
    if (status === 'active' || status === 'disabled') {
      where.push('status = ?');
      args.push(status);
    }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const d = getDb();
    const total = (await d.prepare(`SELECT COUNT(*) AS c FROM products ${sqlWhere}`).get(...args) as { c: number }).c;
    const rows = await d.prepare(`SELECT * FROM products ${sqlWhere} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, offset) as ProductRow[];
    return { items: rows.map(mapProduct), total, page, pageSize };
  });

  app.get('/api/products/export', auth, async (req, reply) => {
    const q = req.query as Record<string, unknown>;
    const where: string[] = [];
    const args: unknown[] = [];
    const keyword = String(q.q ?? '').trim();
    if (keyword) {
      where.push('(name LIKE ? OR code LIKE ?)');
      args.push(like(keyword), like(keyword));
    }
    if (String(q.category ?? '') && String(q.category) !== 'all') {
      where.push('category = ?');
      args.push(String(q.category));
    }
    const status = String(q.status ?? '');
    if (status === 'active' || status === 'disabled') {
      where.push('status = ?');
      args.push(status);
    }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = await getDb().prepare(`SELECT * FROM products ${sqlWhere} ORDER BY created_at DESC, id DESC`).all(...args) as ProductRow[];
    const buf = await workbookBuffer((ws) => {
      ws.addRow(['名称', '编码', '规格', '单位', '分类', '采购价', '销售价', '安全库存', '状态', '结存']);
      for (const p of rows) {
        ws.addRow([p.name, p.code, p.spec, p.unit, p.category, p.purchase_price, p.sale_price, p.safety_stock, p.status === 'active' ? '启用' : '停用', p.qty_on_hand]);
      }
      styleHeader(ws);
    });
    return sendXlsx(reply, buf, `青禾商行_商品_${SYSTEM_TODAY}.xlsx`);
  });

  app.get('/api/products/import-template', admin, async (_req, reply) => {
    const buf = await workbookBuffer((ws) => {
      ws.addRow(['名称', '编码', '规格', '单位', '分类', '采购价', '销售价', '安全库存', '状态']);
      styleHeader(ws);
      ws.getRow(1).eachCell((cell) => { cell.font = { bold: true }; });
    });
    return sendXlsx(reply, buf, '青禾商行_商品导入模板.xlsx');
  });

  app.get('/api/products/:id', auth, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const row = await getDb().prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
    if (!row) return reply.code(404).send({ error: 'not_found', message: '商品不存在' });
    return mapProduct(row);
  });

  app.post('/api/products', admin, async (req, reply) => {
    try {
      const fields = await parseProduct((req.body ?? {}) as Record<string, unknown>);
      const d = getDb();
      const user = currentUser(req);
      const at = nowStamp();
      const info = await d.prepare(`INSERT INTO products
        (code, name, spec, unit, category, purchase_price, sale_price, safety_stock, qty_on_hand, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
        RETURNING id`).run(
        fields.code, fields.name, fields.spec, fields.unit, fields.category,
        fields.purchasePrice, fields.salePrice, fields.safetyStock, fields.status, at, at,
      );
      await writeAudit(d, user, '商品变更', `新建商品「${fields.name}」（${fields.code}）`, clientIp(req), at);
      const row = await d.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid)) as ProductRow;
      return mapProduct(row);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.put('/api/products/:id', admin, async (req, reply) => {
    try {
      const id = Number((req.params as { id: string }).id);
      const d = getDb();
      const existing = await d.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
      if (!existing) return reply.code(404).send({ error: 'not_found', message: '商品不存在' });
      const fields = await parseProduct((req.body ?? {}) as Record<string, unknown>, id);
      const at = nowStamp();
      await d.prepare(`UPDATE products SET code=?, name=?, spec=?, unit=?, category=?, purchase_price=?, sale_price=?, safety_stock=?, status=?, updated_at=? WHERE id=?`).run(
        fields.code, fields.name, fields.spec, fields.unit, fields.category,
        fields.purchasePrice, fields.salePrice, fields.safetyStock, fields.status, at, id,
      );
      await writeAudit(d, currentUser(req), '商品变更', `更新商品「${fields.name}」（${fields.code}）`, clientIp(req), at);
      return mapProduct(await d.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.post('/api/products/import', admin, async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.code(400).send({ error: 'validation', message: '请选择 .xlsx 文件' });
    const filename = file.filename || '';
    if (!filename.toLowerCase().endsWith('.xlsx')) {
      return reply.code(400).send({ error: 'validation', message: '仅支持 .xlsx 文件' });
    }
    const buf = await file.toBuffer();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ExcelJS.Buffer);
    const ws = wb.worksheets[0];
    if (!ws) return reply.code(400).send({ error: 'validation', message: '工作表为空' });
    const header = ws.getRow(1);
    const col: Record<string, number> = {};
    header.eachCell((cell, idx) => {
      const key = HEADER[cellText(cell.value)];
      if (key) col[key] = idx;
    });
    if (!col.name || !col.code) {
      return reply.code(400).send({ error: 'validation', message: '模板缺少「名称」「编码」列' });
    }
    const d = getDb();
    const existing = new Set((await d.prepare('SELECT code FROM products').all() as { code: string }[]).map((r) => r.code));
    const skipped: { row: number; code: string; reason: string }[] = [];
    const errors: { row: number; code: string; reason: string }[] = [];
    const pending: ProductFields[] = [];
    const rawRows: { rowNumber: number; cells: Record<string, string> }[] = [];
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const read = (key: string) => (col[key] ? cellText(row.getCell(col[key]!).value) : '');
      const cells = {
        name: read('name'),
        code: read('code'),
        spec: read('spec'),
        unit: read('unit'),
        category: read('category'),
        purchasePrice: read('purchasePrice'),
        salePrice: read('salePrice'),
        safetyStock: read('safetyStock'),
        status: read('status'),
      };
      if (Object.values(cells).every((v) => !v)) return;
      rawRows.push({ rowNumber, cells });
    });
    if (rawRows.length > 500) {
      return reply.code(400).send({ error: 'validation', message: '单次导入不超过 500 行' });
    }
    for (const raw of rawRows) {
      const { rowNumber, cells } = raw;
      const code = cells.code;
      if (code && existing.has(code)) {
        skipped.push({ row: rowNumber, code, reason: '编码已存在，已跳过且不覆盖' });
        continue;
      }
      try {
        const fields = await parseProduct({
          name: cells.name,
          code,
          spec: cells.spec,
          unit: cells.unit || '箱',
          category: cells.category,
          purchasePrice: cells.purchasePrice,
          salePrice: cells.salePrice,
          safetyStock: cells.safetyStock,
          status: cells.status || '启用',
        });
        if (existing.has(fields.code)) {
          skipped.push({ row: rowNumber, code: fields.code, reason: '编码已存在，已跳过且不覆盖' });
          continue;
        }
        existing.add(fields.code);
        pending.push(fields);
      } catch (err) {
        const reason = err instanceof InputError ? err.message.replace(/^请修正以下问题后再保存：/, '').replace(/。$/, '') : '无法识别该行';
        errors.push({ row: rowNumber, code, reason });
      }
    }
    const at = nowStamp();
    const user = currentUser(req);
    await d.transaction(async () => {
      const ins = await d.prepare(`INSERT INTO products
        (code, name, spec, unit, category, purchase_price, sale_price, safety_stock, qty_on_hand, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`);
      for (const fields of pending) {
        await ins.run(fields.code, fields.name, fields.spec, fields.unit, fields.category, fields.purchasePrice, fields.salePrice, fields.safetyStock, fields.status, at, at);
      }
      if (pending.length || skipped.length || errors.length) {
        await writeAudit(d, user, '商品变更', `导入商品：新增 ${pending.length} 条，跳过 ${skipped.length} 条，未导入 ${errors.length} 行`, clientIp(req), at);
      }
    });
    return { created: pending.length, skipped, errors };
  });

  app.get('/api/documents', auth, async (req) => {
    const q = req.query as Record<string, unknown>;
    const type = String(q.type ?? '');
    if (type !== 'purchase' && type !== 'sales') {
      return { items: [], total: 0, page: 1, pageSize: 20 };
    }
    const { page, pageSize, offset } = paging(q);
    const where = ['doc_type = ?'];
    const args: unknown[] = [type];
    const keyword = String(q.q ?? '').trim();
    if (keyword) {
      where.push('(doc_no LIKE ? OR partner LIKE ?)');
      args.push(like(keyword), like(keyword));
    }
    const from = String(q.from ?? '');
    const to = String(q.to ?? '');
    if (isIsoDate(from)) { where.push('doc_date >= ?'); args.push(from); }
    if (isIsoDate(to)) { where.push('doc_date <= ?'); args.push(to); }
    const status = String(q.status ?? '');
    if (status === 'draft' || status === 'posted') { where.push('status = ?'); args.push(status); }
    const sqlWhere = `WHERE ${where.join(' AND ')}`;
    const d = getDb();
    const total = (await d.prepare(`SELECT COUNT(*) AS c FROM documents ${sqlWhere}`).get(...args) as { c: number }).c;
    const rows = await d.prepare(`SELECT * FROM documents ${sqlWhere} ORDER BY doc_date DESC, doc_no DESC LIMIT ? OFFSET ?`).all(...args, pageSize, offset) as DocumentRow[];
    return { items: rows.map(mapDoc), total, page, pageSize };
  });

  app.get('/api/documents/:id', auth, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = getDb();
    const doc = await d.prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow | undefined;
    if (!doc) return reply.code(404).send({ error: 'not_found', message: '单据不存在' });
    const lines = await d.prepare(
      `SELECT l.*, p.safety_stock AS safety_stock FROM document_lines l
       LEFT JOIN products p ON p.id = l.product_id
       WHERE l.document_id = ? ORDER BY l.line_no`,
    ).all(id) as (LineRow & { safety_stock: number | null })[];
    return {
      ...mapDoc(doc),
      lines: lines.map((ln) => ({
        id: ln.id,
        lineNo: ln.line_no,
        productId: ln.product_id,
        productCode: ln.product_code,
        productName: ln.product_name,
        spec: ln.spec,
        unit: ln.unit,
        qty: ln.qty,
        unitPrice: ln.unit_price,
        amount: ln.amount,
        qtyBefore: ln.qty_before,
        qtyAfter: ln.qty_after,
        safetyStock: ln.safety_stock,
      })),
    };
  });

  app.post('/api/documents', auth, async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const type = body.type === 'sales' ? 'sales' : body.type === 'purchase' ? 'purchase' : null;
    if (!type) return reply.code(400).send({ error: 'validation', message: '单据类型不正确' });
    try {
      const id = await createDocument(type, readDocInput(body), currentUser(req), clientIp(req));
      const doc = await getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow;
      return mapDoc(doc);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.put('/api/documents/:id', auth, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const existing = await getDb().prepare('SELECT doc_type FROM documents WHERE id = ?').get(id) as { doc_type: 'purchase' | 'sales' } | undefined;
    if (!existing) return reply.code(404).send({ error: 'not_found', message: '单据不存在' });
    try {
      await updateDraft(id, existing.doc_type, readDocInput(body), currentUser(req), clientIp(req));
      return mapDoc(await getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.post('/api/documents/:id/post', auth, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const existing = await getDb().prepare('SELECT doc_type FROM documents WHERE id = ?').get(id) as { doc_type: 'purchase' | 'sales' } | undefined;
    if (!existing) return reply.code(404).send({ error: 'not_found', message: '单据不存在' });
    try {
      await postDraft(id, existing.doc_type, currentUser(req), clientIp(req));
      return mapDoc(await getDb().prepare('SELECT * FROM documents WHERE id = ?').get(id) as DocumentRow);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.get('/api/inventory', auth, async (req) => {
    const q = req.query as Record<string, unknown>;
    const { page, pageSize, offset } = paging(q);
    const all = (await getDb().prepare('SELECT * FROM products').all() as ProductRow[]).map(mapProduct).sort(cmpLevel);
    const low = all.filter((p) => p.level !== 'ok');
    let items = all;
    const keyword = String(q.q ?? '').trim();
    if (keyword) items = items.filter((p) => p.name.includes(keyword) || p.code.includes(keyword));
    const category = String(q.category ?? '');
    if (category && category !== 'all') items = items.filter((p) => p.category === category);
    if (String(q.level ?? '') === 'low') items = items.filter((p) => p.level !== 'ok');
    const total = items.length;
    return {
      items: items.slice(offset, offset + pageSize),
      total,
      page,
      pageSize,
      alertCount: low.length,
      alertNames: low.map((p) => p.name),
    };
  });

  app.get('/api/ledger', auth, async (req) => {
    const q = req.query as Record<string, unknown>;
    const { page, pageSize, offset } = paging(q);
    const where: string[] = [];
    const args: unknown[] = [];
    const keyword = String(q.q ?? '').trim();
    if (keyword) {
      where.push('(product_name LIKE ? OR product_code LIKE ? OR doc_no LIKE ?)');
      args.push(like(keyword), like(keyword), like(keyword));
    }
    const type = String(q.type ?? '');
    if (type === 'purchase' || type === 'sales') { where.push('doc_type = ?'); args.push(type); }
    const from = String(q.from ?? '');
    const to = String(q.to ?? '');
    if (isIsoDate(from)) { where.push('substr(occurred_at, 1, 10) >= ?'); args.push(from); }
    if (isIsoDate(to)) { where.push('substr(occurred_at, 1, 10) <= ?'); args.push(to); }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const d = getDb();
    const total = (await d.prepare(`SELECT COUNT(*) AS c FROM stock_ledger ${sqlWhere}`).get(...args) as { c: number }).c;
    const rows = await d.prepare(`SELECT * FROM stock_ledger ${sqlWhere} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, offset) as {
      id: number; occurred_at: string; doc_type: string; doc_no: string; product_name: string; product_code: string;
      delta: number; qty_before: number; qty_after: number; operator_name: string;
    }[];
    const grand = (await d.prepare('SELECT COUNT(*) AS c FROM stock_ledger').get() as { c: number }).c;
    return {
      items: rows.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at,
        docType: r.doc_type,
        docNo: r.doc_no,
        productName: r.product_name,
        productCode: r.product_code,
        delta: r.delta,
        qtyBefore: r.qty_before,
        qtyAfter: r.qty_after,
        operatorName: r.operator_name,
      })),
      total,
      page,
      pageSize,
      demoSlice: grand === 8 && total === 8 && !keyword && type !== 'purchase' && type !== 'sales',
    };
  });

  app.get('/api/audit', auth, async (req) => {
    const q = req.query as Record<string, unknown>;
    const { page, pageSize, offset } = paging(q);
    const where: string[] = [];
    const args: unknown[] = [];
    const from = String(q.from ?? '');
    const to = String(q.to ?? '');
    if (isIsoDate(from)) { where.push('substr(occurred_at, 1, 10) >= ?'); args.push(from); }
    if (isIsoDate(to)) { where.push('substr(occurred_at, 1, 10) <= ?'); args.push(to); }
    const operator = String(q.operator ?? '').trim();
    if (operator && operator !== 'all') { where.push('operator_name = ?'); args.push(operator); }
    const type = String(q.type ?? '').trim();
    if (type && type !== 'all') { where.push('action_type = ?'); args.push(type); }
    const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const d = getDb();
    const total = (await d.prepare(`SELECT COUNT(*) AS c FROM audit_logs ${sqlWhere}`).get(...args) as { c: number }).c;
    const rows = await d.prepare(`SELECT * FROM audit_logs ${sqlWhere} ORDER BY occurred_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, offset) as {
      id: number; occurred_at: string; operator_name: string; operator_role: string; action_type: string; summary: string; ip: string;
    }[];
    const operators = (await d.prepare('SELECT name FROM users ORDER BY id').all() as { name: string }[]).map((r) => r.name);
    return {
      items: rows.map((r) => ({
        id: r.id,
        occurredAt: r.occurred_at,
        operatorName: r.operator_name,
        operatorRole: r.operator_role,
        actionType: r.action_type,
        summary: r.summary,
        ip: r.ip,
      })),
      total,
      page,
      pageSize,
      operators,
    };
  });

  app.delete('/api/audit/:id', admin, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const info = await getDb().prepare('DELETE FROM audit_logs WHERE id = ?').run(id);
    if (info.changes !== 1) return reply.code(404).send({ error: 'not_found', message: '日志不存在' });
    return { ok: true };
  });

  app.get('/api/accounts', admin, async () => {
    const rows = await getDb().prepare('SELECT * FROM users ORDER BY id').all() as UserRow[];
    return { items: rows.map(publicUser) };
  });

  app.post('/api/accounts', admin, async (req, reply) => {
    try {
      const fields = parseAccount((req.body ?? {}) as Record<string, unknown>);
      const d = getDb();
      const dup = await d.prepare('SELECT id FROM users WHERE username = ?').get(fields.username) as { id: number } | undefined;
      if (dup) return reply.code(400).send({ error: 'validation', message: '请修正以下问题后再保存：账号已存在。', fields: { username: '账号已存在' } });
      const at = nowStamp();
      const info = await d.prepare(`INSERT INTO users (username, password_hash, name, role, phone, status, last_login_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
        RETURNING id`).run(fields.username, hashPassword('hecang2026'), fields.name, fields.role, fields.phone, fields.status, at);
      await writeAudit(d, currentUser(req), '账号变更', `新建账号「${fields.name}」（${fields.username}）`, clientIp(req), at);
      return publicUser(await d.prepare('SELECT * FROM users WHERE id = ?').get(Number(info.lastInsertRowid)) as UserRow);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });

  app.put('/api/accounts/:id', admin, async (req, reply) => {
    try {
      const id = Number((req.params as { id: string }).id);
      const d = getDb();
      const existing = await d.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow | undefined;
      if (!existing) return reply.code(404).send({ error: 'not_found', message: '账号不存在' });
      const fields = parseAccount((req.body ?? {}) as Record<string, unknown>, existing.username);
      const dup = await d.prepare('SELECT id FROM users WHERE username = ? AND id != ?').get(fields.username, id) as { id: number } | undefined;
      if (dup) return reply.code(400).send({ error: 'validation', message: '请修正以下问题后再保存：账号已存在。', fields: { username: '账号已存在' } });
      await guardAdmin(existing, fields, currentUser(req));
      const at = nowStamp();
      await d.prepare('UPDATE users SET username=?, name=?, role=?, phone=?, status=? WHERE id=?').run(
        fields.username, fields.name, fields.role, fields.phone, fields.status, id,
      );
      await writeAudit(d, currentUser(req), '账号变更', `更新账号「${fields.name}」（${fields.username}）`, clientIp(req), at);
      return publicUser(await d.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRow);
    } catch (err) {
      if (sendKnown(reply, err)) return;
      throw err;
    }
  });
}

async function guardAdmin(existing: UserRow, next: { role: string; status: string }, actor: UserRow): Promise<void> {
  if (existing.id === actor.id && next.status !== 'active') {
    throw new InputError('不能停用当前登录账号');
  }
  const was = existing.role === 'admin' && existing.status === 'active';
  const will = next.role === 'admin' && next.status === 'active';
  if (was && !will) {
    const others = (await getDb().prepare(`SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND status = 'active' AND id != ?`).get(existing.id) as { c: number }).c;
    if (others < 1) throw new InputError('至少保留一名启用的管理员');
  }
}

function parseAccount(body: Record<string, unknown>, currentUsername?: string) {
  const name = String(body.name ?? '').trim();
  const username = String(body.username ?? '').trim();
  const phone = maskPhone(String(body.phone ?? ''));
  const role = body.role === 'admin' ? 'admin' : body.role === 'clerk' ? 'clerk' : '';
  const status = body.status === 'active' || body.status === 'disabled' ? body.status : '';
  const fields: Record<string, string> = {};
  const issues: string[] = [];
  if (!name) { issues.push('请填写姓名'); fields.name = '请填写姓名'; }
  if (!/^[a-zA-Z][a-zA-Z0-9_]{2,31}$/.test(username)) {
    issues.push('账号须为 3–32 位字母开头');
    fields.username = '账号须为字母开头，可含数字与下划线';
  }
  if (!phone) { issues.push('请填写手机'); fields.phone = '请填写手机'; }
  if (!role) { issues.push('请选择角色'); fields.role = '请选择角色'; }
  if (!status) { issues.push('请选择状态'); fields.status = '请选择状态'; }
  if (issues.length) throw new InputError(`请修正以下问题后再保存：${issues.join('；')}。`, fields);
  void currentUsername;
  return { name, username, phone, role: role as 'admin' | 'clerk', status: status as 'active' | 'disabled' };
}

const HEADER: Record<string, string> = {
  名称: 'name', 商品名称: 'name', 编码: 'code', 商品编码: 'code', 规格: 'spec', 单位: 'unit',
  分类: 'category', 采购价: 'purchasePrice', 销售价: 'salePrice', 安全库存: 'safetyStock', 状态: 'status',
};

function cellText(value: ExcelJS.CellValue): string {
  if (value == null) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    if ('result' in value) return cellText(value.result as ExcelJS.CellValue);
    if ('richText' in value && Array.isArray(value.richText)) return value.richText.map((t) => t.text).join('').trim();
  }
  return String(value).trim();
}

async function workbookBuffer(fill: (ws: ExcelJS.Worksheet) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('商品');
  fill(ws);
  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

function styleHeader(ws: ExcelJS.Worksheet): void {
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col) => { col.width = 16; });
}

function sendXlsx(reply: FastifyReply, buf: Buffer, filename: string) {
  return reply
    .header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    .header('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`)
    .send(buf);
}
