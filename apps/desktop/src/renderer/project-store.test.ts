import { beforeEach, expect, it } from 'vitest';
import v2Sample from '../../../../tests/fixtures/sample_v2_project.sfmproj.json';
import { createDefaultV2Node, createDefaultV2Project, getV2Extensions, getV2NodeConfig } from '../shared/v2-model';
import sample from '../../../../tests/fixtures/sample_project.sfmproj.json';
import { findZoneReferences, createDefaultProject, parseProjectJson, serializeProject } from '../shared/project-ir';
import { computeGroupBounds, readTrackFlowGroups } from '../shared/flow-groups';
import { validateProject } from '../shared/validation';
import { currentProject, useProject } from './project-store';
import { orientation, selection, useZones } from './zone-store';
import { areaAnchor, moveArea, type SpatialArea } from './zones';

const state = useProject.getState;
const point = { x: 1, y: 2, z: 3 };

it('round trips V2 extensions and restores NPC and variable edits through history', () => {
  const project = parseProjectJson(JSON.stringify(v2Sample));
  state().loadProject(project, 'sample-v2.sfmproj.json');
  expect(currentProject().v2Extensions).toEqual(project.v2Extensions);
  const original = getV2Extensions(currentProject())!;
  expect(state().updateV2Extensions({ prefix: 'invalid!' })).toBe(false);
  expect(state().updateV2Meta({ title: { Sc: '新标题' } })).toBe(true);
  expect(state().updateV2CompilerOptions({ enableDebugLog: true })).toBe(true);
  const npc = state().addNpcTemplate({
    id: 'new_npc', name: '邻居', avatarType: 'NewMale', body: 0, face: 0, hair: 0, size: 1, skipStrangeness: true,
  })!;
  const variable = state().addV2Variable({ name: 'points', scope: 'save', valueType: 'number', defaultValue: 0 })!;
  expect(state().updateNpcTemplate(npc, { name: '联络员' })).toBe(true);
  expect(state().updateV2Variable(variable, { defaultValue: 3 })).toBe(true);
  const beforeDelete = getV2Extensions(currentProject())!;
  expect(beforeDelete.npcCatalog.at(-1)?.name).toBe('联络员');
  expect(beforeDelete.variables.at(-1)?.defaultValue).toBe(3);
  expect(state().deleteNpcTemplate(npc)).toBe(true);
  expect(state().deleteV2Variable(variable)).toBe(true);
  expect(state().dirty).toBe(true);
  state().undo();
  state().undo();
  expect(getV2Extensions(currentProject())).toEqual(beforeDelete);
  state().redo();
  expect(getV2Extensions(currentProject())?.npcCatalog.some(item => item.id === npc)).toBe(false);
  state().redo();
  expect(getV2Extensions(currentProject())?.variables.some(item => item.id === variable)).toBe(false);
  const saved = parseProjectJson(serializeProject(currentProject()));
  expect(saved.v2Extensions).toMatchObject({
    meta: { title: { Sc: '新标题' } }, compilerOptions: { enableDebugLog: true },
  });
  state().loadProject(createDefaultProject());
  expect(currentProject().v2Extensions).toEqual({});
  state().loadProject(saved);
  expect(currentProject().v2Extensions).toEqual(saved.v2Extensions);
  expect(original).toEqual(project.v2Extensions);
});

