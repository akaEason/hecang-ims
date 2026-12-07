import type { FastifyReply, FastifyRequest } from 'fastify';
import type { UserRow } from './db.js';
import { getDb } from './db.js';

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { uid: number };
    user: { uid: number };
  }
}

const current = new WeakMap<FastifyRequest, UserRow>();

export function currentUser(req: FastifyRequest): UserRow {
  const user = current.get(req);
  if (!user) throw new Error('missing user');
  return user;
}

export async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await req.jwtVerify();
  } catch {
    reply.code(401).send({ error: 'unauthorized', message: '请先登录' });
    return;
  }
  const user = await getDb().prepare<UserRow>('SELECT * FROM users WHERE id = ?').get(req.user.uid);
  if (!user || user.status !== 'active') {
    reply.code(401).send({ error: 'unauthorized', message: '登录已失效' });
    return;
  }
  current.set(req, user);
}

export async function requireAdmin(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const user = current.get(req);
  if (!user || user.role !== 'admin') {
    reply.code(403).send({ error: 'forbidden', message: '无访问权限' });
  }
}

export function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    roleLabel: u.role === 'admin' ? '管理员' : '业务员',
    phone: u.phone,
    status: u.status,
    statusLabel: u.status === 'active' ? '启用' : '停用',
    lastLoginAt: u.last_login_at ? u.last_login_at.slice(0, 16) : '',
  };
}
