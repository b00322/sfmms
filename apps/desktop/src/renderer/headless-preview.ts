import { MathUtils, PerspectiveCamera, Vector3, WebGLRenderer, type Object3D } from 'three';
import { formatCompassHeading } from '../shared/compass';
import { CoordinateConverter } from '../shared/coordinate-converter';
import type { Vec3 } from '../shared/contracts';
import type { LoadedMap } from '../shared/desktop-api';
import { cameraAngles, cameraDirection, type PreviewFrame, type PreviewJob, type PreviewShot, type RenderResult } from '../shared/preview-contract';
import { entryCamera, eyeHeight, groundProbe } from './camera';
import { boundaryOverlay, chooseViewpoint, colliderOverlayFor, dispose, litScene, loadGlb, mapMarkers, prepare, rayGround } from './scene-common';
import { useStudio, useZones } from './store';
import { vector, zoneViewport } from './zone-viewport';
import { orientation } from './zone-store';

type PreviewBridge = {
  job(): Promise<PreviewJob<unknown> & { hardware: boolean }>;
  map(index: number): Promise<LoadedMap>;
  frame(name: string, bytes: ArrayBuffer): Promise<void>;
  done(result: RenderResult): Promise<void>;
  error(message: string): Promise<void>;
};

function toUnity(value: Vec3) {
  return CoordinateConverter.position(value);
}

function hud(context: CanvasRenderingContext2D, mapId: string, shot: PreviewFrame) {
  const { pos, yaw, pitch, eyeHeight } = shot.camera;
  const mode = eyeHeight ? '1.6m人眼' : shot.view === 'overview' ? '鸟瞰' : '自由视角';
  const lines = [
    mapId + ' · ' + (shot.zoneId ? shot.zoneId + ' / ' + shot.view : shot.name),
    'Unity (' + [pos.x, pos.y, pos.z].map(value => value.toFixed(2)).join(', ') + ')',
    formatCompassHeading(yaw, 1) + ' / 俯仰 ' + Number(pitch.toFixed(1)) + '° · ' + mode,
  ];
  context.font = '14px "Microsoft YaHei", sans-serif';
  context.textBaseline = 'top';
  const width = Math.min(context.canvas.width - 20, Math.max(...lines.map(line => context.measureText(line).width)) + 20);
  context.fillStyle = 'rgba(12, 18, 27, .82)';
  context.fillRect(10, 10, width, 70);
  context.fillStyle = '#f0f6ff';
  lines.forEach((line, index) => context.fillText(line, 20, 17 + index * 20, width - 20));
}

function png(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG 编码失败。')), 'image/png');
  });
}

function glCheck(renderer: WebGLRenderer) {
  const gl = renderer.getContext();
  const error = gl.getError();
  if (gl.isContextLost() || error !== gl.NO_ERROR) throw new Error('WebGL gl.getError() = 0x' + error.toString(16));
}

