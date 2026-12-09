import type { Project } from './contracts';

export type MissionFile = { fileName: string; content: string };
export type ExportArtifact = MissionFile;
export type ExportOptions = { includeDisabled?: boolean };
export type ImportOptions = { projectName?: string };
export type ImportResult = {
  project: Project;
  warnings: string[];
  stats: { files: number; mergedSharedZones: number; disambiguatedZones: number };
};

export interface IMissionBackend {
  mode: 'v1' | 'v2';
  exportProject(project: Project, options?: ExportOptions): ExportArtifact[];
  importFiles?(files: readonly MissionFile[], options?: ImportOptions): ImportResult;
}
