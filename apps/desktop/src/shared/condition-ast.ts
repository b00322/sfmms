import { formatCosplayPartLabel } from './outfit-presets';
import { dictionaries as d } from './dictionaries';

import type { OutfitPresetDef } from './contracts';

export type Comparison = { operator: string; value: string };
export type ConditionAst =
  | { kind: 'and' | 'or'; children: ConditionAst[] }
  | { kind: 'not'; child: ConditionAst }
  | { kind: 'boolean'; token: string }
  | { kind: 'numeric'; token: string; comparison: Comparison }
  | { kind: 'prefix'; prefix: string; value: string; comparison?: Comparison }
  | { kind: 'raw'; text: string };

export function expandOutfitPresetCondition(preset: Pick<OutfitPresetDef, 'parts'>,
  prefix: 'Cosplay_' | 'OwnsCosplay_'): ConditionAst | null {
  const children = preset.parts.map((value): ConditionAst => ({ kind: 'prefix', prefix, value }));
  if (!children.length) return null;
  return children.length === 1 ? children[0] : { kind: 'and', children };
}

export function unwrapCondition(ast: ConditionAst) {
  let leaf = ast;
  let negations = 0;
  while (leaf.kind === 'not') {
    negations++;
    leaf = leaf.child;
  }
  return { leaf, negations };
}

export function replaceConditionBody(ast: ConditionAst, body: ConditionAst): ConditionAst {
  return ast.kind === 'not' ? { ...ast, child: replaceConditionBody(ast.child, body) } : body;
}

export function prefixOptions(source: string, subconditions: { id: string }[] = []) {
  switch (source) {
    case 'actions.playerActions': return d.actions.playerActions;
    case 'conditions.exposedParts': return d.conditions.exposedParts;
    case 'items_and_toys.adultToys': return d.items.adultToys;
    case 'cosplay.parts': return d.cosplay.parts.map(part => ({ id: part.id, labelZh: formatCosplayPartLabel(part) }));
    case 'items_and_toys.inventoryItems': return d.items.inventoryItems;
    case 'items_and_toys.skills': return d.items.skills;
    case 'track.subconditions': return subconditions.map(({ id }) => ({ id, labelZh: id }));
    default: return [];
  }
}

function parseAtom(text: string): ConditionAst {
  const match = /^(.+?)\s*(==|!=|>=|<=|>|<)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i.exec(text);
  const token = match ? match[1].trim() : text;
  const comparison = match ? { operator: match[2], value: match[3] } : undefined;
  if (!comparison && d.conditions.booleanTokens.some(item => item.id === token)) return { kind: 'boolean', token };
  if (comparison && d.conditions.numericTokens.some(item => item.id === token)) return { kind: 'numeric', token, comparison };
  const family = d.conditions.prefixFamilies.find(item => token.startsWith(item.prefix));
  if (family && (!comparison || family.supportsComparison)) {
    const value = token.slice(family.prefix.length);
    const known = family.valueSource === 'track.subconditions' ? !!value :
      family.valueSource === 'freeTextInt' ? /^\d+$/.test(value) : prefixOptions(family.valueSource).some(item => item.id === value);
    if (known) return { kind: 'prefix', prefix: family.prefix, value, ...(comparison && { comparison }) };
  }
  return { kind: 'raw', text };
}

export function parseConditionExpression(raw: string):
  { ok: true; ast: ConditionAst } | { ok: false; error: string; raw: string } {
  let cursor = 0;
  function skipSpace() {
    while (/\s/.test(raw[cursor] ?? '')) cursor++;
  }
  function expression(): ConditionAst {
    skipSpace();
    const char = raw[cursor];
    if (char === '!') {
      cursor++;
      return { kind: 'not', child: expression() };
    }
    if (char === '[' || char === '(') {
      cursor++;
      const close = char === '[' ? ']' : ')';
      const children: ConditionAst[] = [];
      skipSpace();
      if (raw[cursor] !== close) {
        children.push(expression());
        skipSpace();
        while (raw[cursor] === ',') {
          cursor++;
          children.push(expression());
          skipSpace();
        }
      }
      if (raw[cursor] !== close) throw new Error('括号不匹配，缺少 ' + close);
      cursor++;
      return { kind: char === '[' ? 'and' : 'or', children };
    }
    const start = cursor;
    while (cursor < raw.length && !'[],()'.includes(raw[cursor])) cursor++;
    const text = raw.slice(start, cursor).trim();
    if (!text) throw new Error('此处需要条件');
    return parseAtom(text);
  }
  try {
    if (!raw.trim()) return { ok: true, ast: { kind: 'raw', text: '' } };
    const ast = expression();
    skipSpace();
    if (cursor !== raw.length) throw new Error('存在多余的括号、逗号或条件');
    return { ok: true, ast };
  } catch (error) {
    return { ok: false, error: (error instanceof Error ? error.message : '无法解析条件') + '（位置 ' + (cursor + 1) + '）', raw };
  }
}

export function serializeConditionExpression(ast: ConditionAst): string {
  switch (ast.kind) {
    case 'and': return '[' + ast.children.map(serializeConditionExpression).join(',') + ']';
    case 'or': return '(' + ast.children.map(serializeConditionExpression).join(',') + ')';
    case 'not': return '!' + serializeConditionExpression(ast.child);
    case 'boolean': return ast.token;
    case 'raw': return ast.text;
    case 'numeric': return ast.token + ast.comparison.operator + ast.comparison.value;
    case 'prefix': return ast.prefix + ast.value + (ast.comparison ? ast.comparison.operator + ast.comparison.value : '');
  }
}

export function describeCondition(ast: ConditionAst): string {
  switch (ast.kind) {
    case 'and': return d.conditions.syntax.andGroup.labelZh;
    case 'or': return d.conditions.syntax.orGroup.labelZh;
    case 'not': return '非 · ' + describeCondition(ast.child);
    case 'raw': return '自定义条件';
    case 'boolean': return d.conditions.booleanTokens.find(item => item.id === ast.token)?.labelZh ?? ast.token;
    case 'numeric': return d.conditions.numericTokens.find(item => item.id === ast.token)?.labelZh ?? ast.token;
    case 'prefix': {
      const family = d.conditions.prefixFamilies.find(item => item.prefix === ast.prefix);
      const label = family && prefixOptions(family.valueSource).find(item => item.id === ast.value)?.labelZh;
      return (family?.labelZh ?? ast.prefix) + ' · ' + (label ?? ast.value);
    }
  }
}

