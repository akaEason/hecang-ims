import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hashPassword } from './password.js';
import { SCHEMA_V1 } from './schema.js';
import { createDb, type Db } from './sql.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function loadEnvFile(): void {
  const candidates = [
    path.resolve(here, '../../.env'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../.env'),
  ];
  const file = candidates.find((candidate) => existsSync(candidate));
  if (!file) return;
  const text = readFileSync(file, 'utf8');
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (process.env[key] !== undefined) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

loadEnvFile();

export type Role = 'admin' | 'clerk';
export type UserStatus = 'active' | 'disabled';
export type DocType = 'purchase' | 'sales';
export type DocStatus = 'draft' | 'posted';

export interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  name: string;
  role: Role;
  phone: string;
  status: UserStatus;
  last_login_at: string | null;
  created_at: string;
}

export interface ProductRow {
  id: number;
  code: string;
  name: string;
  spec: string;
  unit: string;
  category: string;
  purchase_price: number;
  sale_price: number;
  safety_stock: number;
  qty_on_hand: number;
  status: 'active' | 'disabled';
  created_at: string;
  updated_at: string;
}

export interface DocumentRow {
  id: number;
  doc_no: string;
  doc_type: DocType;
  partner: string;
  doc_date: string;
  handler_name: string;
  handler_user_id: number | null;
  note: string;
  status: DocStatus;
  posted_at: string | null;
  item_count: number;
  total_qty: number;
  total_amount: number;
  created_at: string;
  created_by: number | null;
}

export interface LineRow {
  id: number;
  document_id: number;
  line_no: number;
  product_id: number;
  product_code: string;
  product_name: string;
  spec: string;
  unit: string;
  qty: number;
  unit_price: number;
  amount: number;
  qty_before: number | null;
  qty_after: number | null;
}

let pool: pg.Pool | null = null;
let db: Db | null = null;

function databaseUrl(): string {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error('缺少环境变量 DATABASE_URL。请复制 .env.example 为 .env，并先启动 PostgreSQL。');
  }
  return url;
}

