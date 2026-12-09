import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import sample from '../../../../shared/samples/vanilla_sample.sfmproj.json';
import v2Sample from '../../../../shared/samples/vanilla_v2_sample.sfmproj.json';
import { getV2NodeConfig } from './v2-model';
import groundTruth from '../../../../tests/fixtures/landmark_ground_truth.json';
import { projectFiles } from '../electron/project-files';
import { computeGroupBounds, readTrackFlowGroups } from './flow-groups';
import { validateMissionProject } from './mission-validator';
import { parseProjectJson } from './project-ir';
import { validateProject } from './validation';
import { compareV1Documents, exportV1Project, importV1Files } from './v1-json-backend';

const project = parseProjectJson(JSON.stringify(sample));

it('ships a clean V2 story using only verified vanilla ground points', async () => {
  const samplePath = fileURLToPath(new URL('../../../../shared/samples/vanilla_sample.sfmproj.json', import.meta.url));
  const { project } = await projectFiles(samplePath, async () => null).sample(true);
  expect(project).toEqual(v2Sample);
  expect(project.worldRegistry.maps.map(map => [map.id, map.sourceType])).toEqual([
    ['ShoppingMall', 'official'], ['Park', 'official'],
  ]);
  expect(validateMissionProject(project)).toEqual([]);
  expect(project.tracks.flatMap(readTrackFlowGroups)).toHaveLength(2);
  expect(project.outfitPresets?.[0]?.parts.length).toBeGreaterThan(0);
  const points: { stage: string; x: number; y: number; z: number }[] = [
    ...project.spatialCatalog.zones.flatMap(zone => zone.areas.map(area => {
      if (area.type !== 'sphere' && area.type !== 'cylinder') throw new Error('示例区域必须有可核对的中心坐标');
      return area;
    })),
    ...project.spatialCatalog.landmarks.map(landmark => ({ stage: landmark.stage, ...landmark.position })),
  ];
  const nodes = project.tracks.flatMap(track => track.checkpoints.map(getV2NodeConfig));
  expect(new Set(nodes.map(node => node?.nodeType)).size).toBe(9);
  for (const node of nodes) {
    if (node?.nodeType === 'stageWarp') points.push(node.destination);
    if (node?.nodeType === 'interact') points.push(node.point);
    if (node?.nodeType === 'npc') for (const point of [node.spawnPoint, ...(node.waypoints ?? [])]) {
      if (point) points.push(point);
    }
  }
  for (const { stage, x, y, z } of points) {
    const map = groundTruth.maps.find(map => map.mapId === stage && map.sourceType === 'official');
    expect(map?.landmarks).toContainEqual(expect.objectContaining({ x, y, z }));
  }
});

it('passes the strict project schema and uses only official maps and verified ground coordinates', () => {
  expect(validateProject(sample), JSON.stringify(validateProject.errors)).toBe(true);
  expect(project.worldRegistry.maps.map(map => [map.id, map.stageType, map.sourceType])).toEqual([
    ['ShoppingMall', 'ShoppingMall', 'official'],
    ['Park', 'Park', 'official'],
  ]);
  function expectGround(stage: string, x: number, y: number, z: number) {
    const map = groundTruth.maps.find(map => map.mapId === stage && map.sourceType === 'official');
    expect(map?.landmarks).toContainEqual(expect.objectContaining({ x, y, z }));
  }
  for (const { areas } of sample.spatialCatalog.zones) {
    for (const { stage, x, y, z } of areas) expectGround(stage, x, y, z);
  }
  for (const { stage, position: { x, y, z } } of project.spatialCatalog.landmarks) expectGround(stage, x, y, z);
});

it('passes mission validation and demonstrates the linked V1 features', () => {
  expect(validateMissionProject(project)).toEqual([]);
  expect(project.tracks).toHaveLength(2);
  const [main, trap] = project.tracks;
  expect(main.checkpoints).toHaveLength(4);
  expect(trap.checkpoints).toHaveLength(1);
  expect(project.spatialCatalog.zones.map(zone => zone.areas.map(area => area.type))).toEqual([
    ['sphere'], ['cylinder'], ['cylinder'], ['sphere', 'cylinder'],
  ]);
  const [start, second, warp, finish] = main.checkpoints;
  for (const node of main.checkpoints) {
    expect(node.travelCondition?.description).toBeTruthy();
    expect(node.condition?.description).toBeTruthy();
  }
  expect(project.outfitPresets).toHaveLength(1);
  const [preset] = project.outfitPresets;
  expect(preset.category).toBe('custom');
  expect(start.condition?.onComplete).toEqual([
    { type: 'unequipAllCosplay', params: {}, presetId: preset.id },
    { type: 'equipCosplay', params: { parts: preset.parts }, presetId: preset.id },
  ]);
  expect(main.subconditions).toHaveLength(1);
  expect([start, second, warp].map(node => node.condition?.condition)).toEqual(
    Array(3).fill('SubCondition_' + main.subconditions[0].id),
  );
  expect(warp.condition?.onComplete?.map(action => action.type)).toEqual(['setStage', 'setPlayerPosition']);
  expect(finish.condition?.onComplete?.map(action => action.presetId)).toEqual(['preset_school_hoodie', 'preset_school_hoodie']);
  expect(trap.listMission).toBe(false);
  expect(trap.checkpoints[0]).toMatchObject({
    category: 'mall_watch', condition: { hidePanel: true, hideProgress: true },
  });
  expect(start.activate).toBe(trap.checkpoints[0].category);
  expect(warp.deactivate).toBe(trap.checkpoints[0].category);
  const groups = readTrackFlowGroups(main);
  expect(groups.map(group => group.memberUids)).toEqual([[start.uid, second.uid, warp.uid], [finish.uid]]);
  for (const group of groups) expect(group).toMatchObject(computeGroupBounds(main.checkpoints, group.memberUids));
});

it('exports two clean V1 files with identical semantics after re-import', () => {
  const files = exportV1Project(project);
  expect(files.map(file => file.fileName)).toEqual(['01_main.json', '02_trap_layer.json']);
  const restored = exportV1Project(importV1Files(files).project);
  expect(restored.map(file => file.fileName)).toEqual(files.map(file => file.fileName));
  files.forEach(({ content }, index) => {
    expect(content).not.toMatch(/"(?:__studio[^"]*|presetId)"\s*:/);
    expect(compareV1Documents(JSON.parse(content), JSON.parse(restored[index].content))).toBe(true);
  });
});

it('opens the built-in example as an unsaved copy and protects the samples directory', async () => {
  const path = fileURLToPath(new URL('../../../../shared/samples/vanilla_sample.sfmproj.json', import.meta.url));
  const files = projectFiles(path, async () => null);
  const before = await readFile(path);
  expect(await files.sample()).toEqual({ filePath: null, project });
  await expect(files.save(path, project, true)).rejects.toThrow(/只读/);
  expect(await readFile(path)).toEqual(before);
});
