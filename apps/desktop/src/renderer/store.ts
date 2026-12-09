import type { V2SpatialPoint } from '../shared/v2-contracts';
import { create } from 'zustand';
import type { Vec3 } from '../shared/contracts';
import type { HealthResult, LoadedMap, NativePoi, ScanResult, Settings } from '../shared/desktop-api';
import { zhCN } from './zh-CN';
import { clampWorkspaceLayout, loadWorkspaceLayout, resetWorkspaceLayout, saveWorkspaceLayout, type WorkspaceLayoutConfig } from './workspace-layout';
export { useI18n } from './i18n';
export { useZones } from './zone-store';

export type Layout = keyof typeof zhCN.layouts;
export type CameraHud = {
  position: Vec3;
  yaw: number;
  groundY: number | null;
  speed: number;
  multiplier: number;
  frames: number;
  triangles: number;
  calls: number;
  frameMs: number;
  visibleLandmarks: number;
  v2Markers?: number;
};
export type ActionPreview = Vec3 & { stage?: string; yaw: number; label: string };
type Stage = 'scan' | 'extract' | 'mesh';
export type ActionHook = 'onMetCondition' | 'onViolateCondition' | 'onComplete';
type CheckpointInspectorTab = 'basic' | 'condition' | 'travelCondition';
type StudioState = {
  npcManagerOpen: boolean;
  v2QuaternionOpen: boolean;
  v2SpatialFocus: V2SpatialPoint | null;
  setNpcManagerOpen(open: boolean): void;
  v2InspectorSectionTab: string;
  setV2InspectorSectionTab(tab: string): void;
  checkpointInspectorTab: CheckpointInspectorTab;
  setCheckpointInspectorTab(tab: CheckpointInspectorTab): void;
  openActionHooks: Record<ActionHook, boolean>;
  setActionHookOpen(hook: ActionHook, open: boolean): void;
  outfitManagerOpen: boolean;
  outfitManagerCallback?: (id: string) => void;
  openOutfitManager(onSaved?: (id: string) => void): void;
  closeOutfitManager(): void;
  layout: Layout;
  workspaceLayout: WorkspaceLayoutConfig;
  updateWorkspaceLayout(patch: Partial<WorkspaceLayoutConfig>): void;
  resetWorkspaceLayout(): void;
  link3D: boolean;
  onlyActiveZone: boolean;
  flowFocus: { trackId: string; uid: string } | null;
  health: HealthResult | null;
  settings: Settings | null;
  scan: ScanResult | null;
  map: LoadedMap | null;
  stage: Stage | null;
  error: string | null;
  walking: boolean;
  speed: number;
  wireframe: boolean;
  landmarks: boolean;
  showPois: boolean;
  showBoundaries: boolean;
  selectedPoi: NativePoi | null;
  locatePoi: { poi: NativePoi } | null;
  hud: CameraHud | null;
  actionPreview: ActionPreview | null;
  setActionPreview(preview: ActionPreview | null): void;
  reset: number;
  setLayout(layout: Layout): void;
  begin(stage: Stage): void;
  scanned(scan: ScanResult, settings: Settings): void;
  extracted(map: LoadedMap): void;
  ready(): void;
  failed(error: unknown): void;
  goToEntry(): void;
  changeSpeed(factor: number): void;
};

export const useStudio = create<StudioState>(set => ({
  npcManagerOpen: false,
  v2QuaternionOpen: false,
  v2SpatialFocus: null,
  setNpcManagerOpen: npcManagerOpen => set({ npcManagerOpen }),
  v2InspectorSectionTab: 'basic',
  setV2InspectorSectionTab: v2InspectorSectionTab => set({ v2InspectorSectionTab }),
  checkpointInspectorTab: 'basic',
  setCheckpointInspectorTab: checkpointInspectorTab => set({ checkpointInspectorTab }),
  openActionHooks: { onMetCondition: false, onViolateCondition: false, onComplete: false },
  setActionHookOpen: (hook, open) => set(state => state.openActionHooks[hook] === open ? state : {
    openActionHooks: { ...state.openActionHooks, [hook]: open },
  }),
  outfitManagerOpen: false,
  openOutfitManager: outfitManagerCallback => set({ outfitManagerOpen: true, outfitManagerCallback }),
  closeOutfitManager: () => set({ outfitManagerOpen: false, outfitManagerCallback: undefined }),
  layout: 'split',
  workspaceLayout: loadWorkspaceLayout(),
  updateWorkspaceLayout: patch => set(state => {
    const workspaceLayout = clampWorkspaceLayout({ ...state.workspaceLayout, ...patch });
    saveWorkspaceLayout(workspaceLayout);
    return { workspaceLayout };
  }),
  resetWorkspaceLayout: () => {
    const workspaceLayout = resetWorkspaceLayout();
    saveWorkspaceLayout(workspaceLayout);
    set({ workspaceLayout });
  },
  link3D: true,
  onlyActiveZone: false,
  flowFocus: null,
  health: null,
  settings: null,
  scan: null,
  map: null,
  stage: null,
  error: null,
  walking: false,
  speed: 1,
  wireframe: false,
  landmarks: false,
  showPois: true,
  showBoundaries: true,
  selectedPoi: null,
  locatePoi: null,
  hud: null,
  actionPreview: null,
  setActionPreview: actionPreview => set({ actionPreview }),
  reset: 0,
  setLayout: layout => set({ layout }),
  begin: stage => set({ stage, error: null }),
  scanned: (scan, settings) => set({ scan, settings, stage: null, map: null, hud: null, walking: false, selectedPoi: null, locatePoi: null }),
  extracted: map => set(state => ({
    map, stage: 'mesh', hud: null, walking: false, selectedPoi: null, locatePoi: null,
    settings: state.settings && { ...state.settings, recentMapId: map.meta.mapId },
  })),
  ready: () => set(state => state.stage === 'mesh' ? { stage: null } : state),
  failed: error => set({ stage: null, error: error instanceof Error ? error.message : String(error) }),
  goToEntry: () => set(state => ({ reset: state.reset + 1 })),
  changeSpeed: factor => set(state => ({ speed: Math.max(0.1, Math.min(8, state.speed * factor)) })),
}));
