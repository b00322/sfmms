import { app, BrowserWindow, ipcMain } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { parsePois } from '../shared/pois';
import { previewChannels, type JobMap, type PreviewJob, type RenderResult } from '../shared/preview-contract';
import type { LoadedMap } from '../shared/desktop-api';
import { Assets } from './assets';

export async function runHeadlessPreview(jobPath: string, assets: Assets) {
  const work = dirname(jobPath);
  let window: BrowserWindow | undefined;
  try {
    const job = JSON.parse(await readFile(jobPath, 'utf8')) as PreviewJob;
    const names = new Set(job.maps.flatMap(({ shots }) => shots.map(shot => shot.name)));
    const { width, height } = job.size;
    const frame = new BrowserWindow({
      show: false, width, height,
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'), sandbox: true, contextIsolation: true,
        nodeIntegration: false, backgroundThrottling: false,
        additionalArguments: ['--sfm-preview-renderer'],
      },
    });
    window = frame;
    frame.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    frame.webContents.on('will-navigate', event => event.preventDefault());
    const result = new Promise<RenderResult>((resolve, reject) => {
      frame.webContents.once('render-process-gone', (_event, details) => reject(new Error(details.reason)));
      frame.once('closed', () => reject(new Error('预览窗口提前关闭。')));
      const handle = <Args extends unknown[]>(channel: string, fn: (...args: Args) => unknown) => {
        ipcMain.handle(channel, (event, ...args: Args) => {
          if (event.sender !== frame.webContents || event.senderFrame !== frame.webContents.mainFrame) {
            throw new Error('预览 IPC 来源不匹配。');
          }
          return fn(...args);
        });
      };
      handle(previewChannels.job, () => ({
        ...job, hardware: !app.commandLine.hasSwitch('use-angle'),
      }));
      handle(previewChannels.frame, async (name: string, bytes: ArrayBuffer) => {
        if (basename(name) !== name || !/^[\p{L}\p{N}_-]+$/u.test(name) || !names.delete(name)) {
          throw new Error('无效或重复的 PNG 机位。');
        }
        const png = Buffer.from(bytes);
        if (png.length < 33 || png.readBigUInt64BE() !== 0x89504e470d0a1a0an ||
          png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) throw new Error('PNG 格式或尺寸无效。');
        await writeFile(join(work, 'shots', name + '.png'), png, { flag: 'wx' });
      });
      handle(previewChannels.done, (data: RenderResult) => {
        if (names.size) reject(new Error('未收到全部 PNG。'));
        else resolve(data);
      });
      handle(previewChannels.error, (message: string) => reject(new Error(message)));
      void frame.loadFile(join(app.getAppPath(), 'dist', 'index.html'), { query: { headlessPreview: '1' } }).catch(reject);
    });
    ipcMain.handle(previewChannels.map, async (event, index: number): Promise<LoadedMap> => {
      if (event.sender !== frame.webContents || event.senderFrame !== frame.webContents.mainFrame) {
        throw new Error('预览 IPC 来源不匹配。');
      }
      const map: JobMap | undefined = job.maps[index]?.map;
      if (!map) throw new Error('预览地图索引无效。');
      const asset = (file: string) => assets.add(file, dirname(file), 'model/gltf-binary');
      assets.clear();
      return {
        meta: map.meta, sceneUrl: asset(map.scene), colliderUrl: asset(map.colliders),
        boundariesUrl: map.boundaries ? asset(map.boundaries) : null,
        pois: map.poiFile ? parsePois(await readFile(map.poiFile, 'utf8')) : [],
      };
    });
    await writeFile(join(work, 'result.json'), JSON.stringify(await result), { flag: 'wx' });
    app.exit(0);
  } catch (error) {
    try {
      await writeFile(join(work, 'error.txt'), error instanceof Error ? error.message : String(error), { flag: 'wx' });
    } finally {
      app.exit(1);
    }
  } finally {
    window?.destroy();
  }
}
