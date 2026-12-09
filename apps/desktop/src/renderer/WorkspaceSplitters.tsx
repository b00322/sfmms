import { useRef, useState, type PointerEvent } from 'react';
import { useStudio } from './store';
import { resetWorkspaceLayout, workspaceLayoutLimits } from './workspace-layout';

type Dimension = keyof typeof workspaceLayoutLimits;

export function WorkspaceSplitter({ dimension, label, axis = 'x', reverse = false }: {
  dimension: Dimension;
  label: string;
  axis?: 'x' | 'y';
  reverse?: boolean;
}) {
  const value = useStudio(state => state.workspaceLayout[dimension]);
  const [active, setActive] = useState(false);
  const drag = useRef<{ id: number; origin: number; value: number; extent: number } | null>(null);
  const [min, max] = workspaceLayoutLimits[dimension];
  const ratio = dimension === 'splitRatio';
  const direction = reverse ? -1 : 1;
  const coordinate = (event: PointerEvent) => axis === 'x' ? event.clientX : event.clientY;
  const update = (next: number) => useStudio.getState().updateWorkspaceLayout({ [dimension]: next });
  const reset = () => update(resetWorkspaceLayout()[dimension]);

  return <div className="workspace-separator" role="separator" tabIndex={0}
    aria-label={label} aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    aria-valuemin={ratio ? min * 100 : min} aria-valuemax={ratio ? max * 100 : max}
    aria-valuenow={ratio ? Math.round(value * 1000) / 10 : value} data-active={active} data-dimension={dimension}
    title={label}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return;
      const gutter = event.currentTarget;
      const panel = gutter.parentElement!;
      const extent = axis === 'x' ? panel.clientWidth - gutter.offsetWidth : panel.clientHeight - gutter.offsetHeight;
      drag.current = { id: event.pointerId, origin: coordinate(event), value, extent: ratio ? Math.max(1, extent) : 1 };
      gutter.focus({ preventScroll: true });
      gutter.setPointerCapture(event.pointerId);
      setActive(true);
      event.preventDefault();
    }}
    onPointerMove={event => {
      const start = drag.current;
      if (start?.id === event.pointerId) update(start.value + direction * (coordinate(event) - start.origin) / start.extent);
    }}
    onLostPointerCapture={event => {
      if (drag.current?.id !== event.pointerId) return;
      drag.current = null;
      setActive(false);
    }}
    onDoubleClick={reset}
    onKeyDown={event => {
      const increase = axis === 'x' ? 'ArrowRight' : 'ArrowDown';
      const decrease = axis === 'x' ? 'ArrowLeft' : 'ArrowUp';
      const step = ratio ? 0.02 : 10;
      if (event.key === increase) update(value + direction * step);
      else if (event.key === decrease) update(value - direction * step);
      else if (event.key === 'Home') update(min);
      else if (event.key === 'End') update(max);
      else if (event.key === 'Enter') reset();
      else return;
      event.preventDefault();
    }}
  />;
}

type DockPane = 'scene' | 'flow' | 'outline' | 'inspector';
const partners: Record<DockPane, DockPane> = { scene: 'flow', flow: 'scene', outline: 'inspector', inspector: 'outline' };

export function useDockTitle(pane: DockPane, enabled: boolean) {
  const drag = useRef<{ id: number; x: number; y: number; target: HTMLElement | null } | null>(null);

  function updateTarget(event: PointerEvent<HTMLElement>) {
    const start = drag.current;
    if (start?.id !== event.pointerId) return;
    const hovered = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-dock-pane]');
    const moved = Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 5;
    const target = moved && hovered?.dataset.dockPane === partners[pane] ? hovered : null;
    if (target !== start.target) {
      start.target?.removeAttribute('data-dock-target');
      target?.setAttribute('data-dock-target', '');
      start.target = target;
    }
  }
  return {
    'data-dock-title': enabled ? '' : undefined,
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!enabled || event.button !== 0 || drag.current) return;
      drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, target: null };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    onPointerMove: updateTarget,
    onPointerUp(event: PointerEvent<HTMLElement>) {
      updateTarget(event);
      if (drag.current?.id !== event.pointerId || !drag.current.target) return;
      const { workspaceLayout, updateWorkspaceLayout } = useStudio.getState();
      updateWorkspaceLayout(pane === 'scene' || pane === 'flow'
        ? { swapSplit: !workspaceLayout.swapSplit }
        : { swapSidebars: !workspaceLayout.swapSidebars });
    },
    onLostPointerCapture(event: PointerEvent<HTMLElement>) {
      if (drag.current?.id !== event.pointerId) return;
      drag.current.target?.removeAttribute('data-dock-target');
      drag.current = null;
    },
  };
}
