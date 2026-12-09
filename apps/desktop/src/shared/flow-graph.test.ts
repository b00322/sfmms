import { expect, it } from 'vitest';
import type { CheckpointNode, MissionTrack } from './contracts';
import { autoLayoutCheckpoints, buildTrackFlowGraph, connectCheckpoints, disconnectCheckpoints, searchCheckpoints } from './flow-graph';
import { createDefaultV2Node, getV2NodeConfig } from './v2-model';
import { createTrack } from './project-model';

it('builds independent SMS and interaction branch edges, including parallel targets', () => {
  const mission = track(
    { v2: { ...createDefaultV2Node('chat'), choices: [
      { id: 'first', buttonText: '马上出发', nextCheckpointId: 'finish' },
      { id: 'second', buttonText: '重复的目标', nextCheckpointId: 'finish' },
      { id: 'third', buttonText: '悬空', nextCheckpointId: 'missing' },
      { id: 'fourth', buttonText: '未连线' },
    ] } },
    { v2: { ...createDefaultV2Node('interact'), options: [
      { id: 'yes', label: '继续', nextCheckpointId: 'finish' },
      { id: 'no', label: '等等', nextCheckpointId: 'wait' },
    ] } },
    { id: 'finish' }, { id: 'wait' },
  );
  const { edges, nodes } = buildTrackFlowGraph(mission, []);
  const branches = edges.filter(edge => edge.sourceHandle);
  expect(new Set(branches.map(edge => edge.id)).size).toBe(4);
  expect(branches).toEqual([
    expect.objectContaining({ kind: 'choice', target: '2', sourceHandle: 'choice:first',
      branchItemId: 'first', label: '选项1 · 马上出发' }),
    expect.objectContaining({ kind: 'choice', target: '2', sourceHandle: 'choice:second' }),
    expect.objectContaining({ kind: 'interactOption', target: '2', sourceHandle: 'interact:yes' }),
    expect.objectContaining({ kind: 'interactOption', target: '3', sourceHandle: 'interact:no' }),
  ]);
  expect(nodes[0].danglingIds).toEqual(['missing']);
  const chat = getV2NodeConfig(mission.checkpoints[0]);
  mission.checkpoints[0].v2 = { ...chat, blocking: false };
  expect(buildTrackFlowGraph(mission, []).edges.some(edge => edge.kind === 'choice')).toBe(false);
});

it('connects, retargets and disconnects only the addressed branch handle', () => {
  const mission = track(
    { v2: { ...createDefaultV2Node('chat'), choices: [
      { id: 'first', buttonText: 'A' }, { id: 'second', buttonText: 'B', nextCheckpointId: 'named' },
    ] } },
    {}, { id: 'named' },
  );
  expect(connectCheckpoints(mission, '0', '1', 'choice:invalid')).toBe(mission);
  const connected = connectCheckpoints(mission, '0', '1', 'choice:first');
  expect(connected.checkpoints[1].id).toBeTruthy();
  expect(connected.checkpoints[0].v2).toMatchObject({ choices: [
    { nextCheckpointId: connected.checkpoints[1].id }, { nextCheckpointId: 'named' },
  ] });
  const retargeted = connectCheckpoints(connected, '0', '2', 'choice:first');
  expect(disconnectCheckpoints(retargeted, '0', '1', 'choice:first')).toBe(retargeted);
  const disconnected = disconnectCheckpoints(retargeted, '0', '2', 'choice:first');
  expect(disconnected.checkpoints[0].v2).toMatchObject({ choices: [
    { nextCheckpointId: null }, { nextCheckpointId: 'named' },
  ] });
});

function track(...patches: Partial<CheckpointNode>[]): MissionTrack {
  return { ...createTrack('main', 'main.json', 'Main'), checkpoints: patches.map((patch, index) => ({
    uid: String(index), zoneId: '', position2d: { x: 0, y: 0 }, ...patch,
  })) };
}

