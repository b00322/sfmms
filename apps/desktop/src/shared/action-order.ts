function validIndices(length: number, selected: readonly number[]) {
  return [...new Set(selected)].filter(index => Number.isInteger(index) && index >= 0 && index < length)
    .sort((a, b) => a - b);
}

export function moveActionIndices<T>(items: readonly T[], selected: readonly number[], insertIndex: number) {
  const indices = validIndices(items.length, selected);
  const remaining = removeSelectedActions(items, indices);
  const offset = insertIndex - indices.filter(index => index < insertIndex).length;
  remaining.splice(offset, 0, ...indices.map(index => items[index]));
  return { items: remaining, selected: indices.map((_, index) => offset + index) };
}

export function shiftSelectedActions<T>(items: readonly T[], selected: readonly number[], direction: -1 | 1) {
  const indices = validIndices(items.length, selected);
  const next = [...items];
  if (indices[0] === 0 && direction === -1 || indices.at(-1) === items.length - 1 && direction === 1) {
    return { items: next, selected: indices };
  }
  for (const index of direction === -1 ? indices : [...indices].reverse()) {
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
  }
  return { items: next, selected: indices.map(index => index + direction) };
}

export function removeSelectedActions<T>(items: readonly T[], selected: readonly number[]): T[] {
  const indices = new Set(selected);
  return items.filter((_, index) => !indices.has(index));
}