async function renderMap(renderer: WebGLRenderer, camera: PerspectiveCamera, map: LoadedMap,
  shots: PreviewShot[], job: PreviewJob<unknown>, bridge: PreviewBridge, result: RenderResult) {
  const begin = performance.now();
  const id = map.meta.mapId;
  const scene = litScene(renderer, id);
  const roots: Object3D[] = [];
  const load = async (url: string) => {
    const root = await loadGlb(url);
    roots.push(root);
    return root;
  };
  const cleanup: (() => void)[] = [];
  try {
    const geometry = await load(map.sceneUrl);
    const renderMeshes = prepare(geometry);
    const colliderMeshes = prepare(await load(map.colliderUrl));
    const probe = groundProbe(rayGround(colliderMeshes), rayGround(renderMeshes));
    const colliders = shots.some(shot => shot.overlays.colliders) ? colliderOverlayFor(colliderMeshes) : undefined;
    const boundaryRoot = map.boundariesUrl && shots.some(shot => shot.overlays.boundaries)
      ? boundaryOverlay(await loadGlb(map.boundariesUrl)) : undefined;
    if (colliders) cleanup.push(colliders.dispose);
    if (boundaryRoot) roots.push(boundaryRoot);
    const markers = mapMarkers(map.pois, job.landmarks.find(item => item.mapId === id)?.landmarks ?? []);
    cleanup.push(markers.dispose);
    scene.add(geometry, markers.markers, markers.pois);
    if (colliders) scene.add(colliders.root);
    if (boundaryRoot) scene.add(boundaryRoot);
    const stage = job.project?.worldRegistry.maps.find(item => item.id === id)?.stageType ?? map.meta.stageType;
    const zones = job.project && zoneViewport(document.createElement('div'), camera, stage,
      () => [colliderMeshes, renderMeshes], probe, () => {}, () => false);
    if (zones) {
      scene.add(zones.root);
      cleanup.push(zones.dispose);
    }
    const triangles = renderMeshes.reduce((sum, mesh) => sum + (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count) / 3, 0);
    result.maps.push({ mapId: id, stageType: map.meta.stageType, triangles, durationMs: Math.round(performance.now() - begin) });
    const composed = document.createElement('canvas');
    composed.width = job.size.width;
    composed.height = job.size.height;
    const context = composed.getContext('2d');
    if (!context) throw new Error('无法创建 HUD 画布。');
    for (const shot of shots) {
      const start = performance.now();
      const { overlays } = shot;
      if (colliders) colliders.root.visible = overlays.colliders;
      if (boundaryRoot) boundaryRoot.visible = overlays.boundaries;
      markers.markers.visible = overlays.landmarks;
      markers.pois.visible = overlays.pois;
      if (zones) {
        zones.root.visible = overlays.zones;
        if (useZones.getState().selectedZoneId !== shot.zoneId) {
          useZones.setState({ selectedZoneId: shot.zoneId ?? null, selectedAreaIndex: 0 });
        }
      }
      const anchor = vector(shot.useEntry ? entryCamera(map).position : shot.pos);
      if (shot.useEntry) anchor.y -= eyeHeight;
      const groundY = shot.eyeHeight ? probe(anchor.x, anchor.z, anchor.y + 1.5, anchor.y - 4) : null;
      const pos = anchor.clone();
      if (shot.eyeHeight) pos.y = (groundY ?? anchor.y) + eyeHeight;
      let target = shot.lookAt ? vector(shot.lookAt) : pos.clone().add(vector(cameraDirection(shot.yaw, shot.pitch)));
      if (shot.overviewSize !== undefined) {
        const size = shot.overviewSize;
        target = anchor.clone().add(new Vector3(0, Math.max(0.4, size * 0.35), 0));
        const rings = [
          { distance: MathUtils.clamp(size * 2.8, 4.5, 11), height: MathUtils.clamp(size * 1.6, 2.8, 6.5) },
          { distance: MathUtils.clamp(size * 1.8, 2.4, 4.5), height: MathUtils.clamp(size, 1.8, 3) },
        ];
        pos.copy(chooseViewpoint(anchor, target, orientation(useZones.getState(), shot.zoneId!), rings, renderMeshes).position);
      }
      const angles = shot.lookAt || shot.overviewSize !== undefined
        ? cameraAngles(toUnity(pos), toUnity(target)) : { yaw: shot.yaw, pitch: shot.pitch };
      camera.position.copy(pos);
      camera.lookAt(target);
      camera.fov = shot.fov;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      glCheck(renderer);
      const frame: PreviewFrame = {
        name: shot.name, zoneId: shot.zoneId, mapId: id, view: shot.view,
        camera: { pos: toUnity(pos), ...angles, fov: shot.fov, eyeHeight: shot.eyeHeight, groundY, groundSnapped: groundY !== null },
        overlays, triangles: renderer.info.render.triangles, durationMs: Math.round(performance.now() - start),
      };
      let image = renderer.domElement;
      if (overlays.hud) {
        context.clearRect(0, 0, composed.width, composed.height);
        context.drawImage(image, 0, 0);
        hud(context, id, frame);
        image = composed;
      }
      await bridge.frame(shot.name, await (await png(image)).arrayBuffer());
      result.shots.push(frame);
    }
  } finally {
    cleanup.reverse().forEach(release => release());
    roots.forEach(root => dispose(root));
    scene.clear();
    renderer.renderLists.dispose();
  }
}

export async function HeadlessPreviewApp() {
  const bridge = (window as Window & { preview?: PreviewBridge }).preview;
  if (!bridge) throw new Error('预览 IPC 未初始化。');
  let renderer: WebGLRenderer | undefined;
  try {
    const job = await bridge.job();
    const canvas = document.createElement('canvas');
    renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, failIfMajorPerformanceCaveat: job.hardware });
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    if (job.hardware && debug && /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)))) {
      throw new Error('硬件 WebGL 不可用。');
    }
    const { width, height } = job.size;
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    const camera = new PerspectiveCamera(66, width / height, 0.045, 3500);
    if (job.project) {
      useZones.getState().loadProject(job.project);
      useStudio.setState({ onlyActiveZone: false, link3D: false });
    }
    const result: RenderResult = { maps: [], shots: [] };
    for (const [index, group] of job.maps.entries()) {
      await renderMap(renderer, camera, await bridge.map(index), group.shots, job, bridge, result);
    }
    await bridge.done(result);
  } catch (error) {
    await bridge.error(error instanceof Error ? error.message : String(error));
  } finally {
    renderer?.dispose();
  }
}