it.each([
  ['choice', 'choice:primary'],
  ['interactOption', 'interact:primary'],
] as const)('inserts a node into a %s branch with one undo entry', (kind, handle) => {
  const project = createDefaultV2Project();
  const [track] = project.tracks;
  state().loadProject(project);
  const first = state().addV2Checkpoint(track.id, kind === 'choice' ? 'chat' : 'interact')!;
  const last = state().addV2Checkpoint(track.id, 'subtitle', { x: 900, y: 150 })!;
  const getNode = (uid: string) => state().tracks[0].checkpoints.find(node => node.uid === uid)!;
  const lastId = getNode(last).id;
  const config = kind === 'choice'
    ? { ...createDefaultV2Node('chat'), choices: [
      { id: 'primary', buttonText: '继续' }, { id: 'secondary', buttonText: '跳过', nextCheckpointId: lastId },
    ] }
    : { ...createDefaultV2Node('interact'), options: [
      { id: 'primary', label: '继续' }, { id: 'secondary', label: '跳过', nextCheckpointId: lastId },
    ] };
  const branches = () => {
    const node = getV2NodeConfig(getNode(first));
    return node?.nodeType === 'chat' ? node.choices : node?.nodeType === 'interact' ? node.options : undefined;
  };
  expect(state().updateCheckpointV2(track.id, first, config)).toBe(true);
  state().connectBranchCheckpoint(track.id, first, handle, last);
  expect(branches()?.[0].nextCheckpointId).toBe(lastId);
  state().disconnectBranchCheckpoint(track.id, first, handle);
  expect(branches()?.[0].nextCheckpointId).toBeNull();
  state().undo();
  const pastLength = state().past.length;
  const inserted = state().insertCheckpointOnBranch(track.id, first, handle, last)!;
  expect(state().past).toHaveLength(pastLength + 1);
  expect(getNode(inserted)).toMatchObject({ nextCheckpoint: { selectorType: 'SpecificId', id: lastId },
    v2: { nodeType: 'objective' } });
  expect(branches()?.map(option => option.nextCheckpointId)).toEqual([getNode(inserted).id, lastId]);
  expect(() => serializeProject(currentProject())).not.toThrow();
  state().undo();
  expect(getNode(inserted)).toBeUndefined();
  expect(branches()?.map(option => option.nextCheckpointId)).toEqual([lastId, lastId]);
  state().redo();
  expect(getNode(inserted)).toBeDefined();
  state().updateCheckpoint(track.id, last, { id: 'renamed' });
  expect(branches()?.[1].nextCheckpointId).toBe('renamed');
  expect(getNode(inserted).nextCheckpoint?.id).toBe('renamed');
  state().deleteCheckpoint(track.id, last);
  expect(branches()?.[1].nextCheckpointId).toBeNull();
  expect(getNode(inserted).nextCheckpoint).toBeNull();
  state().deleteCheckpoint(track.id, inserted);
  expect(branches()?.[0].nextCheckpointId).toBeNull();
});

it('converts V2 node types while preserving checkpoint identity, layout and spatial position', () => {
  const project = createDefaultV2Project();
  const trackId = project.tracks[0].id;
  state().loadProject(project);
  const uid = state().addV2Checkpoint(trackId, 'interact', { x: 40, y: 90 })!;
  const config = createDefaultV2Node('interact', { stage: 'Park', point: { ...point, yaw: 90 } });
  state().updateCheckpointV2(trackId, uid, config);
  const before = state().tracks[0].checkpoints.at(-1)!;
  expect(state().convertCheckpointV2Type(trackId, uid, 'stageWarp')).toBe(true);
  const after = state().tracks[0].checkpoints.at(-1)!;
  expect(after).toMatchObject({ uid, id: before.id, position2d: before.position2d,
    v2: { nodeType: 'stageWarp', destination: config.point } });
  state().undo();
  expect(state().tracks[0].checkpoints.at(-1)).toBe(before);
});

it('adds a picked area to the selected zone and creates a zone when none is selected', () => {
  useZones.setState({ pickAction: 'addArea', defaultShape: 'sphere' });
  state().addAreaAtPoint('Park', point);
  const zoneId = state().selectedZoneId;
  expect(zoneId).toBe('zone_01');
  const secondPoint = { x: 8, y: 9, z: 10 };
  state().addAreaAtPoint('Park', secondPoint);
  expect(state().zones).toHaveLength(1);
  expect(state().selectedZoneId).toBe(zoneId);
  expect(state().selectedAreaIndex).toBe(1);
  expect(selection(state()).area).toMatchObject({ type: 'sphere', stage: 'Park', ...secondPoint });
  state().undo();
  expect(state().zones[0].areas).toHaveLength(1);
  state().redo();
  expect(state().zones[0].areas).toHaveLength(2);
});

