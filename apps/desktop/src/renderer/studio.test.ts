import { afterEach, describe, expect, it } from 'vitest';
import { entryCamera, groundProbe, walkStep } from './camera';
import { useProject } from './project-store';
import { useStudio } from './store';
import { v2NodeIntents, v2NodeSummary } from './V2NodeInspector';
import { createDefaultV2Node, createDefaultV2Project, getV2Extensions, getV2NodeConfig } from '../shared/v2-model';
import type { LoadedMap } from '../shared/desktop-api';

function map(mapId: string, sourceType: 'official' | 'mod' = 'official'): LoadedMap {
  return {
    meta: {
      mapId, sourceType,
      defaultCamera: { position: { x: 10, y: 20, z: 30 }, lookAt: { x: 12, y: 20, z: 30 } },
    } as LoadedMap['meta'],
    sceneUrl: 'scene',
    colliderUrl: 'colliders',
    pois: [],
    boundariesUrl: null,
  };
}

afterEach(() => useStudio.setState(useStudio.getInitialState(), true));

describe('viewport state and entry', () => {
  it('defaults to showing all zones and toggles the active-zone preview independently', () => {
    expect(useStudio.getState().onlyActiveZone).toBe(false);
    useStudio.setState({ onlyActiveZone: true });
    expect(useStudio.getState()).toMatchObject({ onlyActiveZone: true, link3D: true });
    useStudio.getState().setLayout('scene');
    expect(useStudio.getState().onlyActiveZone).toBe(true);
    useStudio.setState({ onlyActiveZone: false });
    expect(useStudio.getState().onlyActiveZone).toBe(false);
  });

  it('tracks extraction, first frame, layout and reset independently', () => {
    const store = useStudio.getState();
    store.begin('extract');
    expect(useStudio.getState().stage).toBe('extract');
    const loaded = map('Park');
    store.extracted(loaded);
    expect(useStudio.getState()).toMatchObject({ map: loaded, stage: 'mesh', walking: false });
    store.ready();
    store.setLayout('flow');
    store.goToEntry();
    store.changeSpeed(100);
    expect(useStudio.getState()).toMatchObject({ stage: null, layout: 'flow', reset: 1, speed: 8 });
  });

  it('uses official golden entrances and falls back to the sidecar camera', () => {
    expect(entryCamera(map('ShoppingMall')).position).toEqual({ x: 19.35, y: -6.93, z: 14.48 });
    expect(entryCamera(map('Park')).position).toEqual({ x: 68, y: 51.61, z: 24.14 });
    const other = map('unknown');
    expect(entryCamera(other)).toBe(other.meta.defaultCamera);
  });

  it.each([
    ['Apart', 'official', [0, 3, -0.5, 1, -0.15]],
    ['Convenience', 'official', [2, 4.9, -10, -7, 0.113]],
    ['FashionShop', 'official', [62, 67, -154, -150, 0.075]],
    ['Mansion', 'official', [16, 21, 155, 161, -0.08]],
    ['Park', 'official', [64, 72, 22, 30, 50.01]],
    ['Residence', 'official', [33, 42, -92, -83, -0.0814]],
    ['ShoppingMall', 'official', [17, 22, 12, 16, -8.53]],
    ['StationFront', 'official', [-291, -283, 20, 26, 0.269]],
    ['library', 'mod', [2009, 2015, 2001, 2005, 0.1]],
    ['izakaya', 'mod', [0, 3, -5.5, -3, 0]],
  ] as const)('places %s at eye height within its entrance area', (id, source, limits) => {
    const [minX, maxX, minZ, maxZ, floor] = limits;
    const { position, lookAt } = entryCamera(map(id, source));
    expect(position.x).toBeGreaterThan(minX);
    expect(position.x).toBeLessThan(maxX);
    expect(position.z).toBeGreaterThan(minZ);
    expect(position.z).toBeLessThan(maxZ);
    expect(position.y - floor).toBeCloseTo(1.6, 8);
    expect(Math.hypot(lookAt.x - position.x, lookAt.z - position.z)).toBeCloseTo(1, 8);
  });

  it('uses the extracted camera for a custom bundle even when its ID matches a known map', () => {
    const loaded = map('Park');
    loaded.meta.sourceType = 'customBundle';
    expect(entryCamera(loaded)).toBe(loaded.meta.defaultCamera);
  });
});

