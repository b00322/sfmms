import stages from '../../../../shared/dictionaries/stages.json';
import type { AreaDef, MissionTrack, Project, ZoneDef } from './contracts';
import { autoLayoutCheckpoints } from './flow-graph';
import type { ExportArtifact, ExportOptions, IMissionBackend, ImportOptions, ImportResult, MissionFile } from './mission-backend';
import { createDefaultProject, createTrack } from './project-model';
import { validateProject } from './validation';

type Obj = Record<string, unknown>;
type Transform = (value: unknown, path: string) => unknown;
type Fields = Record<string, string | readonly [string, Transform, Transform]>;
type ZoneName = (id: string) => string;

const isObject = (value: unknown): value is Obj =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const publicFields = (value: unknown) => Object.fromEntries(
  Object.entries(isObject(value) ? value : {}).filter(([key]) => !(key.startsWith('__v1') || key.startsWith('__studio'))),
);

function object(value: unknown, path: string): Obj {
  if (!isObject(value)) throw new Error(`${path} 必须是对象`);
  return value;
}

function list<T>(transform: (value: unknown, path: string) => T): (value: unknown, path: string) => T[] {
  return (value, path) => {
    if (!Array.isArray(value)) throw new Error(`${path} 必须是数组`);
    return value.map((entry, index) => transform(entry, `${path}[${index}]`));
  };
}

function decode(value: unknown, fields: Fields, path: string): Obj {
  const mapped: [string, unknown][] = [];
  const extensions: [string, unknown][] = [];
  for (const [key, entry] of Object.entries(object(value, path))) {
    const field = Object.hasOwn(fields, key) ? fields[key] : undefined;
    if (!field) extensions.push([key, entry]);
    else if (typeof field === 'string') mapped.push([field, entry]);
    else mapped.push([field[0], field[1](entry, `${path}.${key}`)]);
  }
  return { ...Object.fromEntries(mapped), ...(extensions.length && { extensions: Object.fromEntries(extensions) }) };
}

function encode(source: Obj, fields: Fields): Obj {
  const result = publicFields(source.extensions);
  for (const [key, field] of Object.entries(fields)) {
    const name = typeof field === 'string' ? field : field[0];
    if (source[name] !== undefined) result[key] = typeof field === 'string' ? source[name] : field[2](source[name], key);
  }
  return result;
}

const subFields = { id: 'id', condition: 'condition' };
const selectorFields = { selectortype: 'selectorType', id: 'id', ids: 'ids' };
const areaFields = {
  type: 'type', stage: 'stage', x: 'x', y: 'y', z: 'z', r: 'r', h: 'h', w: 'w',
  x1: 'x1', y1: 'y1', z1: 'z1', x2: 'x2', y2: 'y2', z2: 'z2',
  outlinehidden: 'outlineHidden', compasshidden: 'compassHidden',
};
const trackFields = {
  title: 'title', listmission: 'listMission', addtitleinlist: 'addTitleInList', addtitleinpanel: 'addTitleInPanel',
};

function encodeArea(area: AreaDef) {
  const extras = Object.fromEntries(Object.entries(publicFields(area)).filter(([key]) =>
    key !== 'extensions' && !Object.values(areaFields).includes(key)));
  const result = { ...extras, ...encode(area, areaFields) };
  for (const key of ['outlinehidden', 'compasshidden']) {
    if (typeof result[key] !== 'boolean') delete result[key];
  }
  return result;
}

function decodeAction(value: unknown, path: string) {
  const { type, presetId: _presetId, ...params } = object(value, path);
  return { type, params };
}

function encodeAction(value: unknown, path: string) {
  const action = object(value, path);
  const { presetId: _presetId, ...params } = { ...publicFields(action.extensions), ...publicFields(action.params) };
  return { ...params, type: action.type };
}