it('undoes a committed numeric step and records a full live scrub once', () => {
  state().addZone('Park', point, 'sphere');
  const area = selection(state()).area!;
  if (area.type !== 'sphere') throw new Error('Expected sphere');
  state().editArea({ ...area, x: 1.01 });
  state().undo();
  expect(selection(state()).area).toMatchObject({ x: 1 });
  state().redo();
  expect(selection(state()).area).toMatchObject({ x: 1.01 });
  const historyLength = state().past.length;
  state().beginDrag();
  state().editArea({ ...area, x: 2 }, true);
  state().editArea({ ...area, x: 3 }, true);
  expect(selection(state()).area).toMatchObject({ x: 3 });
  expect(state().past).toHaveLength(historyLength);
  state().endDrag(true);
  expect(state().past).toHaveLength(historyLength + 1);
  state().undo();
  expect(selection(state()).area).toMatchObject({ x: 1.01 });
  state().redo();
  expect(selection(state()).area).toMatchObject({ x: 3 });
  state().beginDrag();
  state().editArea({ ...area, x: 4 }, true);
  state().endDrag(false);
  expect(selection(state()).area).toMatchObject({ x: 3 });
  expect(state().past).toHaveLength(historyLength + 1);
});

beforeEach(() => state().loadProject(createDefaultProject()));

it('管理轨道与复用子条件，拦截重复 ID 和文件名，至少保留一条轨道', () => {
  state().deleteTrack('track_main');
  expect(state().tracks).toHaveLength(1);
  state().addTrack();
  const id = state().activeTrackId!;
  expect(state().selectedTarget).toEqual({ kind: 'track', id });
  expect(state().updateTrack(id, { fileName: 'MAIN.JSON' })).toBe(false);
  expect(state().updateTrack(id, { title: '支线', fileName: 'side.json', enabled: false, zoneIdsFilter: [] })).toBe(true);
  state().toggleTrackHidden(id);
  state().addSubcondition(id);
  state().addSubcondition(id);
  const [first, second] = state().tracks[1].subconditions;
  expect(state().updateSubcondition(id, second.id, { id: first.id })).toBe(false);
  expect(state().updateSubcondition(id, first.id, { id: 'first', condition: 'example' })).toBe(true);
  state().deleteSubcondition(id, second.id);
  expect(state().tracks[1]).toMatchObject({ title: '支线', enabled: false, subconditions: [{ id: 'first', condition: 'example' }] });
  state().deleteTrack(id);
  expect(state().hiddenTrackIds).toEqual([]);
  expect(state().activeTrackId).toBe('track_main');
  state().undo();
  expect(state().tracks[1].subconditions).toEqual([{ id: 'first', condition: 'example' }]);
  expect(state().hiddenTrackIds).toEqual([id]);
});

it('重命名级联、保护被引用 Zone，且解绑删除和撤销原子进行', () => {
  const project = parseProjectJson(JSON.stringify(sample));
  const zoneId = 'library_lobby';
  for (const track of project.tracks) {
    track.zoneIdsFilter = [zoneId];
    const node = track.checkpoints[0];
    node.zoneId = zoneId;
    node.condition = { itemConditions: [{ type: 'item', zone: zoneId }] };
    node.travelCondition = { itemConditions: [{ type: 'item', zone: zoneId }] };
  }
  const referenceCount = findZoneReferences(project.tracks, zoneId).length;
  expect(referenceCount).toBe(9);
  state().loadProject(project);
  useZones.getState().select(zoneId);
  expect(useZones.getState().rename('new_library')).toBe(true);
  expect(findZoneReferences(state().tracks, zoneId)).toHaveLength(0);
  expect(findZoneReferences(state().tracks, 'new_library')).toHaveLength(referenceCount);
  state().deleteZone('new_library');
  expect(state().zones.find(zone => zone.id === 'new_library')).toBeDefined();
  state().deleteZone('new_library', true);
  expect(findZoneReferences(state().tracks, 'new_library')).toHaveLength(0);
  expect(state().zones.find(zone => zone.id === 'new_library')).toBeUndefined();
  expect(validateProject(currentProject())).toBe(true);
  state().undo();
  expect(state().selectedZoneId).toBe('new_library');
  expect(findZoneReferences(state().tracks, 'new_library')).toHaveLength(referenceCount);
  state().undo();
  expect(state().tracks).toBe(project.tracks);
  expect(state().dirty).toBe(false);
});

