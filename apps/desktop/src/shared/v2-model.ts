import type { CheckpointNode, Project, ZoneDef } from './contracts';
import { buildZoneAreaSpatialOptions } from './action-spatial';
import { createDefaultProject } from './project-model';
import type { V2ActionItem, V2NodeConfig, V2NodeType, V2ProjectExtensions, V2SpatialPoint, V2SubtitleNode } from './v2-contracts';

// Renderer-safe structural checks mirror the persisted V2 schema. File I/O still uses AJV.
type Guard = (value: unknown) => boolean;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === 'string';
const isBoolean = (value: unknown) => typeof value === 'boolean';
const isNull = (value: unknown) => value === null;
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const nonEmpty: Guard = value => isString(value) && value.length > 0;
const positive: Guard = value => finite(value) && value > 0;
const nonNegative: Guard = value => finite(value) && value >= 0;
const numberIn = (min: number, max = Infinity): Guard => value =>
  finite(value) && value >= min && value <= max;
const integerIn = (min: number, max?: number): Guard => value =>
  Number.isInteger(value) && numberIn(min, max)(value);
const matches = (pattern: RegExp): Guard => value => isString(value) && pattern.test(value);
const oneOf = (...values: string[]): Guard => value => isString(value) && values.includes(value);
const either = (...guards: Guard[]): Guard => value => guards.some(check => check(value));
const arrayOf = (check: Guard): Guard => value => Array.isArray(value) && Array.from(value).every(check);
const optional = (check: Guard): Guard => value => value === undefined || check(value);

function shape(fields: Record<string, Guard>, requireEntry = false): Guard {
  const entries = Object.entries(fields);
  return value => {
    if (!isRecord(value)) return false;
    const keys = Object.keys(value);
    return (!requireEntry || keys.length > 0) &&
      keys.every(key => Object.hasOwn(fields, key)) &&
      entries.every(([key, check]) => check(Object.hasOwn(value, key) ? value[key] : undefined));
  };
}

const localizedText = either(isString, shape({
  Ja: optional(isString),
  En: optional(isString),
  Sc: optional(isString),
  Tc: optional(isString),
  Ko: optional(isString),
}, true));

const v2MetaSetting = shape({
  id: nonEmpty,
  name: optional(matches(/^[A-Za-z_][A-Za-z0-9_]*$/)),
  type: oneOf("Boolean", "Float", "Int", "Label"),
  title: localizedText,
  defaultValue: optional(either(isBoolean, finite, isString, isNull)),
  minValue: optional(either(finite, isNull)),
  maxValue: optional(either(finite, isNull)),
});

const v2MetaConfig = shape({
  title: localizedText,
  description: localizedText,
  defaultActive: isBoolean,
  settings: arrayOf(v2MetaSetting),
});

const v2NpcTemplate = shape({
  id: nonEmpty,
  name: nonEmpty,
  avatarType: oneOf("NewFemale", "NewMale", "PreviousFemale", "PreviousMale", "NewOba", "NewOji"),
  body: integerIn(0, 30),
  face: integerIn(0, 30),
  hair: integerIn(0, 30),
  size: numberIn(0.5, 1.6),
  glasses: optional(isBoolean),
  headset: optional(isBoolean),
  smartphone: optional(isBoolean),
  skipStrangeness: isBoolean,
  notes: optional(isString),
});

const v2VariableDef = shape({
  id: nonEmpty,
  name: matches(/^[A-Za-z_][A-Za-z0-9_]*$/),
  label: optional(isString),
  scope: oneOf("session", "save"),
  valueType: oneOf("boolean", "number", "string"),
  defaultValue: either(isBoolean, finite, isString),
  notes: optional(isString),
});

const v2CompilerOptions = shape({
  splitFiles: isBoolean,
  enableDebugLog: isBoolean,
  autoRestoreGameOver: isBoolean,
});

const v2ProjectExtensions = shape({
  v2SchemaVersion: oneOf("2.0.0"),
  prefix: matches(/^[a-z][a-z0-9_]{1,15}$/),
  meta: v2MetaConfig,
  npcCatalog: arrayOf(v2NpcTemplate),
  variables: arrayOf(v2VariableDef),
  compilerOptions: v2CompilerOptions,
});

