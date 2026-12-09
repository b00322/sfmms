// Structural types derived from shared/schema. AJV enforces value constraints.
export type Vec3 = {
  x: number;
  y: number;
  z: number;
};

export type Quat = {
  rx: number;
  ry: number;
  rz: number;
  rw: number;
};

export type WorldMapRef = {
  id: string;
  displayName: string;
  stageType: string;
  sourceType: "official" | "mod" | "customBundle";
  sceneName: string;
  customBundlePath?: string | null;
};

export type AreaBase = {
  stage: string;
  outlineHidden?: boolean;
  compassHidden?: boolean;
  extensions?: Record<string, unknown>;
  [key: string]: unknown;
};

export type SphereArea = AreaBase & {
  type: "sphere";
  x: number;
  y: number;
  z: number;
  r: number;
  [key: string]: unknown;
};

export type CylinderArea = AreaBase & {
  type: "cylinder";
  x: number;
  y: number;
  z: number;
  r: number;
  h: number;
  [key: string]: unknown;
};

export type CuboidArea = AreaBase & {
  type: "cuboid";
  x1: number;
  y1: number;
  z1: number;
  x2: number;
  y2: number;
  z2: number;
  w: number;
  h: number;
  [key: string]: unknown;
};

export type StageArea = AreaBase & {
  type: "stage";
  [key: string]: unknown;
};

export type AreaDef = SphereArea | CylinderArea | CuboidArea | StageArea;

export type ZoneDef = {
  id: string;
  label?: string;
  color?: string;
  notes?: string;
  areas: Array<AreaDef>;
  extensions?: Record<string, unknown>;
};

export type LandmarkDef = {
  id: string;
  name: string;
  stage: string;
  position: Vec3;
  yaw?: number | null;
  notes?: string;
};

export type OutfitPresetDef = {
  id: string;
  name: string;
  category?: string;
  unequipAllFirst?: boolean;
  parts: Array<string>;
};

export type SubConditionDef = {
  id: string;
  condition: string;
  extensions?: Record<string, unknown>;
};

export type ItemConditionDef = {
  type: string;
  zone: string;
  extensions?: Record<string, unknown>;
};

export type NextCheckpointSelector = {
  selectorType: "NextIndex" | "SpecificId" | "RandomId";
  id?: string;
  ids?: Array<string>;
  extensions?: Record<string, unknown>;
};

export type MissionAction = {
  type: string;
  params?: Record<string, unknown>;
  presetId?: string | null;
  extensions?: Record<string, unknown>;
};

export type ConditionBlock = {
  description?: string;
  failDescription?: string;
  condition?: string;
  duration?: number;
  rp?: number;
  rpPerSec?: number;
  reset?: boolean;
  hideProgress?: boolean;
  hidePanel?: boolean;
  itemConditions?: Array<ItemConditionDef>;
  onMetCondition?: Array<MissionAction>;
  onViolateCondition?: Array<MissionAction>;
  onComplete?: Array<MissionAction>;
  nextCheckpoint?: NextCheckpointSelector | null;
  extensions?: Record<string, unknown>;
};

export type CheckpointNode = {
  uid: string;
  id?: string | null;
  label?: string;
  zoneId: string;
  category?: string | null;
  activate?: string | null;
  deactivate?: string | null;
  rpCondition?: number | null;
  missionCountCondition?: number | null;
  comment?: string | null;
  position2d: {
    x: number;
    y: number;
  };
  condition?: ConditionBlock | null;
  travelCondition?: ConditionBlock | null;
  nextCheckpoint?: NextCheckpointSelector | null;
  v2?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
};

export type MissionTrack = {
  id: string;
  fileName: string;
  title: string;
  enabled: boolean;
  listMission: boolean | null;
  addTitleInList: boolean | null;
  addTitleInPanel: boolean | null;
  zoneIdsFilter?: Array<string> | null;
  subconditions: Array<SubConditionDef>;
  checkpoints: Array<CheckpointNode>;
  extensions?: Record<string, unknown>;
};

export type Project = {
  schemaVersion: "1.0.0";
  meta: {
    id: string;
    name: string;
    author: string;
    description: string;
    mode: "v1" | "v2";
    createdAt: string;
    updatedAt: string;
    exportConfig: {
      targetSubdir: string;
      bundleAsMultiFile: boolean;
      defaultGameDir?: string | null;
    };
  };
  worldRegistry: {
    maps: Array<WorldMapRef>;
  };
  spatialCatalog: {
    zones: Array<ZoneDef>;
    landmarks: Array<LandmarkDef>;
  };
  outfitPresets: Array<OutfitPresetDef>;
  tracks: Array<MissionTrack>;
  v2Extensions: Record<string, unknown>;
};

export type SidecarExtract = {
  schemaVersion: "1.0.0";
  extractorVersion: string;
  mapId: string;
  stageType: string;
  sourceType: "official" | "mod" | "customBundle";
  sceneName: string;
  contentHash: string;
  cacheHit: boolean;
  elapsedMs: number;
  cacheDir: string;
  files: {
    sceneGlb: string;
    collidersGlb: string;
    metaJson: string;
  };
  bounds: {
    min: Vec3;
    max: Vec3;
    center: Vec3;
    size: Vec3;
  };
  coordinateSystem: {
    unityHandedness: "left";
    gltfHandedness: "right";
    axisConversion: "negateX";
    loaderOffset: Vec3;
    loaderRotationYDeg: number;
  };
  defaultCamera: {
    position: Vec3;
    lookAt: Vec3;
  };
  stats: {
    meshCount: number;
    vertexCount: number;
    triangleCount: number;
    materialCount: number;
    textureCount: number;
    terrainCount: number;
    colliderCount: number;
    colliderTriangleCount: number;
  };
  warnings: Array<string>;
};

export type SidecarHealth = {
  schemaVersion: "1.0.0";
  status: "ok" | "degraded" | "error";
  extractorVersion: string;
  dotnetRuntime: string;
  supportedUnityVersions: Array<string>;
  capabilities: {
    officialDataUnity3d: boolean;
    modAssetBundle: boolean;
    terrainMesh: boolean;
    colliderExport: boolean;
    textureDecode: boolean;
  };
  warnings?: Array<string>;
};

export type MapDescriptor = {
  id: string;
  displayName: string;
  stageType: string;
  sourceType: "official" | "mod" | "customBundle";
  sceneName: string;
  sourcePath: string;
  mapJsonPath: string | null;
  thumbnailPath: string | null;
  entryPos: Vec3 | null;
  entryYaw: number | null;
  contentHash: string;
  warnings: Array<string>;
};

export type SidecarScan = {
  schemaVersion: "1.0.0";
  extractorVersion: string;
  gameDir: string;
  unityVersion: string | null;
  maps: Array<MapDescriptor>;
  warnings: Array<string>;
};