it('统一撤销轨道、Zone 拖拽和子条件，加载工程清除历史并恢复预览朝向', () => {
  const baseline = currentProject();
  state().addTrack();
  const trackId = state().activeTrackId!;
  state().addZone('Park', point);
  const zoneId = state().selectedZoneId!;
  const selected = () => selection(state()).area as SpatialArea;
  state().setYaw(30);
  state().beginDrag();
  state().editArea(moveArea(selected(), { ...point, x: 8 }), true);
  state().editArea(moveArea(selected(), { ...point, x: 12 }), true);
  state().endDrag(true);
  state().addSubcondition(trackId);
  expect(state().spatialCatalog.zones).toBe(useZones.getState().zones);
  expect(state().past).toHaveLength(5);
  useZones.getState().undo();
  expect(state().tracks[1].subconditions).toEqual([]);
  useZones.getState().undo();
  expect(areaAnchor(selected())).toEqual(point);
  state().redo();
  expect(areaAnchor(selected()).x).toBe(12);
  state().redo();
  expect(state().tracks[1].subconditions).toHaveLength(1);
  const persisted = parseProjectJson(serializeProject(currentProject()));
  for (let count = 0; count < 5; count++) state().undo();
  expect(currentProject()).toEqual(baseline);
  expect(state().dirty).toBe(false);
  state().loadProject(persisted, 'example.sfmproj.json');
  expect(state().zones).toBe(persisted.spatialCatalog.zones);
  expect(state().past).toEqual([]);
  expect(state().future).toEqual([]);
  expect(state().filePath).toBe('example.sfmproj.json');
  expect(orientation(useZones.getState(), zoneId)).toBe(30);
  expect(state().dirty).toBe(false);
  useProject.setState({ spatialCatalog: baseline.spatialCatalog });
  expect(useZones.getState().zones).toBe(baseline.spatialCatalog.zones);
});

it('异步保存保留后续编辑，撤销到保存版本时清除脏标记', () => {
  state().updateMeta({ author: '已保存' });
  const request = currentProject();
  state().updateMeta({ author: '编辑中' });
  state().markSaved('example.sfmproj.json', request, '2026-12-08T00:00:00Z');
  expect(state().meta.author).toBe('编辑中');
  expect(state().dirty).toBe(true);
  state().undo();
  expect(state().meta.author).toBe('已保存');
  expect(state().meta.updatedAt).toBe('2026-12-08T00:00:00Z');
  expect(state().dirty).toBe(false);
});

it('新增绑定选中 Zone、复制深层数据并在一次更新中级联 ID 与清理主跳转', () => {
  state().loadProject(parseProjectJson(JSON.stringify(sample)));
  const id = 'track_main';
  const nodes = () => state().tracks[0].checkpoints;
  const [start, library] = nodes();
  state().select('mall_entry');
  state().addCheckpoint(id, { label: 'Branch' });
  const branch = nodes()[2];
  expect(branch.zoneId).toBe('mall_entry');
  expect(state().selectedTarget).toEqual({ kind: 'checkpoint', trackId: id, uid: branch.uid });
  state().duplicateCheckpoint(id, start.uid);
  const copy = nodes()[3];
  expect(copy.uid).not.toBe(start.uid);
  expect(copy.id).not.toBe(start.id);
  expect(copy.position2d).not.toEqual(start.position2d);
  expect(copy.condition).toEqual(start.condition);
  expect(copy.condition?.onComplete).not.toBe(start.condition?.onComplete);
  const before = state().past.length;
  expect(state().updateCheckpoint(id, library.uid, { id: 'start' })).toBe(false);
  expect(state().past).toHaveLength(before);
  expect(state().updateCheckpoint(id, library.uid, { id: 'renamed' })).toBe(true);
  expect(nodes()[0].nextCheckpoint).toEqual({ selectorType: 'SpecificId', id: 'renamed' });
  state().connectTrackCheckpoints(id, start.uid, branch.uid);
  const branchId = nodes()[2].id;
  expect(nodes()[0].nextCheckpoint).toEqual({ selectorType: 'RandomId', ids: ['renamed', branchId] });
  state().deleteCheckpoint(id, library.uid);
  expect(nodes()[0].nextCheckpoint).toEqual({ selectorType: 'SpecificId', id: branchId });
  expect(copy.nextCheckpoint).toEqual({ selectorType: 'SpecificId', id: 'lib_check' });
  expect(nodes().find(node => node.uid === copy.uid)?.nextCheckpoint).toBeNull();
  state().disconnectTrackCheckpoints(id, start.uid, branch.uid);
  expect(nodes()[0].nextCheckpoint).toBeNull();
  state().undo();
  expect(nodes()[0].nextCheckpoint).toEqual({ selectorType: 'SpecificId', id: branchId });
  state().undo();
  expect(nodes()[0].nextCheckpoint).toEqual({ selectorType: 'RandomId', ids: ['renamed', branchId] });
  expect(validateProject(currentProject())).toBe(true);
});