const v2SpatialPoint = shape({
  stage: nonEmpty,
  x: finite,
  y: finite,
  z: finite,
  yaw: finite,
  sourceZoneId: optional(either(isString, isNull)),
  sourceAreaIndex: optional(either(integerIn(0), isNull)),
});

const v2ActionItem = shape({
  id: nonEmpty,
  type: oneOf("setCoatState", "equipOutfitPreset", "equipCosplay", "unequipCosplay", "unequipAllCosplay", "equipAdultToy", "unequipAdultToy", "setVibrator", "setHandcuffs", "addRp", "playSound", "setPlayerAction", "setCanGameOver", "setSkipStrangeness", "setStageDaytime", "setVariable", "dropItem", "collectItem"),
  params: optional(isRecord),
  presetId: optional(either(isString, isNull)),
});

const v2ObjectiveNode = shape({
  nodeType: oneOf("objective"),
  travelPrompt: optional(isString),
  arrivalPrompt: optional(isString),
  failPrompt: optional(isString),
  condition: optional(isString),
  travelCondition: optional(isString),
  durationSec: optional(nonNegative),
  showGauge: optional(isBoolean),
  violateBehavior: optional(oneOf("pause", "reset", "returnStart")),
  returnZoneId: optional(either(isString, isNull)),
  rp: optional(finite),
  hidePanel: optional(isBoolean),
  onMetActions: optional(arrayOf(v2ActionItem)),
  onViolateActions: optional(arrayOf(v2ActionItem)),
  onCompleteActions: optional(arrayOf(v2ActionItem)),
});

const v2ChatMessage = shape({
  id: nonEmpty,
  sender: oneOf("npc", "player", "system"),
  text: isString,
  delaySec: nonNegative,
});

const v2ChatChoice = shape({
  id: nonEmpty,
  buttonText: isString,
  replyText: optional(isString),
  nextCheckpointId: optional(either(isString, isNull)),
});

const v2ChatNode = shape({
  nodeType: oneOf("chat"),
  contactName: isString,
  blocking: isBoolean,
  panelPrompt: optional(isString),
  messages: arrayOf(v2ChatMessage),
  choices: arrayOf(v2ChatChoice),
});

const v2NpcWaypoint = shape({
  id: nonEmpty,
  label: isString,
  stage: nonEmpty,
  x: finite,
  y: finite,
  z: finite,
  yaw: optional(finite),
  compensationOffsetM: optional(numberIn(0, 5)),
  waitSec: optional(nonNegative),
  actionOnArrive: optional(either(isString, isNull)),
  sourceZoneId: optional(either(isString, isNull)),
  sourceAreaIndex: optional(either(integerIn(0), isNull)),
});

const v2NpcNode = shape({
  nodeType: oneOf("npc"),
  operation: oneOf("spawn", "move", "action", "despawn"),
  npcVar: matches(/^[A-Za-z_][A-Za-z0-9_]*$/),
  templateId: optional(either(isString, isNull)),
  spawnPoint: optional(either(v2SpatialPoint, isNull)),
  spawnDelaySec: optional(nonNegative),
  waypoints: optional(arrayOf(v2NpcWaypoint)),
  waitForPlayer: optional(isBoolean),
  followDistanceM: optional(numberIn(0.5, 20)),
  arrivalRadiusM: optional(numberIn(0.2, 10)),
  stopAtEnd: optional(isBoolean),
  actionName: optional(either(isString, isNull)),
  panelPrompt: optional(isString),
});

const v2InteractOption = shape({
  id: nonEmpty,
  label: isString,
  nextCheckpointId: optional(either(isString, isNull)),
});

const v2InteractNode = shape({
  nodeType: oneOf("interact"),
  point: v2SpatialPoint,
  radius: positive,
  promptText: isString,
  travelPrompt: optional(isString),
  requireCondition: optional(isString),
  hideOutline: optional(isBoolean),
  hideCompass: optional(isBoolean),
  options: optional(arrayOf(v2InteractOption)),
  onInteractActions: optional(arrayOf(v2ActionItem)),
});

const v2SubtitleLine = shape({
  id: nonEmpty,
  speaker: optional(isString),
  text: isString,
  delaySec: nonNegative,
  durationSec: positive,
  color: optional(isString),
});

const v2SubtitleNode = shape({
  nodeType: oneOf("subtitle"),
  lines: arrayOf(v2SubtitleLine),
  waitForCompletion: isBoolean,
  blackscreen: optional(shape({
  enabled: isBoolean,
  fadeInSec: nonNegative,
  durationSec: nonNegative,
  fadeOutSec: nonNegative,
  color: optional(isString),
})),
});

