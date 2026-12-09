import { contextBridge, ipcRenderer } from 'electron';
import { channels, healthChannel, type DesktopApi } from '../shared/desktop-api';

import { previewChannels, type RenderResult } from '../shared/preview-contract';

const api: DesktopApi = {
  importV1Files: () => ipcRenderer.invoke(channels.importV1Files),
  importV1Directory: () => ipcRenderer.invoke(channels.importV1Directory),
  exportV1Directory: (project) => ipcRenderer.invoke(channels.exportV1Directory, project),
  exportV1Zip: (project) => ipcRenderer.invoke(channels.exportV1Zip, project),
  exportMissionDirectory: (project) => ipcRenderer.invoke(channels.exportV1Directory, project),
  exportMissionZip: (project) => ipcRenderer.invoke(channels.exportV1Zip, project),
  previewSyncToGame: (project) => ipcRenderer.invoke(channels.previewSyncToGame, project),
  syncToGame: (project, confirmedTargetDir) => ipcRenderer.invoke(channels.syncToGame, project, confirmedTargetDir),
  health: () => ipcRenderer.invoke(healthChannel),
  setUiLocale: locale => ipcRenderer.invoke(channels.setUiLocale, locale),
  getSettings: () => ipcRenderer.invoke(channels.getSettings),
  selectGameDir: () => ipcRenderer.invoke(channels.selectGameDir),
  selectBundleFile: () => ipcRenderer.invoke(channels.selectBundleFile),
  scanMaps: gameDir => ipcRenderer.invoke(channels.scanMaps, gameDir),
  extractMap: (gameDir, selector) => ipcRenderer.invoke(channels.extractMap, gameDir, selector),
  getCacheStats: () => ipcRenderer.invoke(channels.getCacheStats),
  clearCache: () => ipcRenderer.invoke(channels.clearCache),
  loadGroundTruthLandmarks: () => ipcRenderer.invoke(channels.loadGroundTruthLandmarks),
  openProject: () => ipcRenderer.invoke(channels.openProject),
  saveProject: (filePath, project) => ipcRenderer.invoke(channels.saveProject, filePath, project),
  saveProjectAs: (project, suggestedName, sourcePath) => ipcRenderer.invoke(channels.saveProjectAs, project, suggestedName, sourcePath),
  loadV2SampleProject: () => ipcRenderer.invoke(channels.loadV2SampleProject),
  loadSampleProject: () => ipcRenderer.invoke(channels.loadSampleProject),
};
if (process.argv.includes('--sfm-preview-renderer')) {
  contextBridge.exposeInMainWorld('preview', {
    job: () => ipcRenderer.invoke(previewChannels.job),
    map: (index: number) => ipcRenderer.invoke(previewChannels.map, index),
    frame: (name: string, png: ArrayBuffer) => ipcRenderer.invoke(previewChannels.frame, name, png),
    done: (result: RenderResult) => ipcRenderer.invoke(previewChannels.done, result),
    error: (error: string) => ipcRenderer.invoke(previewChannels.error, error),
  });
} else {
  contextBridge.exposeInMainWorld('desktop', api);
}