it('生成五种边，汇总途经与违例悬空目标并关联 Zone', () => {
  const mission = track(
    { zoneId: 'lobby', condition: { onViolateCondition: [
      { type: 'setCheckpoint', params: { selectortype: 'SpecificId', id: 'b' } },
    ] }, travelCondition: {
      nextCheckpoint: { selectorType: 'RandomId', ids: ['a', 'lost-travel'] },
      onViolateCondition: [{ type: 'setCheckpoint', params: { selectortype: 'RandomId', ids: ['a', 'lost-hook'] } }],
    } },
    { id: 'a', nextCheckpoint: { selectorType: 'SpecificId', id: 'b' } },
    { id: 'b', nextCheckpoint: { selectorType: 'RandomId', ids: ['a', 'missing'] } },
    { nextCheckpoint: { selectorType: 'NextIndex' } },
    {},
  );
  const zone = { id: 'lobby', areas: [{ type: 'stage' as const, stage: 'BarberShop' }] };
  const { edges, nodes } = buildTrackFlowGraph(mission, [zone]);
  expect(edges.map(({ source, target, kind, label }) => [source, target, kind, label])).toEqual([
    ['0', '1', 'nextIndex', '顺序'], ['0', '1', 'travel', '途经跳转'], ['0', '2', 'violate', '违例跳转'],
    ['0', '1', 'violate', '违例跳转'], ['1', '2', 'specific', '跳转'],
    ['2', '1', 'random', '随机 1/2'], ['3', '4', 'nextIndex', '顺序'],
  ]);
  expect(nodes[0].zone).toBe(zone);
  expect(nodes[0].danglingIds).toEqual(['lost-travel', 'lost-hook']);
  expect(nodes[2].danglingIds).toEqual(['missing']);
});

it('自动生成目标 ID，拒绝自环和重复连线，随机分支可降级和恢复默认顺序', () => {
  const initial = track({ nextCheckpoint: { selectorType: 'NextIndex' } }, {}, { id: 'checkpoint_1' }, { id: 'last' });
  expect(connectCheckpoints(initial, '0', '0')).toBe(initial);
  const first = connectCheckpoints(initial, '0', '1');
  const id = first.checkpoints[1].id;
  expect(id).toBeTruthy();
  expect(id).not.toBe('checkpoint_1');
  expect(initial.checkpoints[1].id).toBeUndefined();
  expect(first.checkpoints[0].nextCheckpoint).toEqual({ selectorType: 'SpecificId', id });
  expect(connectCheckpoints(first, '0', '1')).toBe(first);
  const random = connectCheckpoints(connectCheckpoints(first, '0', '2'), '0', '3');
  expect(random.checkpoints[0].nextCheckpoint).toEqual({ selectorType: 'RandomId', ids: [id, 'checkpoint_1', 'last'] });
  const twoLeft = disconnectCheckpoints(random, '0', '2');
  const oneLeft = disconnectCheckpoints(twoLeft, '0', '3');
  expect(oneLeft.checkpoints[0].nextCheckpoint).toEqual({ selectorType: 'SpecificId', id });
  const ordered = disconnectCheckpoints(oneLeft, '0', '1');
  expect(ordered.checkpoints[0].nextCheckpoint).toBeNull();
  expect(disconnectCheckpoints(ordered, '0', '1')).toBe(ordered);
});

it('分层排版兼容分支、环路和孤立节点，重复排版保持引用稳定', () => {
  const mission = track(
    { id: 'root', nextCheckpoint: { selectorType: 'RandomId', ids: ['a', 'b'] } },
    { id: 'a', nextCheckpoint: { selectorType: 'SpecificId', id: 'root' } },
    { id: 'b', nextCheckpoint: { selectorType: 'SpecificId', id: 'a' } },
    { id: 'isolated' },
  );
  const laidOut = autoLayoutCheckpoints(mission);
  expect(laidOut.checkpoints.map(node => node.position2d)).toEqual([
    { x: 0, y: 0 }, { x: 320, y: 0 }, { x: 320, y: 185 }, { x: 0, y: 185 },
  ]);
  expect(autoLayoutCheckpoints(laidOut)).toBe(laidOut);
});

it('按任务字段进行大小写不敏感搜索', () => {
  const mission = track({ uid: 'UID', label: 'Title', id: 'ID1', zoneId: 'Lobby', category: 'Side',
    activate: 'Begin', deactivate: 'End', condition: { description: 'Visit', condition: 'Dashing' } }, {});
  for (const query of [' UID ', 'tit', 'id1', 'LOBBY', 'SIDE', 'begin', 'end', 'visit', 'DASH']) {
    expect(searchCheckpoints(mission, query)).toEqual([mission.checkpoints[0]]);
  }
  expect(searchCheckpoints(mission, 'missing')).toEqual([]);
  expect(searchCheckpoints(mission, '')).toEqual(mission.checkpoints);
});
