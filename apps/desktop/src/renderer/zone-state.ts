import type { Vec3 } from '../shared/contracts';
import { clearZoneReferences, findZoneReferences, renameZoneReferences } from '../shared/project-model';
import type { ProjectState, Snapshot, StatePatch } from './project-store';
import { colors, makeArea, type AreaDef, type Shape, type ZoneDef } from './zones';

export type ZoneSnapshot = {
  zones: ZoneDef[];
  selectedZoneId: string | null;
  selectedAreaIndex: number;
  hidden: Record<string, boolean>;
  orientations: Record<string, number>;
};
export type ZoneState = ZoneSnapshot & {
  dragStart: Snapshot | null;
  interactionMode: 'roam' | 'pick';
  pickAction: 'create' | 'move' | 'addArea';
  defaultShape: Shape;
  hit: Vec3 | null;
  dragReadout: string | null;
  focusStage: string | null;
  snapRequest: number;
  select(id: string | null, index?: number): void;
  addAreaAtPoint(stage: string, point: Vec3): void;
  addZone(stage: string, point: Vec3, shape?: Shape): void;
  deleteZone(id: string, unlink?: boolean): void;
  duplicateId(id: string): boolean;
  rename(id: string): boolean;
  updateZone(patch: Pick<ZoneDef, 'label' | 'color' | 'notes'>): void;
  addArea(area: AreaDef): void;
  deleteArea(): void;
  editArea(area: AreaDef, preview?: boolean): void;
  toggleHidden(id: string): void;
  setYaw(yaw: number, preview?: boolean): void;
  beginDrag(): void;
  endDrag(commit: boolean): void;
};

export function initialZones(): ZoneSnapshot {
  return { zones: [], selectedZoneId: null, selectedAreaIndex: 0, hidden: {}, orientations: {} };
}

export function selection(state: ZoneSnapshot) {
  const zone = state.zones.find(item => item.id === state.selectedZoneId);
  return { zone, area: zone?.areas[state.selectedAreaIndex] };
}

function replaceZone(state: ZoneSnapshot, update: (zone: ZoneDef) => ZoneDef) {
  return state.zones.map(zone => zone.id === state.selectedZoneId ? update(zone) : zone);
}