const v2OrgasmEdgeNode = shape({
  nodeType: oneOf("orgasmEdge"),
  targetCount: integerIn(1, 50),
  panelPrompt: optional(isString),
  requireInsideZone: optional(isBoolean),
  showGauge: isBoolean,
  rpPerOrgasm: optional(finite),
  onEachOrgasmActions: optional(arrayOf(v2ActionItem)),
  onCompleteActions: optional(arrayOf(v2ActionItem)),
});

const v2StageWarpNode = shape({
  nodeType: oneOf("stageWarp"),
  destination: v2SpatialPoint,
  daytime: optional(either(isBoolean, isNull)),
  useBlackscreen: isBoolean,
  lockDurationSec: numberIn(0.2, 5),
  panelPrompt: optional(isString),
});

const v2ActionStepNode = shape({
  nodeType: oneOf("actionStep"),
  summary: optional(isString),
  actions: arrayOf(v2ActionItem),
  delayAfterSec: optional(nonNegative),
});

const v2RawCodeNode = shape({
  nodeType: oneOf("rawCode"),
  code: isString,
  autoContinue: isBoolean,
  notes: optional(isString),
});

export function isV2ProjectExtensions(value: unknown): value is V2ProjectExtensions {
  return v2ProjectExtensions(value);
}

export function isV2NodeConfig(value: unknown): value is V2NodeConfig {
  if (!isRecord(value)) return false;
  switch (value.nodeType) {
    case "objective": return v2ObjectiveNode(value);
    case "chat": return v2ChatNode(value);
    case "npc": return v2NpcNode(value);
    case "interact": return v2InteractNode(value);
    case "subtitle": return v2SubtitleNode(value);
    case "orgasmEdge": return v2OrgasmEdgeNode(value);
    case "stageWarp": return v2StageWarpNode(value);
    case "actionStep": return v2ActionStepNode(value);
    case "rawCode": return v2RawCodeNode(value);
    default: return false;
  }
}

export function normalizeV2Prefix(raw: string): string {
  const cleaned = raw.normalize('NFKD').toLowerCase().replace(/\p{Mark}/gu, '')
    .replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!cleaned) return 'mission';
  const prefixed = /^[a-z]/.test(cleaned) ? cleaned : `m_${cleaned}`;
  return prefixed.slice(0, 16).replace(/_+$/g, '').padEnd(2, '_');
}

export function createDefaultV2Extensions(projectName?: string): V2ProjectExtensions {
  const title = projectName?.trim() || '未命名工程';
  const suffix = crypto.randomUUID().slice(0, 8);
  return {
    v2SchemaVersion: '2.0.0',
    prefix: normalizeV2Prefix(`${normalizeV2Prefix(title).slice(0, 7)}_${suffix}`),
    meta: { title: { Sc: title }, description: { Sc: '' }, defaultActive: true, settings: [] },
    npcCatalog: [],
    variables: [],
    compilerOptions: { splitFiles: true, enableDebugLog: false, autoRestoreGameOver: true },
  };
}

export type V2NodeContext = {
  stage?: string;
  zoneId?: string;
  areaIndex?: number | null;
  point?: { x: number; y: number; z: number; yaw?: number };
};

export function createDefaultV2Node<Type extends V2NodeType>(
  nodeType: Type, context?: V2NodeContext,
): Extract<V2NodeConfig, { nodeType: Type }>;
export function createDefaultV2Node(nodeType: V2NodeType, context: V2NodeContext = {}): V2NodeConfig {
  const makePoint = (): V2SpatialPoint => ({
    stage: context.stage?.trim() || 'Apart',
    x: context.point?.x ?? 0, y: context.point?.y ?? 0, z: context.point?.z ?? 0,
    yaw: context.point?.yaw ?? 0,
    ...(context.zoneId && { sourceZoneId: context.zoneId }),
    ...(context.areaIndex !== undefined && { sourceAreaIndex: context.areaIndex }),
  });
  switch (nodeType) {
    case 'objective': return { nodeType };
    case 'chat': return { nodeType, contactName: '', blocking: true, messages: [], choices: [] };
    case 'npc': return { nodeType, operation: 'spawn', npcVar: 'npc_1', spawnPoint: makePoint(), waypoints: [] };
    case 'interact': return { nodeType, point: makePoint(), radius: 1.5, promptText: '交互', options: [] };
    case 'subtitle': return { nodeType, lines: [], waitForCompletion: true };
    case 'orgasmEdge': return { nodeType, targetCount: 1, showGauge: true };
    case 'stageWarp': return { nodeType, destination: makePoint(), useBlackscreen: true, lockDurationSec: 1 };
    case 'actionStep': return { nodeType, actions: [] };
    case 'rawCode': return { nodeType, code: '', autoContinue: true };
  }
}

