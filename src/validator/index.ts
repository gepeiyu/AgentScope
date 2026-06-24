import { loadSchemas } from './schema-loader';
import { validateReferential } from './referential';
import { validateTokensPlacement } from './tokens-placement';
import { ValidationError, ErrorCode } from './types';

const TOP_LEVEL_ID = 'https://agent-replay.org/schemas/0.1.0/agent-replay.schema.json';

// 模块级单例：ajv 编译开销大，复用同一实例
let ajvInstance: ReturnType<typeof loadSchemas> | null = null;
function getAjv() {
  if (!ajvInstance) ajvInstance = loadSchemas();
  return ajvInstance;
}

/**
 * 三层校验组合：结构（ajv）+ 引用完整性 + tokens 放置。
 * 全部执行（非短路），返回所有错误。空数组 = 文档有效。
 */
export function validateDocument(doc: unknown): ValidationError[] {
  const errors: ValidationError[] = [];

  // 1. 结构校验
  const ajv = getAjv();
  const valid = ajv.validate(TOP_LEVEL_ID, doc);
  if (!valid) {
    const ajvErrors = ajv.errors ?? [];
    for (const e of ajvErrors) {
      errors.push({
        code: ErrorCode.SCHEMA_VIOLATION,
        message: e.message ?? 'schema violation',
        path: e.instancePath || '/'
      });
    }
  }

  // 2. 引用完整性校验（非短路）
  errors.push(...validateReferential(doc));

  // 3. tokens 放置校验（非短路）
  errors.push(...validateTokensPlacement(doc));

  return errors;
}

export { loadSchemas, validateReferential, validateTokensPlacement };
export type { ValidationError } from './types';
export { ErrorCode } from './types';
