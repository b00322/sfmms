import { describe, expect, it } from 'vitest';
import sample from '../../../../tests/fixtures/sample_project.sfmproj.json';
import { clearZoneReferences, createDefaultProject, findZoneReferences, nextCheckpointId, nextCheckpointUid,
  nextSubconditionId, nextTrackFileName, nextTrackId, parseProjectJson, renameZoneReferences, serializeProject } from './project-ir';
import { validateProject } from './validation';

function sharedZoneProject() {
  const project = parseProjectJson(JSON.stringify(sample));
  for (const track of project.tracks) {
    track.zoneIdsFilter = ['library_lobby', 'mall_entry'];
    const node = track.checkpoints[0];
    node.zoneId = 'library_lobby';
    node.condition = { ...node.condition, itemConditions: [{ type: 'item', zone: 'library_lobby' }, { type: 'item', zone: 'mall_entry' }] };
    node.travelCondition = { ...node.travelCondition, itemConditions: [{ type: 'item', zone: 'library_lobby' }] };
  }
  return project;
}

describe('工程 Core IR', () => {
  it('校验默认工程与锁定示例', () => {
    const project = createDefaultProject();
    expect(validateProject(project), JSON.stringify(validateProject.errors)).toBe(true);
    expect(validateProject(sample), JSON.stringify(validateProject.errors)).toBe(true);
    expect(project.tracks).toMatchObject([{ id: 'track_main', fileName: 'main.json', title: '主线任务' }]);
    expect(project.spatialCatalog).toEqual({ zones: [], landmarks: [] });
    expect(project.outfitPresets).toEqual([]);
  });

  it('无损回环扩展与多轨道，规范化可选字段并更新时间', () => {
    const project = sharedZoneProject();
    project.meta.updatedAt = '2020-01-01T00:00:00Z';
    project.meta.exportConfig.defaultGameDir = undefined;
    project.tracks[0].subconditions[0].extensions = { example: [0, null, false, { name: '子条件' }] };
    project.spatialCatalog.zones[0].extensions = { previewYaw: 45, undefinedOption: undefined };
    project.v2Extensions = { future: { value: '保留' } };
    const output = parseProjectJson(serializeProject(project));
    expect(output.meta.updatedAt).not.toBe(project.meta.updatedAt);
    expect({ ...output, meta: { ...output.meta, updatedAt: project.meta.updatedAt } }).toEqual(JSON.parse(JSON.stringify(project)));
    expect(output.meta.exportConfig).not.toHaveProperty('defaultGameDir');
    expect(output.spatialCatalog.zones[0].extensions).not.toHaveProperty('undefinedOption');
  });

  it('对无效 JSON 和 Schema 错误提供中文诊断', () => {
    expect(() => parseProjectJson('{')).toThrow('工程 JSON 格式无效');
    expect(() => parseProjectJson('{"extra":true}')).toThrow(/缺少字段[\s\S]+不支持字段 extra/);
    expect(() => serializeProject({ ...createDefaultProject(), previewYaw: 25 })).toThrow('不支持字段 previewYaw');
  });

  it('跨轨道枚举、改名与解绑，保留其他引用且始终符合 Schema', () => {
    const project = sharedZoneProject();
    const oldId = 'library_lobby';
    const references = findZoneReferences(project.tracks, oldId);
    expect(new Set(references.map(ref => ref.trackId)).size).toBe(2);
    expect(new Set(references.map(ref => ref.kind))).toEqual(new Set(['checkpoint', 'condition', 'travelCondition', 'zoneIdsFilter']));
    const renamed = renameZoneReferences(project.tracks, oldId, 'reading_room');
    expect(findZoneReferences(renamed, oldId)).toEqual([]);
    expect(findZoneReferences(renamed, 'reading_room')).toEqual(references);
    expect(findZoneReferences(project.tracks, oldId)).toEqual(references);
    const cleared = clearZoneReferences(renamed, 'reading_room');
    expect(findZoneReferences(cleared, 'reading_room')).toEqual([]);
    for (const track of cleared) {
      expect(track.zoneIdsFilter).toEqual(['mall_entry']);
      expect(track.checkpoints[0]).toMatchObject({ zoneId: '', condition: { itemConditions: [{ type: 'item', zone: 'mall_entry' }] },
        travelCondition: { itemConditions: [] } });
    }
    expect(validateProject({ ...project, tracks: cleared })).toBe(true);
  });

  it('生成各作用域内唯一的标识，文件名忽略大小写', () => {
    const project = createDefaultProject();
    const track = project.tracks[0];
    track.id = 'track_1';
    track.fileName = 'TRACK_1.JSON';
    track.checkpoints = [{ uid: 'checkpoint_1', id: 'checkpoint_1', zoneId: '', position2d: { x: 0, y: 0 } }];
    track.subconditions = [{ id: 'subcondition_1', condition: '' }];
    expect(nextTrackId(project.tracks)).toBe('track_2');
    expect(nextTrackFileName(project.tracks)).toBe('track_2.json');
    expect(nextCheckpointUid(project.tracks)).toBe('checkpoint_2');
    expect(nextCheckpointId(track)).toBe('checkpoint_2');
    expect(nextSubconditionId(track)).toBe('subcondition_2');
  });
});
