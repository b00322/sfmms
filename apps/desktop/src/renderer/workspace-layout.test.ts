import { describe, expect, it, vi } from 'vitest';
import { useStudio } from './store';
import { clampWorkspaceLayout, loadWorkspaceLayout, resetWorkspaceLayout, saveWorkspaceLayout, workspaceLayoutKey } from './workspace-layout';

describe('workspace layout', () => {
  it('clamps all dimensions in both directions', () => {
    expect(clampWorkspaceLayout({ outlineWidth: 0, inspectorWidth: 0, splitRatio: 0 })).toMatchObject({
      outlineWidth: 160, inspectorWidth: 240, splitRatio: 0.22,
    });
    expect(clampWorkspaceLayout({ outlineWidth: 900, inspectorWidth: 900, splitRatio: 0.9 })).toMatchObject({
      outlineWidth: 460, inspectorWidth: 620, splitRatio: 0.78,
    });
  });

  it('defaults invalid fields while retaining valid fields', () => {
    expect(clampWorkspaceLayout({
      outlineWidth: '200', inspectorWidth: Infinity, splitRatio: NaN,
      splitDirection: 'diagonal', swapSplit: 'true', swapSidebars: 1,
      outlineCollapsed: true, inspectorCollapsed: null,
    })).toEqual({ ...resetWorkspaceLayout(), outlineCollapsed: true });
  });

  it('stores direction, position, size and visibility under the versioned key', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    const state = useStudio.getState();
    const config = {
      outlineWidth: 285, inspectorWidth: 280, splitRatio: 0.48, splitDirection: 'horizontal',
      swapSplit: true, swapSidebars: true, outlineCollapsed: true, inspectorCollapsed: true,
    } as const;
    vi.stubGlobal('localStorage', storage);
    try {
      state.updateWorkspaceLayout(config);
      expect(useStudio.getState().workspaceLayout).toEqual(config);
      expect(JSON.parse(values.get(workspaceLayoutKey)!)).toEqual(config);
      expect(loadWorkspaceLayout()).toEqual(config);
      state.resetWorkspaceLayout();
      const defaults = {
        outlineWidth: 220, inspectorWidth: 330, splitRatio: 0.555, splitDirection: 'vertical',
        swapSplit: false, swapSidebars: false, outlineCollapsed: false, inspectorCollapsed: false,
      };
      expect(useStudio.getState().workspaceLayout).toEqual(defaults);
      expect(loadWorkspaceLayout()).toEqual(defaults);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('recovers from missing, corrupt or unavailable storage', () => {
    for (const value of [null, '{', 'true', 'null', '[]']) {
      expect(loadWorkspaceLayout({ getItem: () => value })).toEqual(resetWorkspaceLayout());
    }
    const unavailable = () => { throw new Error('storage unavailable'); };
    expect(loadWorkspaceLayout({ getItem: unavailable })).toEqual(resetWorkspaceLayout());
    expect(() => saveWorkspaceLayout(resetWorkspaceLayout(), { setItem: unavailable })).not.toThrow();
  });
});