export function createDefaultV2Project(options: { name?: string; projectName?: string } = {}): Project {
  const project = createDefaultProject(options.name ?? options.projectName);
  const track = project.tracks[0];
  return {
    ...project,
    meta: { ...project.meta, mode: 'v2' },
    tracks: [{ ...track, fileName: 'main_story.code', checkpoints: [{
      uid: 'checkpoint_1', id: 'checkpoint_1', label: '新目标', zoneId: '',
      position2d: { x: 0, y: 0 }, nextCheckpoint: null, v2: createDefaultV2Node('objective'),
    }] }],
    v2Extensions: createDefaultV2Extensions(project.meta.name),
  };
}

export function isV2Project(project: Pick<Project, 'meta'>): boolean {
  return project.meta.mode === 'v2';
}

export function getV2Extensions(project: Pick<Project, 'meta' | 'v2Extensions'>): V2ProjectExtensions | undefined {
  return isV2Project(project) && isV2ProjectExtensions(project.v2Extensions) ? project.v2Extensions : undefined;
}

export function getV2NodeConfig(node: Pick<CheckpointNode, 'v2'>): V2NodeConfig | undefined {
  return isV2NodeConfig(node.v2) ? node.v2 : undefined;
}

export function extractV2NodeSpatialPoints(node: CheckpointNode, zones: ZoneDef[]): V2SpatialPoint[] {
  const config = getV2NodeConfig(node);
  if (!config) return [];
  const zonePoints = (...ids: (string | null | undefined)[]) =>
    buildZoneAreaSpatialOptions(zones.filter(zone => ids.includes(zone.id)), {})
      .map(({ stage, x, y, z, yaw, zoneId, areaIndex }) => ({
        stage, x, y, z, yaw, sourceZoneId: zoneId, sourceAreaIndex: areaIndex,
      }));
  const actionPoints = (actions: V2ActionItem[] = []): V2SpatialPoint[] => actions.flatMap(action => {
    if (action.type !== 'dropItem') return [];
    const { stage, x, y, z, yaw } = action.params ?? {};
    if (typeof stage !== 'string' || !stage || typeof x !== 'number' ||
        typeof y !== 'number' || typeof z !== 'number' || ![x, y, z].every(Number.isFinite)) return [];
    return [{ stage, x, y, z, yaw: typeof yaw === 'number' && Number.isFinite(yaw) ? yaw : 0 }];
  });
  switch (config.nodeType) {
    case 'objective': return [...zonePoints(node.zoneId, config.returnZoneId),
      ...actionPoints(config.onMetActions), ...actionPoints(config.onViolateActions), ...actionPoints(config.onCompleteActions)];
    case 'npc': return [
      ...(config.spawnPoint ? [config.spawnPoint] : []),
      ...(config.waypoints ?? []).map(({ stage, x, y, z, yaw, sourceZoneId, sourceAreaIndex }) => ({
        stage, x, y, z, yaw: yaw ?? 0, sourceZoneId, sourceAreaIndex,
      })),
    ];
    case 'interact': return [config.point, ...actionPoints(config.onInteractActions)];
    case 'stageWarp': return [config.destination];
    case 'orgasmEdge': return [...(config.requireInsideZone ? zonePoints(node.zoneId) : []),
      ...actionPoints(config.onEachOrgasmActions), ...actionPoints(config.onCompleteActions)];
    case 'actionStep': return actionPoints(config.actions);
    default: return [];
  }
}

export function computeSubtitleTotalDurationSec(node: V2SubtitleNode): number {
  // Object_Text.Update() drains queued lines sequentially (FIFO): each entry consumes delay + duration.
  return node.lines.reduce((total, line) => total + line.delaySec + line.durationSec, 0);
}