export function getPool(): pg.Pool {
  if (!pool) {
    pool = new pg.Pool({
      connectionString: databaseUrl(),
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on('error', (err) => {
      const message = err.message.includes('://') ? '数据库连接中断' : err.message;
      console.error(`PostgreSQL 连接异常：${message}`);
    });
  }
  return pool;
}

export function getDb(): Db {
  if (!db) db = createDb(getPool());
  return db;
}

export async function initDb(): Promise<void> {
  await migrate();
  const row = await getDb().prepare<{ c: number }>('SELECT COUNT(*)::int AS c FROM users').get();
  if ((row?.c ?? 0) === 0) await seed();
}

export async function resetDatabase(): Promise<void> {
  if (!process.env.DATABASE_URL?.trim()) {
    throw new Error('缺少环境变量 DATABASE_URL，无法重置演示数据。');
  }
  await migrate();
  await getDb().exec(`TRUNCATE TABLE
    document_lines,
    stock_ledger,
    documents,
    audit_logs,
    products,
    users
    RESTART IDENTITY CASCADE`);
  await seed();
}

export async function closeDb(): Promise<void> {
  db = null;
  if (pool) {
    const current = pool;
    pool = null;
    await current.end();
  }
}

async function migrate(): Promise<void> {
  const d = getDb();
  await d.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`);
  const current = await d.prepare<{ v: number | null }>('SELECT MAX(version) AS v FROM schema_migrations').get();
  if ((current?.v ?? 0) >= 1) return;
  await d.transaction(async () => {
    await d.exec(SCHEMA_V1);
    await d.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(1, '2026-12-07 00:00:00');
  });
}

async function seed(): Promise<void> {
  const d = getDb();
  const passwordHash = hashPassword('hecang2026');
  await d.transaction(async () => {
    const insUser = d.prepare(`INSERT INTO users
      (username, password_hash, name, role, phone, status, last_login_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
    await insUser.run('chenqiming', passwordHash, '陈启明', 'admin', '138****1203', 'active', '2026-12-07 08:56:00', '2026-10-01 09:00:00');
    await insUser.run('zhouwanqing', passwordHash, '周晚青', 'clerk', '139****8841', 'active', '2026-12-07 09:10:00', '2026-10-08 09:00:00');
    await insUser.run('linxiaozhou', passwordHash, '林小舟', 'clerk', '137****5520', 'disabled', '2026-11-28 17:02:00', '2026-10-15 09:00:00');

    const userId = async (name: string) => (await d.prepare<{ id: number }>('SELECT id FROM users WHERE username = ?').get(name))!.id;
    const adminId = await userId('chenqiming');
    const clerkId = await userId('zhouwanqing');

    const insP = d.prepare(`INSERT INTO products
      (code, name, spec, unit, category, purchase_price, sale_price, safety_stock, qty_on_hand, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`);
    const products = [
      ['HC-ZZ-001', '清风抽纸', '3层×120抽×6包', '箱', '纸品', 28.5, 36, 50, 42, '2026-11-20 10:06:00'],
      ['HC-XY-002', '蓝月亮洗衣液', '3kg×4瓶', '箱', '清洁', 68, 89, 30, 18, '2026-11-20 10:05:00'],
      ['HC-XJ-003', '立白洗洁精', '1.5kg×12瓶', '箱', '清洁', 45, 58, 40, 65, '2026-11-20 10:04:00'],
      ['HC-TG-004', '好丽友牛皮糖', '450g×20袋', '箱', '零食', 86, 112, 20, 8, '2026-11-20 10:03:00'],
      ['HC-LJ-005', '洁成垃圾袋', '中号×100只×20卷', '箱', '日杂', 32, 42, 25, 56, '2026-11-20 10:02:00'],
      ['HC-JZ-006', '维达卷纸', '4层×10卷×12提', '箱', '纸品', 52, 68, 35, 40, '2026-11-20 10:01:00'],
    ] as const;
    for (const p of products) {
      await insP.run(p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8], p[9], p[9]);
    }

    const insDoc = d.prepare(`INSERT INTO documents
      (doc_no, doc_type, partner, doc_date, handler_name, handler_user_id, note, status, posted_at, item_count, total_qty, total_amount, created_at, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'posted', ?, ?, ?, ?, ?, ?)
      RETURNING id`);
    const insLine = d.prepare(`INSERT INTO document_lines
      (document_id, line_no, product_id, product_code, product_name, spec, unit, qty, unit_price, amount, qty_before, qty_after)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

    type LineIn = {
      code: string;
      qty: number;
      price: number;
      before: number | null;
      after: number | null;
    };
    const addDoc = async (doc: {
      docNo: string;
      type: DocType;
      partner: string;
      date: string;
      handler: string;
      handlerId: number;
      note: string;
      postedAt: string;
      lines: LineIn[];
    }) => {
      const lines = [];
      for (const ln of doc.lines) {
        const p = await d.prepare<ProductRow>('SELECT * FROM products WHERE code = ?').get(ln.code);
        if (!p) throw new Error(`seed missing product ${ln.code}`);
        const amount = Math.round(ln.qty * ln.price * 100) / 100;
        lines.push({ ...ln, p, amount });
      }
      const info = await insDoc.run(
        doc.docNo,
        doc.type,
        doc.partner,
        doc.date,
        doc.handler,
        doc.handlerId,
        doc.note,
        doc.postedAt,
        lines.length,
        lines.reduce((s, ln) => s + ln.qty, 0),
        Math.round(lines.reduce((s, ln) => s + ln.amount, 0) * 100) / 100,
        doc.postedAt,
        doc.handlerId,
      );
      const documentId = info.lastInsertRowid;
      for (let i = 0; i < lines.length; i += 1) {
        const ln = lines[i]!;
        await insLine.run(
          documentId,
          i + 1,
          ln.p.id,
          ln.p.code,
          ln.p.name,
          ln.p.spec,
          ln.p.unit,
          ln.qty,
          ln.price,
          ln.amount,
          ln.before,
          ln.after,
        );
      }
      return documentId;
    };

    // 结存直接种子为验收数字。下列 before/after 与可见流水及后续锚点自洽。
    // 好丽友 12-03 采购是更早的历史快照，演示流水从 13 记起，不把这条补进 8 行片段。
    await addDoc({
      docNo: 'XS20261202001', type: 'sales', partner: '西市百货店', date: '2026-12-02',
      handler: '周晚青', handlerId: clerkId, note: '西市百货店配送', postedAt: '2026-12-02 16:40:00',
      lines: [
        { code: 'HC-ZZ-001', qty: 10, price: 36, before: 50, after: 40 },
        { code: 'HC-JZ-006', qty: 6, price: 68, before: 26, after: 20 },
        { code: 'HC-LJ-005', qty: 6, price: 86, before: 43, after: 37 },
      ],
    });
    await addDoc({
      docNo: 'CG20261203001', type: 'purchase', partner: '杭州日化批发', date: '2026-12-03',
      handler: '周晚青', handlerId: clerkId, note: '零食补货：好丽友牛皮糖', postedAt: '2026-12-03 10:12:00',
      lines: [{ code: 'HC-TG-004', qty: 20, price: 86, before: null, after: null }],
    });
    await addDoc({
      docNo: 'XS20261204001', type: 'sales', partner: '城东便利店', date: '2026-12-04',
      handler: '陈启明', handlerId: adminId, note: '城东便利店补货', postedAt: '2026-12-04 15:36:20',
      lines: [{ code: 'HC-ZZ-001', qty: 10, price: 36, before: 40, after: 30 }],
    });
    await addDoc({
      docNo: 'CG20261205001', type: 'purchase', partner: '义乌百货城', date: '2026-12-05',
      handler: '陈启明', handlerId: adminId, note: '义乌百货城集中采购', postedAt: '2026-12-05 11:08:33',
      lines: [
        { code: 'HC-XJ-003', qty: 20, price: 45, before: 30, after: 50 },
        { code: 'HC-LJ-005', qty: 25, price: 32, before: 37, after: 62 },
        { code: 'HC-JZ-006', qty: 10, price: 45, before: 20, after: 30 },
      ],
    });
    const cg060 = await addDoc({
      docNo: 'CG20261206001', type: 'purchase', partner: '上海纸品供应', date: '2026-12-06',
      handler: '周晚青', handlerId: clerkId, note: '纸品补货', postedAt: '2026-12-06 10:20:11',
      lines: [
        { code: 'HC-ZZ-001', qty: 30, price: 24, before: 30, after: 60 },
        { code: 'HC-JZ-006', qty: 10, price: 42, before: 30, after: 40 },
      ],
    });
    const xs060 = await addDoc({
      docNo: 'XS20261206001', type: 'sales', partner: '南山超市', date: '2026-12-06',
      handler: '周晚青', handlerId: clerkId, note: '南山超市配送', postedAt: '2026-12-06 16:05:41',
      lines: [
        { code: 'HC-ZZ-001', qty: 10, price: 36, before: 60, after: 50 },
        { code: 'HC-LJ-005', qty: 6, price: 36, before: 62, after: 56 },
      ],
    });
    const cg070 = await addDoc({
      docNo: 'CG20261207001', type: 'purchase', partner: '杭州日化批发', date: '2026-12-07',
      handler: '陈启明', handlerId: adminId, note: '本周补货：洗衣液与洗洁精', postedAt: '2026-12-07 09:42:05',
      lines: [
        { code: 'HC-XY-002', qty: 10, price: 68, before: 8, after: 18 },
        { code: 'HC-XJ-003', qty: 15, price: 45, before: 50, after: 65 },
      ],
    });
    const xs070 = await addDoc({
      docNo: 'XS20261207001', type: 'sales', partner: '城东便利店', date: '2026-12-07',
      handler: '周晚青', handlerId: clerkId, note: '例行配送', postedAt: '2026-12-07 14:18:22',
      lines: [
        { code: 'HC-ZZ-001', qty: 8, price: 36, before: 50, after: 42 },
        { code: 'HC-TG-004', qty: 5, price: 112, before: 13, after: 8 },
      ],
    });

    // 插入顺序决定 id。列表按 occurred_at DESC, id DESC，从而对齐验收稿 8 行顺序。
    const insLed = d.prepare(`INSERT INTO stock_ledger
      (occurred_at, doc_type, doc_no, document_id, product_id, product_name, product_code, delta, qty_before, qty_after, operator_name)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const led = async (
      at: string, type: DocType, docNo: string, documentId: number, code: string,
      delta: number, before: number, after: number, operator: string,
    ) => {
      const p = await d.prepare<{ id: number; name: string }>('SELECT id, name FROM products WHERE code = ?').get(code);
      if (!p) throw new Error(`seed missing ledger product ${code}`);
      await insLed.run(at, type, docNo, documentId, p.id, p.name, code, delta, before, after, operator);
    };
    await led('2026-12-06 10:20:11', 'purchase', 'CG20261206001', cg060, 'HC-JZ-006', 10, 30, 40, '周晚青');
    await led('2026-12-06 10:20:11', 'purchase', 'CG20261206001', cg060, 'HC-ZZ-001', 30, 30, 60, '周晚青');
    await led('2026-12-06 16:05:41', 'sales', 'XS20261206001', xs060, 'HC-LJ-005', -6, 62, 56, '周晚青');
    await led('2026-12-06 16:05:41', 'sales', 'XS20261206001', xs060, 'HC-ZZ-001', -10, 60, 50, '周晚青');
    await led('2026-12-07 09:42:05', 'purchase', 'CG20261207001', cg070, 'HC-XY-002', 10, 8, 18, '陈启明');
    await led('2026-12-07 09:42:05', 'purchase', 'CG20261207001', cg070, 'HC-XJ-003', 15, 50, 65, '陈启明');
    await led('2026-12-07 14:18:22', 'sales', 'XS20261207001', xs070, 'HC-ZZ-001', -8, 50, 42, '周晚青');
    await led('2026-12-07 14:18:22', 'sales', 'XS20261207001', xs070, 'HC-TG-004', -5, 13, 8, '周晚青');

    const insLog = d.prepare(`INSERT INTO audit_logs
      (occurred_at, operator_name, operator_role, action_type, summary, ip, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const logs = [
      ['2026-12-01 09:18:40', '陈启明', '管理员', '账号变更', '停用账号「林小舟」', '10.0.12.3', adminId],
      ['2026-12-04 11:26:08', '陈启明', '管理员', '商品变更', '更新商品「维达卷纸」（HC-JZ-006）的价格与安全库存', '10.0.12.3', adminId],
      ['2026-12-05 11:08:33', '陈启明', '管理员', '单据过账', '采购入库单 CG20261205001 过账成功', '10.0.12.3', adminId],
      ['2026-12-06 10:20:11', '周晚青', '业务员', '单据过账', '采购入库单 CG20261206001 过账成功', '10.0.12.18', clerkId],
      ['2026-12-06 16:05:41', '周晚青', '业务员', '单据过账', '销售出库单 XS20261206001 过账成功', '10.0.12.18', clerkId],
      ['2026-12-07 08:56:12', '陈启明', '管理员', '登录', '登录成功', '10.0.12.3', adminId],
      ['2026-12-07 09:10:04', '周晚青', '业务员', '登录', '登录成功', '10.0.12.18', clerkId],
      ['2026-12-07 09:42:05', '陈启明', '管理员', '单据过账', '采购入库单 CG20261207001 过账成功', '10.0.12.3', adminId],
      ['2026-12-07 14:18:22', '周晚青', '业务员', '单据过账', '销售出库单 XS20261207001 过账成功', '10.0.12.18', clerkId],
    ] as const;
    for (const row of logs) {
      await insLog.run(row[0], row[1], row[2], row[3], row[4], row[5], row[6]);
    }

    await assertSeed(d);
  });
}

async function assertSeed(d: Db): Promise<void> {
  const expectQty: Record<string, number> = {
    'HC-ZZ-001': 42,
    'HC-XY-002': 18,
    'HC-XJ-003': 65,
    'HC-TG-004': 8,
    'HC-LJ-005': 56,
    'HC-JZ-006': 40,
  };
  const rows = await d.prepare<{ code: string; qty: number }>('SELECT code, qty_on_hand AS qty FROM products').all();
  if (rows.length !== 6) throw new Error(`seed products ${rows.length}`);
  for (const row of rows) {
    if (expectQty[row.code] !== row.qty) throw new Error(`seed qty ${row.code} = ${row.qty}`);
  }
  if (rows.some((row) => row.code === 'HC-ZZ-007')) throw new Error('seed must not include HC-ZZ-007');
  const day = async (type: string) => d.prepare<{ c: number; q: number; a: number }>(
    `SELECT COUNT(*)::int AS c, COALESCE(SUM(total_qty),0)::int AS q, COALESCE(SUM(total_amount),0) AS a
     FROM documents WHERE doc_type = ? AND status = 'posted' AND doc_date = '2026-12-07'`,
  ).get(type);
  const inbound = (await day('purchase'))!;
  const outbound = (await day('sales'))!;
  if (inbound.c !== 1 || inbound.q !== 25 || Math.round(inbound.a * 100) !== 135500) {
    throw new Error(`seed inbound ${JSON.stringify(inbound)}`);
  }
  if (outbound.c !== 1 || outbound.q !== 13 || Math.round(outbound.a * 100) !== 84800) {
    throw new Error(`seed outbound ${JSON.stringify(outbound)}`);
  }
  const low = (await d.prepare<{ c: number }>('SELECT COUNT(*)::int AS c FROM products WHERE qty_on_hand < safety_stock').get())!.c;
  if (low !== 3) throw new Error(`seed low ${low}`);
  const active = (await d.prepare<{ c: number }>(`SELECT COUNT(*)::int AS c FROM products WHERE status = 'active'`).get())!.c;
  if (active !== 6) throw new Error(`seed active ${active}`);
  const ledger = (await d.prepare<{ c: number }>('SELECT COUNT(*)::int AS c FROM stock_ledger').get())!.c;
  if (ledger !== 8) throw new Error(`seed ledger ${ledger}`);
  const posts = (await d.prepare<{ c: number }>(`SELECT COUNT(*)::int AS c FROM audit_logs WHERE action_type = '单据过账' AND occurred_at >= '2026-12-01' AND occurred_at < '2026-12-08'`).get())!.c;
  if (posts !== 5) throw new Error(`seed audit posts ${posts}`);
  const cg = await d.prepare<{ total_qty: number; total_amount: number }>(`SELECT total_qty, total_amount FROM documents WHERE doc_no = 'CG20261207001'`).get();
  if (!cg || cg.total_qty !== 25 || Math.round(cg.total_amount * 100) !== 135500) throw new Error('CG20261207001');
  const xs = await d.prepare<{ total_qty: number; total_amount: number }>(`SELECT total_qty, total_amount FROM documents WHERE doc_no = 'XS20261207001'`).get();
  if (!xs || xs.total_qty !== 13 || Math.round(xs.total_amount * 100) !== 84800) throw new Error('XS20261207001');
}
