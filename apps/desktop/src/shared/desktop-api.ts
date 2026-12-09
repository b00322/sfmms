import type { MapDescriptor, Project, SidecarExtract, SidecarHealth, SidecarScan, Vec3 } from './contracts';

import type { ImportResult } from './mission-backend';
import type { summarizeValidation } from './mission-validator';

export type V1Import = ImportResult & { sourceLabel: string };
export type V1DirectoryExport = { outputDir: string; files: string[]; stats: { files: number; bytes: number } };
export type V1ZipExport = { zipPath: string; files: string[]; bytes: number };
export type SyncPreview = {
  gameDir: string;
  targetDir: string;
  targetSubdir: string;
  files: { fileName: string; willOverwrite: boolean; bytes: number }[];
  untouchedSiblings: string[];
  validationSummary: ReturnType<typeof summarizeValidation>;
};

export const healthChannel = 'extractor:health';
export const channels = {
  getSettings: 'studio:settings',
  setUiLocale: 'studio:ui-locale',
  selectGameDir: 'studio:game-dir',
  selectBundleFile: 'studio:bundle',
  scanMaps: 'studio:scan',
  extractMap: 'studio:extract',
  getCacheStats: 'studio:cache-stats',
  clearCache: 'studio:clear-cache',
  loadGroundTruthLandmarks: 'studio:landmarks',
  openProject: 'studio:project-open',
  saveProject: 'studio:project-save',
  saveProjectAs: 'studio:project-save-as',
  loadV2SampleProject: 'studio:project-v2-sample',
  loadSampleProject: 'studio:project-sample',
  importV1Files: 'studio:v1-files',
  importV1Directory: 'studio:v1-directory',
  exportV1Directory: 'studio:v1-export-directory',
  exportV1Zip: 'studio:v1-export-zip',
  previewSyncToGame: 'studio:v1-sync-preview',
  syncToGame: 'studio:v1-sync',
} as const;

export type HealthResult = { health: SidecarHealth } | { error: string };
export type UiLocale = 'zh-CN' | 'en' | 'ja';

export function isUiLocale(value: unknown): value is UiLocale {
  return value === 'zh-CN' || value === 'en' || value === 'ja';
}

export type Settings = { uiLocale?: UiLocale; gameDir: string | null; cacheDir: string; recentMapId: string | null };
export type CacheStats = { maps: number; files: number; bytes: number };
export type ScanResult = SidecarScan & { thumbnails: Record<string, string> };
export type NativePoi = Vec3 & { type: string; label: string; name: string; path: string };
export type LoadedMap = {
  meta: SidecarExtract;
  descriptor?: MapDescriptor;
  sceneUrl: string;
  colliderUrl: string;
  pois: NativePoi[];
  boundariesUrl: string | null;
};
export type LandmarkMap = { mapId: string; landmarks: (Vec3 & { id: string; label: string })[] };
export type ProjectFile<Path extends string | null = string> = { filePath: Path; project: Project };

export interface DesktopApi {
  importV1Files(): Promise<V1Import | null>;
  importV1Directory(): Promise<V1Import | null>;
  exportV1Directory(project: Project): Promise<V1DirectoryExport | null>;
  exportV1Zip(project: Project): Promise<V1ZipExport | null>;
  exportMissionDirectory(project: Project): Promise<V1DirectoryExport | null>;
  exportMissionZip(project: Project): Promise<V1ZipExport | null>;
  previewSyncToGame(project: Project): Promise<SyncPreview>;
  syncToGame(project: Project, confirmedTargetDir: string): Promise<SyncPreview>;
  health(): Promise<HealthResult>;
  getSettings(): Promise<Settings>;
  setUiLocale(locale: UiLocale): Promise<void>;
  selectGameDir(): Promise<string | null>;
  selectBundleFile(): Promise<string | null>;
  scanMaps(gameDir: string): Promise<ScanResult>;
  extractMap(gameDir: string, mapSelector: string): Promise<LoadedMap>;
  getCacheStats(): Promise<CacheStats>;
  clearCache(): Promise<CacheStats>;
  loadGroundTruthLandmarks(): Promise<LandmarkMap[]>;
  openProject(): Promise<ProjectFile | null>;
  saveProject(filePath: string, project: Project): Promise<ProjectFile>;
  saveProjectAs(project: Project, suggestedName: string, sourcePath?: string | null): Promise<ProjectFile | null>;
  loadV2SampleProject(): Promise<ProjectFile<null>>;
  loadSampleProject(): Promise<ProjectFile<null>>;
}

declare global {
  interface Window {
    desktop: DesktopApi;
  }
}