it('一次提交多个拖拽坐标，撤销和重做恢复整批位置，支持顺序与排版历史', () => {
  state().loadProject(parseProjectJson(JSON.stringify(sample)));
  const id = 'track_main';
  const nodes = () => state().tracks[0].checkpoints;
  const [first, second] = nodes();
  const positions = [{ x: 140, y: 15 }, { x: 500, y: 275 }];
  state().moveCheckpoints(id, [first, second].map((node, index) => ({ uid: node.uid, position2d: positions[index] })));
  expect(state().past).toHaveLength(1);
  expect(nodes().map(node => node.position2d)).toEqual(positions);
  state().undo();
  expect(nodes()).toEqual([first, second]);
  state().redo();
  expect(nodes().map(node => node.position2d)).toEqual(positions);
  state().reorderCheckpoint(id, second.uid, 'up');
  expect(nodes().map(node => node.uid)).toEqual([second.uid, first.uid]);
  state().undo();
  state().autoLayoutTrack(id);
  expect(nodes().map(node => node.position2d)).toEqual([{ x: 0, y: 0 }, { x: 320, y: 0 }]);
  expect(state().past).toHaveLength(2);
  state().undo();
  expect(nodes().map(node => node.position2d)).toEqual(positions);
});

it('撤销并重做工程套装增删', () => {
  const parts = ['m_cosplay_bunny_ear'];
  const id = state().addOutfitPreset({ name: '自定义', parts })!;
  expect(state().outfitPresets).toEqual([{ id, name: '自定义', parts }]);
  expect(state().outfitPresets[0].parts).not.toBe(parts);
  state().deleteOutfitPreset(id);
  expect(state().outfitPresets).toEqual([]);
  state().undo();
  expect(state().outfitPresets[0].id).toBe(id);
  state().undo();
  expect(state().outfitPresets).toEqual([]);
  state().redo();
  expect(state().outfitPresets[0].id).toBe(id);
  state().redo();
  expect(state().outfitPresets).toEqual([]);
});

it('逐步撤销并重做到达条件、途经条件及违例动作', () => {
  const trackId = state().activeTrackId!;
  state().addCheckpoint(trackId);
  const node = () => state().tracks[0].checkpoints[0];
  const uid = node().uid;
  const condition = { condition: '[Exposed_Front,Ecstasy>=0.5]' };
  const travelCondition = { condition: '!Exposed_All', onViolateCondition: [{ type: 'setCheckpoint', params: { selectortype: 'NextIndex' } }] };
  state().updateCheckpoint(trackId, uid, { condition });
  state().updateCheckpoint(trackId, uid, { travelCondition });
  state().updateCheckpoint(trackId, uid, { travelCondition: null });
  state().undo();
  expect(node().travelCondition).toEqual(travelCondition);
  state().undo();
  expect(node().travelCondition).toBeUndefined();
  state().undo();
  expect(node().condition).toBeUndefined();
  state().redo();
  expect(node().condition).toEqual(condition);
  state().redo();
  expect(node().travelCondition).toEqual(travelCondition);
  state().redo();
  expect(node().travelCondition).toBeNull();
});