export function zoneState(set: (patch: StatePatch) => void, get: () => ProjectState,
  record: (patch: Partial<Snapshot>) => void, snapshot: (state: ProjectState) => Snapshot): ZoneState {
  return {
    ...initialZones(), dragStart: null,
    interactionMode: 'roam', pickAction: 'create', defaultShape: 'sphere',
    hit: null, dragReadout: null, focusStage: null, snapRequest: 0,
    select: (id, index = 0) => {
      if (!get().dragStart) set(state => ({ selectedZoneId: id, selectedAreaIndex: index,
        selectedTarget: id ? { kind: 'zone', id } : state.selectedTarget.kind === 'zone' ? { kind: 'project' } : state.selectedTarget }));
    },
    addAreaAtPoint(stage, point) {
      const state = get();
      const { zone } = selection(state);
      if (zone) state.addArea(makeArea(state.defaultShape, stage, point));
      else state.addZone(stage, point);
    },
    addZone(stage, point, shape) {
      const state = get();
      let number = 1;
      const name = () => 'zone_' + String(number).padStart(2, '0');
      while (state.zones.some(zone => zone.id === name())) number++;
      const id = name();
      record({ zones: [...state.zones, { id, color: colors[(number - 1) % colors.length],
        areas: [makeArea(shape ?? state.defaultShape, stage, point)] }], selectedZoneId: id, selectedAreaIndex: 0,
        selectedTarget: { kind: 'zone', id } });
    },
    deleteZone(id, unlink = false) {
      const state = get();
      if (!state.zones.some(zone => zone.id === id)) return;
      if (!unlink && findZoneReferences(state.tracks, id).length) return;
      const { [id]: hidden, ...remainingHidden } = state.hidden;
      const { [id]: yaw, ...remainingOrientations } = state.orientations;
      record({ zones: state.zones.filter(zone => zone.id !== id), hidden: remainingHidden,
        tracks: unlink ? clearZoneReferences(state.tracks, id) : state.tracks, orientations: remainingOrientations,
        ...(id === state.selectedZoneId ? { selectedZoneId: null, selectedAreaIndex: 0, selectedTarget: { kind: 'project' } } as const : {}) });
    },
    duplicateId: id => get().zones.some(zone => zone.id === id && id !== get().selectedZoneId),
    rename(raw) {
      const state = get();
      const id = raw.trim();
      const oldId = state.selectedZoneId;
      if (!id || oldId === null || !selection(state).zone || state.dragStart || state.duplicateId(id)) return false;
      if (id === oldId) return true;
      const { [oldId]: hidden, ...remainingHidden } = state.hidden;
      const { [oldId]: yaw, ...remainingOrientations } = state.orientations;
      record({ zones: replaceZone(state, zone => ({ ...zone, id })), selectedZoneId: id,
        selectedTarget: { kind: 'zone', id }, tracks: renameZoneReferences(state.tracks, oldId, id),
        hidden: hidden === undefined ? remainingHidden : { ...remainingHidden, [id]: hidden },
        orientations: yaw === undefined ? remainingOrientations : { ...remainingOrientations, [id]: yaw } });
      return true;
    },
    updateZone(patch) {
      const state = get();
      const { zone } = selection(state);
      if (zone && Object.entries(patch).some(([key, value]) => zone[key as keyof ZoneDef] !== value)) {
        record({ zones: replaceZone(state, item => ({ ...item, ...patch })) });
      }
    },
    addArea(area) {
      const state = get();
      const { zone } = selection(state);
      if (zone) record({ zones: replaceZone(state, item => ({ ...item, areas: [...item.areas, area] })),
        selectedAreaIndex: zone.areas.length });
    },
    deleteArea() {
      const state = get();
      const { zone, area } = selection(state);
      if (zone && area) record({ zones: replaceZone(state, item => ({
        ...item, areas: item.areas.filter((_, index) => index !== state.selectedAreaIndex),
      })), selectedAreaIndex: Math.max(0, Math.min(state.selectedAreaIndex, zone.areas.length - 2)) });
    },
    editArea(area, preview = false) {
      const state = get();
      const selected = selection(state).area;
      if (!selected || JSON.stringify(selected) === JSON.stringify(area)) return;
      const zones = replaceZone(state, zone => ({ ...zone, areas: zone.areas.map((item, index) =>
        index === state.selectedAreaIndex ? area : item) }));
      if (preview && state.dragStart) set({ zones });
      else if (!preview) record({ zones });
    },
    toggleHidden: id => record({ hidden: { ...get().hidden, [id]: !Object.hasOwn(get().hidden, id) || !get().hidden[id] } }),
    setYaw: (yaw, preview = false) => {
      const state = get();
      const id = state.selectedZoneId;
      if (id && selection(state).zone && Number.isFinite(yaw) && orientation(state, id) !== yaw) {
        const start = state.dragStart;
        if (preview && start && yaw === orientation(start, id)) {
          set({ orientations: start.orientations, zones: start.zones });
          return;
        }
        const patch = { orientations: { ...state.orientations, [id]: yaw },
          zones: replaceZone(state, zone => ({ ...zone, extensions: { ...zone.extensions, previewYaw: yaw } })) };
        if (preview && state.dragStart) set(patch);
        else if (!preview) record(patch);
      }
    },
    beginDrag: () => set(state => state.dragStart ? state : { dragStart: snapshot(state) }),
    endDrag(commit) {
      const state = get();
      const before = state.dragStart;
      if (!before) return;
      const clear = { dragStart: null, dragReadout: null };
      if (!commit) set({ ...before, meta: state.meta, ...clear });
      else if (JSON.stringify(before.zones) !== JSON.stringify(state.zones)) {
        set({ ...clear, past: [...state.past, before], future: [] });
      } else set(clear);
    },
  };
}

export const isHidden = (state: ZoneSnapshot, id: string) => Object.hasOwn(state.hidden, id) && state.hidden[id];
export const orientation = (state: ZoneSnapshot, id: string) => Object.hasOwn(state.orientations, id) ? state.orientations[id] : 0;