function checkpointFields(zoneName: ZoneName): Fields {
  const rename = (value: unknown) => typeof value === 'string' ? zoneName(value) : value;
  const itemFields = { type: 'type', zone: ['zone', rename, rename] } satisfies Fields;
  const readSelector: Transform = (value, path) => value === null ? null : decode(value, selectorFields, path);
  const writeSelector: Transform = (value, path) => value === null ? null : encode(object(value, path), selectorFields);
  const next = ['nextCheckpoint', readSelector, writeSelector] as const;
  const blockFields: Fields = {
    description: 'description', faildescription: 'failDescription', condition: 'condition',
    duration: 'duration', rp: 'rp', rppersec: 'rpPerSec', reset: 'reset',
    hideprogress: 'hideProgress', hidepanel: 'hidePanel',
    itemconditions: ['itemConditions', list((value, path) => decode(value, itemFields, path)),
      list((value, path) => encode(object(value, path), itemFields))],
    onmetcondition: ['onMetCondition', list(decodeAction), list(encodeAction)],
    onviolatecondition: ['onViolateCondition', list(decodeAction), list(encodeAction)],
    oncomplete: ['onComplete', list(decodeAction), list(encodeAction)],
    nextcheckpoint: next,
  };
  const readBlock: Transform = (value, path) => {
    if (value === null) return null;
    const source = object(value, path);
    const { hidepanel, ...rest } = source;
    if (hidepanel === undefined || typeof hidepanel === 'boolean') return decode(source, blockFields, path);
    // Some community files use a string here. Keep its wire value in extensions.
    const result = decode(rest, blockFields, path);
    result.extensions = { ...result.extensions as Obj | undefined, hidepanel };
    return result;
  };
  const writeBlock: Transform = (value, path) => value === null ? null : encode(object(value, path), blockFields);
  return {
    zone: ['zoneId', rename, rename], id: 'id', category: 'category', activate: 'activate',
    deactivate: 'deactivate', rpcondition: 'rpCondition', missioncountcondition: 'missionCountCondition',
    comment: 'comment', condition: ['condition', readBlock, writeBlock],
    travelcondition: ['travelCondition', readBlock, writeBlock], nextcheckpoint: next,
  };
}

function readFile(file: MissionFile) {
  let value: unknown;
  try {
    value = JSON.parse(file.content.replace(/^\uFEFF/, ''));
  } catch (cause) {
    throw new Error(`${file.fileName} 的 JSON 格式无效`, { cause });
  }
  const { zones, checkpoints, subconditions, ...root } = object(value, file.fileName);
  const definitions = list((entry, path) => {
    const { id, areas, ...extensions } = object(entry, path);
    if (typeof id !== 'string' || !id) throw new Error(`${path}.id 必须是非空字符串`);
    return { id, extensions, areas: list((area, areaPath) => decode(area, areaFields, areaPath))(areas, `${path}.areas`) };
  })(zones === undefined ? [] : zones, `${file.fileName}.zones`) as ZoneDef[];
  return {
    file, root, definitions, hasZones: zones !== undefined,
    checkpoints: list(entry => entry)(checkpoints, `${file.fileName}.checkpoints`),
    subconditions: subconditions === undefined ? undefined :
      list((entry, path) => decode(entry, subFields, path))(subconditions, `${file.fileName}.subconditions`),
  };
}

