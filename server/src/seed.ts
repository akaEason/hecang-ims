import { closeDb, resetDatabase } from './db.js';

try {
  await resetDatabase();
  console.log('已重置为默认演示数据（主演示状态，系统今日 2026-12-07）。');
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(message.includes('://') ? '重置失败：数据库连接失败' : `重置失败：${message}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