describe('grounding', () => {
  const floor = (height: number) => (_x: number, _z: number, top: number, bottom: number) =>
    height <= top && height >= bottom ? height : null;

  it('prioritizes colliders and falls back to render geometry', () => {
    expect(walkStep(groundProbe(floor(2), floor(2.15)), 0, 0, 2)).toBe(3.6);
    expect(walkStep(groundProbe(floor(7), floor(2.15)), 0, 0, 2)).toBeCloseTo(3.75);
  });

  it('accepts small steps in both directions and blocks large rises or drops', () => {
    expect(walkStep(floor(2.3), 0, 0, 2)).toBeCloseTo(3.9);
    expect(walkStep(floor(1.7), 0, 0, 2)).toBeCloseTo(3.3);
    expect(walkStep(floor(5), 0, 0, 2)).toBeNull();
    expect(walkStep(floor(0), 0, 0, 2)).toBeNull();
  });
});

it('retains inspector tab and independently open hooks when selecting other targets', () => {
  const studio = useStudio.getState();
  expect(studio.checkpointInspectorTab).toBe('basic');
  expect(studio.openActionHooks).toEqual({ onMetCondition: false, onViolateCondition: false, onComplete: false });
  studio.setCheckpointInspectorTab('condition');
  studio.setActionHookOpen('onComplete', true);
  studio.setActionHookOpen('onViolateCondition', true);
  studio.setActionHookOpen('onViolateCondition', false);
  const project = useProject.getState();
  project.addCheckpoint('track_main');
  const checkpoint = useProject.getState().selectedTarget;
  expect(checkpoint.kind).toBe('checkpoint');
  project.selectTarget({ kind: 'track', id: 'track_main' });
  project.selectTarget(checkpoint);
  expect(useStudio.getState()).toMatchObject({
    checkpointInspectorTab: 'condition',
    openActionHooks: { onMetCondition: false, onViolateCondition: false, onComplete: true },
  });
});


it('sets and clears a transient action target preview', () => {
  const state = useStudio.getState;
  expect(state().actionPreview).toBeNull();
  const preview = { stage: 'BarberShop', x: 12, y: 0, z: 4, yaw: 90, label: '传送目标' };
  state().setActionPreview(preview);
  expect(state().actionPreview).toEqual(preview);
  state().setActionPreview(null);
  expect(state().actionPreview).toBeNull();
});

describe('V2 editor presentation', () => {
  it('provides a grouped intent and usable summary for every supported node', () => {
    expect(v2NodeIntents.map(intent => intent.id)).toEqual([
      'objective', 'chat', 'npc', 'interact', 'subtitle', 'orgasmEdge', 'stageWarp', 'actionStep', 'rawCode',
    ]);
    expect(v2NodeIntents.every(intent => intent.category && intent.help && intent.label.includes('（'))).toBe(true);
    expect(v2NodeSummary(createDefaultV2Node('chat'))).toBe('0 条短信 · 阻塞等待');
    expect(v2NodeSummary(createDefaultV2Node('stageWarp', { stage: 'Park' }))).toBe('Park');
    expect(v2NodeSummary({ nodeType: 'rawCode', code: 'line1\r\nline2', autoContinue: true })).toBe('2 行 .code');
    expect(v2NodeSummary({ nodeType: 'subtitle', lines: [
      { id: 'first', text: 'First', delaySec: 0, durationSec: 4 },
      { id: 'second', text: 'Second', delaySec: 1, durationSec: 2 },
    ], waitForCompletion: true })).toContain('7.0 秒');
  });

  it('preserves the inspector section and advanced disclosure across selection and layout changes', () => {
    expect(useStudio.getState().v2QuaternionOpen).toBe(false);
    useStudio.getState().setV2InspectorSectionTab('actions');
    useStudio.setState({ v2QuaternionOpen: true });
    useProject.getState().selectTarget({ kind: 'project' });
    useStudio.getState().setLayout('flow');
    expect(useStudio.getState()).toMatchObject({ v2InspectorSectionTab: 'actions', v2QuaternionOpen: true });
  });
});

it('clears a deleted NPC template reference and restores both records in one undo', () => {
  const previous = useProject.getState();
  try {
    previous.loadProject(createDefaultV2Project());
    const [track] = useProject.getState().tracks;
    const templateId = previous.addNpcTemplate({
      name: '联络人', avatarType: 'NewFemale', body: 0, face: 0, hair: 0, size: 1, skipStrangeness: true,
    });
    expect(templateId).toBeTruthy();
    expect(previous.updateCheckpointV2(track.id, track.checkpoints[0].uid, {
      ...createDefaultV2Node('npc'), templateId,
    })).toBe(true);
    expect(previous.deleteNpcTemplate(templateId!)).toBe(true);
    const currentNode = () => getV2NodeConfig(useProject.getState().tracks[0].checkpoints[0]);
    expect(currentNode()).toMatchObject({ templateId: null });
    expect(getV2Extensions(useProject.getState())?.npcCatalog).toEqual([]);
    previous.undo();
    expect(currentNode()).toMatchObject({ templateId });
    expect(getV2Extensions(useProject.getState())?.npcCatalog).toMatchObject([{ id: templateId }]);
  } finally {
    useProject.setState(previous);
  }
});