export function importV1Files(files: readonly MissionFile[], options: ImportOptions = {}): ImportResult {
  if (!files.length) throw new Error('请选择至少一个 V1 JSON 文件');
  const inputs = files.map(readFile);
  const project = createDefaultProject(options.projectName ?? files[0].fileName.replace(/\.json$/i, ''));
  project.meta.exportConfig.bundleAsMultiFile = files.length > 1;
  const stats = { files: files.length, mergedSharedZones: 0, disambiguatedZones: 0 };
  const warnings: string[] = [];
  const occupied = new Set(inputs.flatMap(input => input.definitions.map(zone => zone.id)));
  // Reserve dangling reference names so generated IDs cannot bind them accidentally.
  for (const input of inputs) {
    for (const value of input.checkpoints) {
      if (!isObject(value)) continue;
      if (typeof value.zone === 'string') occupied.add(value.zone);
      for (const block of [value.condition, value.travelcondition]) {
        if (!isObject(block) || !Array.isArray(block.itemconditions)) continue;
        for (const item of block.itemconditions) {
          if (isObject(item) && typeof item.zone === 'string') occupied.add(item.zone);
        }
      }
    }
  }
  const variants = new Map<string, { zone: ZoneDef; signature: string }[]>();
  const catalog = project.spatialCatalog.zones;

  const tracks = inputs.map(({ file, root, definitions, hasZones, checkpoints, subconditions }, trackIndex) => {
    const aliases = new Map<string, string>();
    const zoneIdsFilter = definitions.map(definition => {
      const { id, ...body } = definition;
      const signature = canonical(body);
      const group = variants.get(id) ?? [];
      const match = group.find(variant => variant.signature === signature);
      let zone = match?.zone ?? definition;
      if (match) stats.mergedSharedZones++;
      else {
        if (group.length) {
          let suffix = 2;
          while (occupied.has(`${id}__${suffix}`)) suffix++;
          zone = { ...definition, id: `${id}__${suffix}`, extensions: { ...definition.extensions, __v1ExportId: id } };
          occupied.add(zone.id);
          stats.disambiguatedZones++;
        }
        group.push({ zone, signature });
        variants.set(id, group);
        catalog.push(zone);
      }
      if (!aliases.has(id)) aliases.set(id, zone.id);
      else if (aliases.get(id) !== zone.id) warnings.push(`${file.fileName} 的区域 ${id} 有多个定义，引用指向首个定义`);
      return zone.id;
    });
    const fields = checkpointFields(id => aliases.get(id) ?? id);
    const trackId = `track_${trackIndex + 1}`;
    const mapped = decode(root, trackFields, file.fileName);
    return {
      ...createTrack(trackId, file.fileName, ''), ...mapped, zoneIdsFilter,
      extensions: {
        ...mapped.extensions as Obj | undefined,
        __v1Meta: { missingTitle: !Object.hasOwn(root, 'title'), missingZones: !hasZones, missingSubconditions: subconditions === undefined },
      },
      subconditions: subconditions ?? [],
      checkpoints: checkpoints.map((value, i) => ({
        uid: `${trackId}_checkpoint_${i + 1}`, position2d: { x: 0, y: 0 },
        ...decode(value, fields, `${file.fileName}.checkpoints[${i}]`),
      })),
    };
  });

  const usedStages = new Set(catalog.flatMap(zone => zone.areas.map(area => area.stage)));
  project.worldRegistry.maps = [...usedStages].filter(stage => typeof stage === 'string' && stage && stage !== 'None').map(stage => {
    const info = stages.stages.find(entry => entry.id === stage);
    return { id: stage, displayName: info?.labelZh ?? stage, stageType: stage,
      sourceType: info?.category === 'official' ? 'official' : 'mod', sceneName: info?.defaultSceneName ?? stage };
  });
  const draft: unknown = { ...project, tracks };
  if (!validateProject(draft)) {
    const details = validateProject.errors?.map(error =>
      `${error.instancePath || '/'} ${error.message} ${error.params.missingProperty ?? ''}`).join('\n');
    throw new Error(`V1 导入工程不符合 Schema（${files.map(file => file.fileName).join('、')}）\n${details}`);
  }
  draft.tracks = draft.tracks.map(autoLayoutCheckpoints);
  return { project: draft, warnings, stats };
}

function referencedZones(track: MissionTrack): string[] {
  return [...new Set(track.checkpoints.flatMap(node => [
    node.zoneId,
    ...[node.condition, node.travelCondition].flatMap(block => block?.itemConditions?.map(item => item.zone) ?? []),
  ]))];
}

export function exportV1Project(project: Project, options: ExportOptions = {}): ExportArtifact[] {
  const zones = new Map(project.spatialCatalog.zones.map(zone => [zone.id, zone]));
  const zoneName: ZoneName = id => {
    const original = zones.get(id)?.extensions?.__v1ExportId;
    return typeof original === 'string' ? original : id;
  };
  const fields = checkpointFields(zoneName);
  return project.tracks.filter(track => track.enabled || options.includeDisabled).map(track => {
    const root = encode(track, trackFields);
    const meta = track.extensions?.__v1Meta;
    const flags = isObject(meta) ? meta : {};
    if (flags.missingTitle && track.title === '') delete root.title;
    for (const key of ['listmission', 'addtitleinlist', 'addtitleinpanel']) {
      if (root[key] === null) delete root[key];
    }
    const definitions = (track.zoneIdsFilter ?? referencedZones(track)).flatMap(id => {
      const zone = zones.get(id);
      return zone ? [{ ...publicFields(zone.extensions), id: zoneName(id), areas: zone.areas.map(encodeArea) }] : [];
    });
    if (!flags.missingZones || definitions.length) root.zones = definitions;
    if (!flags.missingSubconditions || track.subconditions.length) {
      root.subconditions = track.subconditions.map(sub => encode(sub, subFields));
    }
    root.checkpoints = track.checkpoints.map(node => encode(node, fields));
    return { fileName: track.fileName, content: JSON.stringify(root, (key, value) =>
      (key.startsWith('__v1') || key.startsWith('__studio')) ? undefined : value, 2) + '\n' };
  });
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function compareV1Documents(expected: unknown, actual: unknown): boolean {
  return canonical(expected) === canonical(actual);
}

export const V1JsonBackend = {
  mode: 'v1', exportProject: exportV1Project, importFiles: importV1Files,
} satisfies IMissionBackend;