it('creates a checkpoint from a shared Zone and restores selection in one undo/redo', () => {
  state().addZone('BarberShop', point);
  const zone = state().zones[0];
  state().addCheckpoint('track_main', { zoneId: zone.id });
  state().addTrack();
  const trackId = state().activeTrackId!;
  state().select(zone.id);
  state().addCheckpoint(trackId, { zoneId: zone.id });
  const picked = state().selectedTarget;
  expect(picked.kind).toBe('checkpoint');
  expect(state().tracks.map(track => track.checkpoints[0].zoneId)).toEqual([zone.id, zone.id]);
  state().undo();
  expect(state().selectedTarget).toEqual({ kind: 'zone', id: zone.id });
  expect(state().tracks[1].checkpoints).toHaveLength(0);
  state().redo();
  expect(state().selectedTarget).toEqual(picked);
  expect(state().tracks[1].checkpoints[0].zoneId).toBe(zone.id);
  state().select(zone.id);
  expect(state().rename('shared')).toBe(true);
  expect(state().tracks.map(track => track.checkpoints[0].zoneId)).toEqual(['shared', 'shared']);
  state().undo();
  expect(state().tracks.map(track => track.checkpoints[0].zoneId)).toEqual([zone.id, zone.id]);
});

it('creates, edits and deletes custom outfits with consistent undo and redo', () => {
  const parts = ['m_cosplay_bunny_ear'];
  expect(state().addOutfitPreset({ name: ' ', parts })).toBeNull();
  const id = state().addOutfitPreset({ name: ' 初版 ', parts })!;
  const initial = { id, name: '初版', parts };
  expect(state().outfitPresets).toEqual([initial]);
  expect(state().updateOutfitPreset('missing', { name: '无效' })).toBe(false);
  expect(state().updateOutfitPreset(id, { name: '' })).toBe(false);
  expect(state().updateOutfitPreset(id, { parts: [] })).toBe(false);
  expect(state().updateOutfitPreset(id, { parts: ['unknown'] })).toBe(false);
  const patch = { name: '修订', parts: ['m_cosplay_maid_apron'], unequipAllFirst: true };
  expect(state().updateOutfitPreset(id, patch)).toBe(true);
  const updated = { id, ...patch };
  expect(state().outfitPresets).toEqual([updated]);
  state().deleteOutfitPreset(id);
  expect(state().outfitPresets).toEqual([]);
  state().undo();
  expect(state().outfitPresets).toEqual([updated]);
  state().undo();
  expect(state().outfitPresets).toEqual([initial]);
  state().undo();
  expect(state().outfitPresets).toEqual([]);
  for (const expected of [[initial], [updated], []]) {
    state().redo();
    expect(state().outfitPresets).toEqual(expected);
  }
});

it('records group create, update, whole-frame movement, and dissolution in undo history', () => {
  state().loadProject(parseProjectJson(JSON.stringify(sample)));
  const initial = state().tracks[0];
  const [first, second] = initial.checkpoints;
  const track = () => state().tracks[0];
  const groups = () => readTrackFlowGroups(track());
  const id = state().createFlowGroup(initial.id, { memberUids: [first.uid] })!;
  const [group] = groups();
  state().undo();
  expect(groups()).toEqual([]);
  state().redo();
  expect(groups()).toEqual([group]);
  state().updateFlowGroup(initial.id, id, { title: '巡检', color: '#b59bf3', width: 510 });
  expect(groups()[0]).toMatchObject({ title: '巡检', color: '#b59bf3', width: 510 });
  state().undo();
  expect(groups()).toEqual([group]);
  state().redo();
  const previous = track();
  const history = state().past.length;
  state().moveFlowGroup(initial.id, id, { x: group.x + 75, y: group.y - 10 });
  expect(state().past).toHaveLength(history + 1);
  expect(track().checkpoints[0].position2d).toEqual({ x: first.position2d.x + 75, y: first.position2d.y - 10 });
  expect(track().checkpoints[1]).toEqual(second);
  const moved = track();
  state().undo();
  expect(track()).toEqual(previous);
  state().redo();
  expect(track()).toEqual(moved);
  state().deleteFlowGroup(initial.id, id);
  expect(groups()).toEqual([]);
  expect(track().checkpoints).toEqual(moved.checkpoints);
  state().undo();
  expect(track()).toEqual(moved);
  state().redo();
  expect(groups()).toEqual([]);
  expect(track().checkpoints).toEqual(moved.checkpoints);
});

