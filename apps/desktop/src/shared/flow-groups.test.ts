import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import schema from '../../../../shared/schema/project.sfmproj.schema.json';
import { expect, it } from 'vitest';
import sample from '../../../../tests/fixtures/sample_project.sfmproj.json';
import { computeGroupBounds, nextFlowGroupId, pruneFlowGroups, readTrackFlowGroups, writeTrackFlowGroups, type FlowGroupDef } from './flow-groups';
import { parseProjectJson, serializeProject } from './project-ir';
import { exportV1Project } from './v1-json-backend';
const ajv = new Ajv2020({ strict: true, allErrors: true, ownProperties: true });
addFormats(ajv);
const validateProject = ajv.compile(schema);

const project = parseProjectJson(JSON.stringify(sample));
const track = project.tracks[0];
const members = track.checkpoints.map(node => node.uid);
const group: FlowGroupDef = { id: 'group_1', title: '第一幕', color: '#55cfc3',
  ...computeGroupBounds(track.checkpoints, members), memberUids: members };

it('round-trips group data through the locked project schema and removes the private field when empty', () => {
  const extended = writeTrackFlowGroups({ ...track, extensions: { keep: true } }, [group]);
  const edited = { ...project, tracks: [extended, ...project.tracks.slice(1)] };
  expect(validateProject(edited), JSON.stringify(validateProject.errors)).toBe(true);
  expect(readTrackFlowGroups(parseProjectJson(serializeProject(edited)).tracks[0])).toEqual([group]);
  expect(writeTrackFlowGroups(extended, []).extensions).toEqual({ keep: true });
  expect(writeTrackFlowGroups(writeTrackFlowGroups(track, [group]), [])).toEqual(track);
  expect(nextFlowGroupId([group])).toBe('group_2');
  expect(readTrackFlowGroups({ ...track, extensions: { __studioGroups: [null, {}, { ...group, width: 0 }, group, group] } }))
    .toEqual([group]);
});

it('fits 256×158 checkpoint cards and preserves empty frames after pruning', () => {
  expect(computeGroupBounds(track.checkpoints, members, 10)).toEqual({ x: 90, y: 72, width: 596, height: 216 });
  expect(pruneFlowGroups([group], new Set([members[1]]))).toEqual([{ ...group, memberUids: [members[1]] }]);
  expect(pruneFlowGroups([group], new Set())).toEqual([{ ...group, memberUids: [] }]);
});

it('produces byte-identical V1 artifacts with editor groups and recursively strips private fields', () => {
  const baseline = { ...project, tracks: [{ ...track, extensions: { custom: { keep: 3 } } }, ...project.tracks.slice(1)] };
  const extended = writeTrackFlowGroups({ ...baseline.tracks[0], extensions: { custom: { keep: 3, __studioNested: true } } },
    [group, { ...group, id: 'group_2', memberUids: [] }]);
  const artifacts = exportV1Project({ ...baseline, tracks: [extended, ...baseline.tracks.slice(1)] });
  expect(artifacts).toEqual(exportV1Project(baseline));
  expect(JSON.stringify(artifacts)).not.toContain('__studio');
});
