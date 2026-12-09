// Runtime constraints and closed object shapes are enforced by v2.schema.json.
type Locale = 'Ja' | 'En' | 'Sc' | 'Tc' | 'Ko';

export type LocalizedText = string | {
  [Key in Locale]: Record<Key, string> & Partial<Record<Exclude<Locale, Key>, string>>;
}[Locale];

export type V2MetaSetting = {
  id: string;
  name?: string;
  type: "Boolean" | "Float" | "Int" | "Label";
  title: LocalizedText;
  defaultValue?: boolean | number | string | null;
  minValue?: number | null;
  maxValue?: number | null;
};

export type V2MetaConfig = {
  title: LocalizedText;
  description: LocalizedText;
  defaultActive: boolean;
  settings: V2MetaSetting[];
};

export type V2NpcTemplate = {
  id: string;
  name: string;
  avatarType: "NewFemale" | "NewMale" | "PreviousFemale" | "PreviousMale" | "NewOba" | "NewOji";
  body: number;
  face: number;
  hair: number;
  size: number;
  glasses?: boolean;
  headset?: boolean;
  smartphone?: boolean;
  skipStrangeness: boolean;
  notes?: string;
};

export type V2VariableDef = {
  id: string;
  name: string;
  label?: string;
  scope: "session" | "save";
  valueType: "boolean" | "number" | "string";
  defaultValue: boolean | number | string;
  notes?: string;
};

export type V2CompilerOptions = {
  splitFiles: boolean;
  enableDebugLog: boolean;
  autoRestoreGameOver: boolean;
};

export type V2ProjectExtensions = {
  v2SchemaVersion: "2.0.0";
  prefix: string;
  meta: V2MetaConfig;
  npcCatalog: V2NpcTemplate[];
  variables: V2VariableDef[];
  compilerOptions: V2CompilerOptions;
};

export type V2SpatialPoint = {
  stage: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  sourceZoneId?: string | null;
  sourceAreaIndex?: number | null;
};

export type V2ActionItem = {
  id: string;
  type:
    | 'setCoatState' | 'equipOutfitPreset' | 'equipCosplay' | 'unequipCosplay' | 'unequipAllCosplay'
    | 'equipAdultToy' | 'unequipAdultToy' | 'setVibrator' | 'setHandcuffs'
    | 'addRp' | 'playSound' | 'setPlayerAction' | 'setCanGameOver' | 'setSkipStrangeness'
    | 'setStageDaytime' | 'setVariable' | 'dropItem' | 'collectItem';
  params?: Record<string, unknown>;
  presetId?: string | null;
};

export type V2ObjectiveNode = {
  nodeType: "objective";
  travelPrompt?: string;
  arrivalPrompt?: string;
  failPrompt?: string;
  condition?: string;
  travelCondition?: string;
  durationSec?: number;
  showGauge?: boolean;
  violateBehavior?: "pause" | "reset" | "returnStart";
  returnZoneId?: string | null;
  rp?: number;
  hidePanel?: boolean;
  onMetActions?: V2ActionItem[];
  onViolateActions?: V2ActionItem[];
  onCompleteActions?: V2ActionItem[];
};

export type V2ChatMessage = {
  id: string;
  sender: "npc" | "player" | "system";
  text: string;
  delaySec: number;
};

export type V2ChatChoice = {
  id: string;
  buttonText: string;
  replyText?: string;
  nextCheckpointId?: string | null;
};

export type V2ChatNode = {
  nodeType: "chat";
  contactName: string;
  blocking: boolean;
  panelPrompt?: string;
  messages: V2ChatMessage[];
  choices: V2ChatChoice[];
};

export type V2NpcWaypoint = {
  id: string;
  label: string;
  stage: string;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  compensationOffsetM?: number;
  waitSec?: number;
  actionOnArrive?: string | null;
  sourceZoneId?: string | null;
  sourceAreaIndex?: number | null;
};

export type V2NpcNode = {
  nodeType: "npc";
  operation: "spawn" | "move" | "action" | "despawn";
  npcVar: string;
  templateId?: string | null;
  spawnPoint?: V2SpatialPoint | null;
  spawnDelaySec?: number;
  waypoints?: V2NpcWaypoint[];
  waitForPlayer?: boolean;
  followDistanceM?: number;
  arrivalRadiusM?: number;
  stopAtEnd?: boolean;
  actionName?: string | null;
  panelPrompt?: string;
};

export type V2InteractOption = {
  id: string;
  label: string;
  nextCheckpointId?: string | null;
};

export type V2InteractNode = {
  nodeType: "interact";
  point: V2SpatialPoint;
  radius: number;
  promptText: string;
  travelPrompt?: string;
  requireCondition?: string;
  hideOutline?: boolean;
  hideCompass?: boolean;
  options?: V2InteractOption[];
  onInteractActions?: V2ActionItem[];
};

export type V2SubtitleLine = {
  id: string;
  speaker?: string;
  text: string;
  delaySec: number;
  durationSec: number;
  color?: string;
};

export type V2SubtitleNode = {
  nodeType: "subtitle";
  lines: V2SubtitleLine[];
  waitForCompletion: boolean;
  blackscreen?: {
    enabled: boolean;
    fadeInSec: number;
    durationSec: number;
    fadeOutSec: number;
    color?: string;
  };
};

export type V2OrgasmEdgeNode = {
  nodeType: "orgasmEdge";
  targetCount: number;
  panelPrompt?: string;
  requireInsideZone?: boolean;
  showGauge: boolean;
  rpPerOrgasm?: number;
  onEachOrgasmActions?: V2ActionItem[];
  onCompleteActions?: V2ActionItem[];
};

export type V2StageWarpNode = {
  nodeType: "stageWarp";
  destination: V2SpatialPoint;
  daytime?: boolean | null;
  useBlackscreen: boolean;
  lockDurationSec: number;
  panelPrompt?: string;
};

export type V2ActionStepNode = {
  nodeType: "actionStep";
  summary?: string;
  actions: V2ActionItem[];
  delayAfterSec?: number;
};

export type V2RawCodeNode = {
  nodeType: "rawCode";
  code: string;
  autoContinue: boolean;
  notes?: string;
};

export type V2NodeConfig =
  | V2ObjectiveNode
  | V2ChatNode
  | V2NpcNode
  | V2InteractNode
  | V2SubtitleNode
  | V2OrgasmEdgeNode
  | V2StageWarpNode
  | V2ActionStepNode
  | V2RawCodeNode;

export type V2NodeType = V2NodeConfig['nodeType'];
