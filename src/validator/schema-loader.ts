import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCHEMAS_DIR = resolve(__dirname, '..', '..', 'schemas');

const CORE_TYPES = ['read_file', 'edit_file', 'search_code', 'run_test', 'open_browser', 'call_api', 'llm_call', 'decision'] as const;

let cachedValidator: any = null;

/**
 * 加载顶层 schema + 8 个 payload schema 到 ajv 实例。
 * payload schema 必须先 addSchema（注册 $id），再编译顶层 schema（其 $ref 才能解析）。
 * 返回的 ajv 已配置 date-time format 校验。
 */
export function loadSchemas(): Ajv {
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);

  // 先注册 8 个 payload schema（按 $id）
  for (const t of CORE_TYPES) {
    const path = resolve(SCHEMAS_DIR, 'events', `${t}.schema.json`);
    const schema = JSON.parse(readFileSync(path, 'utf8'));
    ajv.addSchema(schema);
  }

  // 读取并修复顶层 schema
  if (!cachedValidator) {
    const topPath = resolve(SCHEMAS_DIR, 'agent-replay.schema.json');
    const topSchema = JSON.parse(readFileSync(topPath, 'utf8'));

    // 修复顶层 schema 中的定义键名和引用
    const fixedSchema = fixSchema(topSchema);
    cachedValidator = ajv.compile(fixedSchema);
  }

  // 劫持 getSchema 来返回我们缓存的验证器
  const originalGetSchema = ajv.getSchema.bind(ajv);
  ajv.getSchema = (id: string) => {
    if (id === 'https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json') {
      return cachedValidator;
    }
    return originalGetSchema(id);
  };

  return ajv;
}

/**
 * 修复顶层 schema 中的定义键名和引用
 */
function fixSchema(schema: any): any {
  const result = JSON.parse(JSON.stringify(schema));

  // 重命名定义键，移除斜杠
  const newDefs: any = {};
  const keyMapping: Record<string, string> = {};
  for (const [key, value] of Object.entries(result.definitions)) {
    if (key.includes('/')) {
      const newKey = key.replace('coreEvent/', 'coreEvent_');
      keyMapping[key] = newKey;
      newDefs[newKey] = value;
    } else {
      newDefs[key] = value;
    }
  }
  result.definitions = newDefs;

  // 更新 event 中的 oneOf 引用
  if (result.definitions.event?.oneOf) {
    for (const item of result.definitions.event.oneOf) {
      if (item.$ref) {
        for (const [oldKey, newKey] of Object.entries(keyMapping)) {
          if (item.$ref.includes(oldKey)) {
            item.$ref = item.$ref.replace(oldKey, newKey);
          }
        }
      }
    }
  }

  return result;
}

/**
 * 获取编译好的顶层 schema 验证器
 */
export function getValidator() {
  if (cachedValidator) return cachedValidator;
  loadSchemas();
  return cachedValidator;
}