it('refits groups after auto-layout and prunes checkpoint references in the deletion transaction', () => {
  state().loadProject(parseProjectJson(JSON.stringify(sample)));
  const { id, checkpoints } = state().tracks[0];
  const [first] = checkpoints;
  state().createFlowGroup(id, { memberUids: [first.uid] });
  state().moveFlowGroup(id, 'group_1', { x: 1500, y: 1200 }, false);
  state().autoLayoutTrack(id);
  const laidOut = state().tracks[0];
  expect(readTrackFlowGroups(laidOut)[0]).toMatchObject(computeGroupBounds(laidOut.checkpoints, [first.uid]));
  state().deleteCheckpoint(id, first.uid);
  expect(readTrackFlowGroups(state().tracks[0])).toMatchObject([{ memberUids: [] }]);
  state().undo();
  expect(state().tracks[0]).toEqual(laidOut);
});

function checkFlowHistory(before: ReturnType<typeof state>['tracks'][number], previousSteps: number) {
  const after = state().tracks[0];
  expect(state().past).toHaveLength(previousSteps + 1);
  state().undo();
  expect(state().tracks[0]).toBe(before);
  state().redo();
  expect(state().tracks[0]).toBe(after);
}

it.each([null, { selectorType: 'NextIndex' as const }])('splits a sequential edge (%j) and shifts its target and right neighbors', selector => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { zoneId: 'zone_inherited', nextCheckpoint: selector, position2d: { x: 0, y: 10 } });
  state().addCheckpoint(trackId, { position2d: { x: 320, y: 30 } });
  state().addCheckpoint(trackId, { position2d: { x: 640, y: 0 } });
  const before = state().tracks[0];
  const [source, target, neighbor] = before.checkpoints;
  const steps = state().past.length;
  const uid = state().insertCheckpointBetween(trackId, source.uid, target.uid, 'nextIndex');
  expect(uid).toBeTruthy();
  expect(state().tracks[0].checkpoints).toEqual([
    source, { uid, label: '新节点', id: null, zoneId: 'zone_inherited', position2d: { x: 320, y: 20 }, nextCheckpoint: null },
    { ...target, position2d: { x: 640, y: 30 } }, { ...neighbor, position2d: { x: 960, y: 0 } },
  ]);
  expect(state().selectedTarget).toEqual({ kind: 'checkpoint', trackId, uid });
  checkFlowHistory(before, steps);
  expect(state().selectedTarget).toEqual({ kind: 'checkpoint', trackId, uid });
});

it('splits a SpecificId jump with a unique ID at the midpoint and preserves the original destination', () => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { id: 'cp_01', nextCheckpoint: { selectorType: 'SpecificId', id: 'target' } });
  state().addCheckpoint(trackId, { position2d: { x: 320, y: 200 } });
  state().addCheckpoint(trackId, { id: 'target', position2d: { x: 701, y: 35 } });
  const before = state().tracks[0];
  const [source, middle, target] = before.checkpoints;
  const steps = state().past.length;
  const uid = state().insertCheckpointBetween(trackId, source.uid, target.uid, 'specific');
  const [updatedSource, inserted, unchangedMiddle, unchangedTarget] = state().tracks[0].checkpoints;
  expect(inserted).toMatchObject({ uid, position2d: { x: 351, y: 18 },
    nextCheckpoint: { selectorType: 'SpecificId', id: target.id } });
  expect(inserted.id).toBeTruthy();
  expect(before.checkpoints.map(node => node.id)).not.toContain(inserted.id);
  expect(updatedSource.nextCheckpoint).toEqual({ selectorType: 'SpecificId', id: inserted.id });
  expect(unchangedMiddle).toBe(middle);
  expect(unchangedTarget).toBe(target);
  checkFlowHistory(before, steps);
});

