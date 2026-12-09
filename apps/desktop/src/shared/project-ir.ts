import type { Project } from './contracts';
import { describeSchemaError, validateProject, validateV2ProjectParts } from './validation';

export * from './project-model';

function assertProject(value: unknown): asserts value is Project {
  if (!validateProject(value)) {
    const details = validateProject.errors?.map(error => describeSchemaError(error));
    throw new Error(`工程不符合 Schema：\n${details?.join('\n')}`);
  }
  const details = validateV2ProjectParts(value);
  if (details.length) throw new Error(`V2 工程配置无效：\n${details.join('\n')}`);
}

export function parseProjectJson(raw: string): Project {
  let value: unknown;
  try {
    value = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('工程 JSON 格式无效：请检查括号、引号和逗号。');
  }
  assertProject(value);
  return value;
}

export function serializeProject(project: unknown): string {
  const visiting = new Set<object>();
  function clean(value: unknown): unknown {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))) return value;
    if (typeof value !== 'object' || visiting.has(value) ||
        (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))) {
      throw new Error('工程包含无法保存为 JSON 的值。');
    }
    visiting.add(value);
    const result = Array.isArray(value) ? Array.from(value, clean) :
      Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, clean(entry)]));
    visiting.delete(value);
    return result;
  }
  const normalized = clean(project);
  assertProject(normalized);
  const result = { ...normalized, meta: { ...normalized.meta, updatedAt: new Date().toISOString() } };
  return JSON.stringify(result, null, 2) + '\n';
}
