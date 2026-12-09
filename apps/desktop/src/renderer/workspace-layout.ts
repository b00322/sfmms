export const workspaceLayoutKey = 'sfm.studio.workspaceLayout.v1';
export const workspaceLayoutLimits = {
  outlineWidth: [160, 460],
  inspectorWidth: [240, 620],
  splitRatio: [0.22, 0.78],
} as const;

export function resetWorkspaceLayout() {
  return {
    outlineWidth: 220,
    inspectorWidth: 330,
    splitDirection: 'vertical' as 'vertical' | 'horizontal',
    splitRatio: 0.555,
    swapSplit: false,
    swapSidebars: false,
    outlineCollapsed: false,
    inspectorCollapsed: false,
  };
}

export type WorkspaceLayoutConfig = ReturnType<typeof resetWorkspaceLayout>;

export function clampWorkspaceLayout(input: unknown): WorkspaceLayoutConfig {
  const layout = resetWorkspaceLayout();
  if (!input || typeof input !== 'object') return layout;
  const values = input as Record<string, unknown>;
  for (const key of Object.keys(workspaceLayoutLimits) as (keyof typeof workspaceLayoutLimits)[]) {
    const value = values[key];
    const [min, max] = workspaceLayoutLimits[key];
    if (typeof value === 'number' && Number.isFinite(value)) layout[key] = Math.min(max, Math.max(min, value));
  }
  if (values.splitDirection === 'horizontal') layout.splitDirection = 'horizontal';
  for (const key of ['swapSplit', 'swapSidebars', 'outlineCollapsed', 'inspectorCollapsed'] as const) {
    layout[key] = values[key] === true;
  }
  return layout;
}

export function loadWorkspaceLayout(storage?: Pick<Storage, 'getItem'>): WorkspaceLayoutConfig {
  try {
    return clampWorkspaceLayout(JSON.parse((storage ?? globalThis.localStorage).getItem(workspaceLayoutKey) ?? 'null'));
  } catch {
    return resetWorkspaceLayout();
  }
}

export function saveWorkspaceLayout(layout: WorkspaceLayoutConfig, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? globalThis.localStorage).setItem(workspaceLayoutKey, JSON.stringify(clampWorkspaceLayout(layout)));
  } catch {
    // Keep the active layout usable when storage is unavailable.
  }
}
