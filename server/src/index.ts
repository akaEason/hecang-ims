import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDb, initDb } from './db.js';
import { registerRoutes } from './routes.js';

const jwtSecret = process.env.JWT_SECRET?.trim() ?? '';
if (jwtSecret.length < 16) {
  console.error('缺少环境变量 JWT_SECRET（至少 16 个字符）。请在环境变量或仓库根目录 .env 中设置。');
  process.exit(1);
}

const app = Fastify({ logger: true });

await app.register(cors, { origin: true });
await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024 } });
await app.register(jwt, { secret: jwtSecret });

try {
  await initDb();
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message.includes('://') ? '数据库初始化失败' : `数据库初始化失败：${message}`);
  process.exit(1);
}

registerRoutes(app);

const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = path.resolve(here, '../../web/dist');
if (process.env.NODE_ENV === 'production') {
  const indexPath = path.join(webDist, 'index.html');
  if (!existsSync(indexPath)) {
    console.error('生产模式需要前端构建产物 web/dist。请先在仓库根目录执行 npm run build。');
    process.exit(1);
  }
  await app.register(fastifyStatic, { root: webDist });
  const indexHtml = readFileSync(indexPath);
  app.setNotFoundHandler((req, reply) => {
    const url = req.raw.url ?? '';
    if (url.startsWith('/api') || url.startsWith('/assets/') || url.startsWith('/fonts/')) {
      if (url.startsWith('/api')) return reply.code(404).send({ error: 'not_found', message: '不存在' });
      return reply.code(404).send('not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return reply.code(404).send({ error: 'not_found', message: '不存在' });
    }
    return reply.type('text/html; charset=utf-8').send(indexHtml);
  });
}

const port = Number(process.env.PORT || 3780);
const host = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1');

const close = async () => {
  await app.close();
  await closeDb();
};
process.on('SIGINT', () => { void close().then(() => process.exit(0)); });
process.on('SIGTERM', () => { void close().then(() => process.exit(0)); });

await app.listen({ port, host });
app.log.info(`禾仓服务已监听 ${host}:${port}`);
