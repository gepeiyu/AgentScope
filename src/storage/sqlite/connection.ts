import Database from 'better-sqlite3';
import type { Database as DatabaseType } from 'better-sqlite3';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DatabaseNotOpenError } from './types.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(__dirname, 'schema.sql');

const DEFAULT_DB_PATH = process.env.REPLAY_DB_PATH || './replay-db/replay.db';

let dbInstance: DatabaseType | null = null;
let currentPath: string | null = null;

/**
 * 打开数据库连接（单例）。
 * - 若已打开且 path 相同：no-op
 * - 若已打开但 path 不同：关闭旧的再开新的
 * - 默认路径：process.env.REPLAY_DB_PATH || './replay-db/replay.db'
 * - 测试可传 ':memory:'
 *
 * 初始化时执行 PRAGMA foreign_keys = ON + schema.sql（CREATE IF NOT EXISTS）。
 */
export function openDatabase(path?: string): void {
  const targetPath = path ?? DEFAULT_DB_PATH;

  if (dbInstance && currentPath === targetPath) {
    return; // no-op
  }

  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentPath = null;
  }

  const db = new Database(targetPath);
  db.pragma('foreign_keys = ON');

  const schemaSql = readFileSync(SCHEMA_PATH, 'utf8');
  db.exec(schemaSql);

  dbInstance = db;
  currentPath = targetPath;
}

/**
 * 获取当前数据库实例。未 open 时抛 DatabaseNotOpenError。
 * 这是唯一会抛异常的函数（启动时调用方应先 openDatabase）。
 */
export function getDb(): DatabaseType {
  if (!dbInstance) {
    throw new DatabaseNotOpenError();
  }
  return dbInstance;
}

/**
 * 关闭数据库连接（测试用）。生产可不调（进程退出自动释放）。
 * 安全可重入。
 */
export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentPath = null;
  }
}