it.each(['before', 'after'] as const)('inserts %s an anchor and expands the frame of shifted members in one step', where => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { zoneId: 'zone_inherited' });
  state().addCheckpoint(trackId);
  const [anchor, target] = state().tracks[0].checkpoints;
  state().createFlowGroup(trackId, { memberUids: [anchor.uid, target.uid] });
  const before = state().tracks[0];
  const [originalGroup] = readTrackFlowGroups(before);
  const steps = state().past.length;
  const uid = state().insertCheckpointRelative(trackId, anchor.uid, where);
  const after = state().tracks[0];
  expect(after.checkpoints.map(node => node.uid)).toEqual(
    where === 'before' ? [uid, anchor.uid, target.uid] : [anchor.uid, uid, target.uid]);
  expect(after.checkpoints.map(node => node.position2d.x)).toEqual([0, 320, 640]);
  expect(after.checkpoints.find(node => node.uid === uid)?.zoneId).toBe('zone_inherited');
  expect(readTrackFlowGroups(after)).toEqual([{ ...originalGroup, width: originalGroup.width + 320 }]);
  checkFlowHistory(before, steps);
});

it('inserts after a jump without rewiring it and appends after the final node', () => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { nextCheckpoint: { selectorType: 'SpecificId', id: 'target' } });
  state().addCheckpoint(trackId, { id: 'target' });
  const before = state().tracks[0];
  const [source, target] = before.checkpoints;
  const steps = state().past.length;
  const uid = state().insertCheckpointRelative(trackId, source.uid, 'after');
  expect(state().tracks[0].checkpoints.map(node => [node.uid, node.position2d.x]))
    .toEqual([[source.uid, 0], [uid, 320], [target.uid, 640]]);
  expect(state().tracks[0].checkpoints[0]).toBe(source);
  checkFlowHistory(before, steps);
  const last = state().insertCheckpointRelative(trackId, target.uid, 'after');
  expect(state().tracks[0].checkpoints.at(-1)).toMatchObject({ uid: last, position2d: { x: 960, y: 0 } });
});

it('moves multiple nodes in one undo and redo step', () => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId);
  state().addCheckpoint(trackId);
  state().addCheckpoint(trackId);
  const before = state().tracks[0];
  const [first, untouched, last] = before.checkpoints;
  const steps = state().past.length;
  const moves = [first, last].map(({ uid, position2d }) => ({
    uid, position2d: { x: position2d.x - 28, y: position2d.y + 49 },
  }));
  state().moveCheckpoints(trackId, moves);
  expect(state().tracks[0].checkpoints).toEqual([
    { ...first, ...moves[0] }, untouched, { ...last, ...moves[1] },
  ]);
  checkFlowHistory(before, steps);
});

it('deletes selected checkpoints together, pruning groups and outgoing targets in one undo step', () => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { nextCheckpoint: { selectorType: 'RandomId', ids: ['a', 'b'] } });
  state().addCheckpoint(trackId, { id: 'a' });
  state().addCheckpoint(trackId, { id: 'b' });
  const [first, ...deleted] = state().tracks[0].checkpoints;
  const uids = deleted.map(node => node.uid);
  state().createFlowGroup(trackId, { memberUids: [first.uid, ...uids] });
  const before = state().tracks[0];
  const steps = state().past.length;
  state().deleteCheckpoints(trackId, uids);
  expect(state().tracks[0].checkpoints).toEqual([{ ...first, nextCheckpoint: null }]);
  expect(readTrackFlowGroups(state().tracks[0])[0].memberUids).toEqual([first.uid]);
  expect(state().selectedTarget).toEqual({ kind: 'track', id: trackId });
  checkFlowHistory(before, steps);
});

it('falls back to sequential links when a specific insertion target has no ID', () => {
  const trackId = state().tracks[0].id;
  state().addCheckpoint(trackId, { nextCheckpoint: { selectorType: 'SpecificId', id: 'missing' } });
  state().addCheckpoint(trackId, { position2d: { x: 150, y: 0 } });
  const before = state().tracks[0];
  const [source, target] = before.checkpoints;
  const steps = state().past.length;
  const uid = state().insertCheckpointBetween(trackId, source.uid, target.uid, 'specific');
  expect(state().tracks[0].checkpoints).toMatchObject([
    { uid: source.uid, nextCheckpoint: null },
    { uid, position2d: { x: 320, y: 0 }, nextCheckpoint: null },
    { uid: target.uid, position2d: { x: 640, y: 0 } },
  ]);
  checkFlowHistory(before, steps);
});
