import { translate, useLocaleStore, type MessageKey } from './i18n';
import {
  ArrowHelper, BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, EdgesGeometry,
  Group, Line, LineBasicMaterial, LineLoop, LineSegments, Matrix3, Mesh, MeshBasicMaterial, Plane,
  Raycaster, RingGeometry, SphereGeometry, Sprite, SpriteMaterial, Vector2, Vector3, type PerspectiveCamera,
} from 'three';
import { CoordinateConverter } from '../shared/coordinate-converter';
import { buildSpatialRoutes, type RouteKind } from '../shared/spatial-routes';
import { selectedCheckpoint } from './project-store';
import { extractV2NodeSpatialPoints, getV2NodeConfig } from '../shared/v2-model';
import type { V2SpatialPoint } from '../shared/v2-contracts';
import { useStudio } from './store';
import type { Vec3 } from '../shared/contracts';
import type { GroundProbe } from './camera';
import { isHidden, orientation, selection, useZones } from './zone-store';
import { areaAnchor, areaCenter, boxMetricsToCuboid, cuboidToBoxMetrics, colors, moveArea, round, type SpatialArea } from './zones';

export const vector = (position: Vec3) => {
  const { x, y, z } = CoordinateConverter.position(position);
  return new Vector3(x, y, z);
};
const unity = (point: Vector3) => CoordinateConverter.position(point);
const rounded = (point: Vector3) => {
  const { x, y, z } = unity(point);
  return { x: round(x), y: round(y), z: round(z) };
};
const up = new Vector3(0, 1, 0);
const routeColors: Record<Exclude<RouteKind, 'otherTrack'>, string> = {
  incoming: '#ffd27e', outgoing: '#72ffdb', violate: '#ff847e', activeTrack: '#87bbeb',
};
const direction = (yaw: number) => new Vector3(0, 0, 1).applyAxisAngle(up, -yaw * Math.PI / 180);

function ring(radius: number, color: string, vertical = false) {
  const points = Array.from({ length: 64 }, (_, i) => {
    const angle = i * Math.PI / 32;
    const x = radius * Math.cos(angle), y = radius * Math.sin(angle);
    return vertical ? new Vector3(x, y, 0) : new Vector3(x, 0, y);
  });
  return new LineLoop(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color, toneMapped: false }));
}

function arrow(from: Vector3, to: Vector3, color: string, maxHead: number) {
  const delta = to.clone().sub(from);
  const length = delta.length();
  const head = Math.min(length * 0.28, maxHead);
  const result = new ArrowHelper(delta.normalize(), from, length, color, head, head * 0.48);
  // ArrowHelper shares its default geometry across instances.
  result.line.geometry = result.line.geometry.clone();
  result.cone.geometry = result.cone.geometry.clone();
  return result;
}

function clear(root: Group) {
  root.traverse(object => {
    if (object instanceof Sprite) {
      object.material.map?.dispose();
      object.material.dispose();
    } else if (object instanceof Mesh || object instanceof Line) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
  root.clear();
}

type Handle = 'xz' | 'y' | 'radius' | 'height' | 'length' | 'width';
const handles: Record<Handle, [string, MessageKey]> = {
  xz: ['XZ', "moveHorizontally"], y: ['Y', "moveVertically"], radius: ['R', "adjustRadius"], height: ['H', "adjustHeight"],
  length: ['L', "adjustLength"], width: ['W', "adjustWidth"],
};
type Drag = { kind: Handle; area: SpatialArea; plane: Plane; start: Vector3; axis: Vector3; pointer: number };

function cuboidAxes(area: Extract<SpatialArea, { type: 'cuboid' }>) {
  const length = new Vector3(area.x1 - area.x2, 0, area.z2 - area.z1);
  if (length.lengthSq() === 0) length.set(0, 0, 1);
  length.normalize();
  return { length, width: new Vector3().crossVectors(up, length) };
}

export function zoneViewport(host: HTMLElement, camera: PerspectiveCamera, stage: string,
  targets: () => [Mesh[], Mesh[]], ground: GroundProbe, invalidate: () => void,
  focus: (anchor: Vector3, yaw: number, size: number) => boolean) {
  const root = new Group();
  const volumes = new Group();
  const actionMarker = new Group();
  const v2Markers = new Group();
  let v2MarkerCount = 0;
  const halo = new Mesh(new RingGeometry(0.26, 0.38, 48), new MeshBasicMaterial({
    color: '#87fff0', transparent: true, opacity: 0.7, side: DoubleSide, depthWrite: false, toneMapped: false,
  }));
  halo.rotation.x = -Math.PI / 2;
  halo.visible = false;
  const axisLine = new Line(new BufferGeometry().setFromPoints([new Vector3(), new Vector3(), new Vector3()]),
    new LineBasicMaterial({ color: '#9fc0ff', depthTest: false, toneMapped: false }));
  axisLine.frustumCulled = false;
  axisLine.renderOrder = 10;
  root.add(volumes, actionMarker, v2Markers, halo, axisLine);
  const ray = new Raycaster();
  const markerLayer = document.createElement('div');
  markerLayer.className = 'gizmo-layer';
  host.append(markerLayer);
  const markers = (Object.entries(handles) as [Handle, [string, MessageKey]][]).map(([kind, [label, title]]) => {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'gizmo-handle';
    marker.textContent = label;
    marker.title = translate(title);
    marker.setAttribute('aria-label', marker.title);
    marker.dataset.handle = kind;
    marker.hidden = true;
    markerLayer.append(marker);
    return { kind, marker, title };
  });
  let drag: Drag | null = null;
  let clickStart: { x: number; y: number; pointer: number } | null = null;
  let meshes: Mesh[] = [];
  let selected: SpatialArea | undefined;
  let lastPointer: { x: number; y: number; shift: boolean } | null = null;
  let menu: HTMLButtonElement | null = null;
  const unsubscribeLocale = useLocaleStore.subscribe(() => {
    for (const { marker, title } of markers) {
      marker.title = translate(title);
      marker.setAttribute('aria-label', marker.title);
    }
    if (menu) menu.textContent = translate('moveCurrentAreaHere');
  });

  function rebuild() {
    clear(volumes);
    const state = useZones.getState();
    const anchors = new Map<string, Vector3>();
    const { link3D, onlyActiveZone } = useStudio.getState();
    const checkpoint = selectedCheckpoint(state);
    const activeZoneId = onlyActiveZone ? checkpoint?.zoneId || state.selectedZoneId : null;
    const filterZone = state.zones.some(zone => zone.id === activeZoneId) ? activeZoneId : null;
    const activeFlowZone = (link3D || onlyActiveZone ? checkpoint?.zoneId : undefined) ?? '';
    meshes = [];
    selected = undefined;
    for (const zone of state.zones) {
      if (isHidden(state, zone.id)) continue;
      const showVolume = !filterZone || zone.id === filterZone;
      const color = zone.color || colors[0];
      let routePoint: Vector3 | undefined;
      zone.areas.forEach((area, index) => {
        if (area.stage !== stage || area.type === 'stage') return;
        const anchor = vector(areaAnchor(area));
        const center = vector(areaCenter(area));
        routePoint ??= new Vector3(anchor.x, anchor.y + 0.08, anchor.z);
        if (!showVolume) return;
        const highlighted = zone.id === state.selectedZoneId && index === state.selectedAreaIndex;
        if (highlighted) selected = area;
        const edgeColor = highlighted ? '#f7ffff' : color;
        const volume = new Group();
        volume.position.copy(center);
        const fill = new MeshBasicMaterial({ color, transparent: true, opacity: highlighted ? 0.25 : 0.17,
          depthWrite: false, toneMapped: false, side: DoubleSide, forceSinglePass: true });
        let mesh: Mesh;
        if (area.type === 'sphere') {
          mesh = new Mesh(new SphereGeometry(area.r, 40, 24), fill);
          if (!area.outlineHidden || highlighted) {
            const meridian = ring(area.r, edgeColor, true);
            const second = ring(area.r, edgeColor, true);
            second.rotation.y = Math.PI / 2;
            volume.add(ring(area.r, edgeColor), meridian, second);
          }
          const projection = ring(area.r, color);
          projection.position.y = (ground(anchor.x, anchor.z, anchor.y + 0.05, anchor.y - area.r - 3) ?? anchor.y) - center.y + 0.025;
          volume.add(projection);
        } else if (area.type === 'cylinder') {
          mesh = new Mesh(new CylinderGeometry(area.r, area.r, area.h, 40), fill);
          if (!area.outlineHidden || highlighted) {
            const bottom = ring(area.r, edgeColor), top = ring(area.r, edgeColor);
            bottom.position.y = -area.h / 2;
            top.position.y = area.h / 2;
            volume.add(bottom, top);
          }
        } else {
          const dx = area.x1 - area.x2, dz = area.z2 - area.z1;
          const length = Math.max(0.001, Math.hypot(dx, dz));
          const geometry = new BoxGeometry(area.w, area.h, length);
          const position = geometry.attributes.position;
          for (let i = 0; i < position.count; i++) {
            position.setY(i, position.getY(i) + position.getZ(i) / length * (area.y2 - area.y1));
          }
          geometry.computeVertexNormals();
          volume.rotation.y = Math.atan2(dx, dz);
          mesh = new Mesh(geometry, fill);
          if (!area.outlineHidden || highlighted) volume.add(new LineSegments(new EdgesGeometry(geometry),
            new LineBasicMaterial({ color: edgeColor, toneMapped: false })));
        }
        mesh.userData = { id: zone.id, index };
        meshes.push(mesh);
        volume.add(mesh);
        volumes.add(volume);
        if (zone.id === activeFlowZone) {
          const width = area.type === 'cuboid' ? Math.max(area.w / 2, Math.hypot(area.x2 - area.x1, area.z2 - area.z1) / 2) : area.r;
          const emphasis = ring(Math.max(0.36, width + 0.16), '#87fff0');
          emphasis.position.copy(anchor).addScaledVector(up, 0.12);
          volumes.add(emphasis);
        }
        if (highlighted) {
          const dot = new Mesh(new SphereGeometry(0.075, 12, 8), new MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
          dot.position.copy(anchor);
          dot.position.y += 0.04;
          volumes.add(dot);
          if (!area.compassHidden) {
            const start = anchor.clone().addScaledVector(up, 0.28);
            volumes.add(arrow(start, start.clone().addScaledVector(direction(orientation(state, zone.id)), 1.15), '#fff09a', 0.3));
          }
        }
      });
      if (routePoint) anchors.set(zone.id, routePoint);
    }
    let routeSegments = 0;
    let highlightedRoutes = 0;
    function addRoute(points: Iterable<Vector3 | undefined>, color: string, highlight = false, opacity = 1) {
      let previous: Vector3 | undefined;
      for (const point of points) {
        if (previous && point && previous.distanceToSquared(point) > 0.001) {
          const marker = arrow(previous, point, color, 0.37);
          if (opacity < 1) {
            for (const material of [marker.line.material, marker.cone.material].flat()) {
              material.transparent = true;
              material.opacity = opacity;
              material.depthWrite = false;
            }
          }
          volumes.add(marker);
          if (highlight) {
            const delta = point.clone().sub(previous);
            const length = delta.length();
            const shaftLength = length - Math.min(length * 0.28, 0.37);
            const shaft = new Mesh(new CylinderGeometry(0.023, 0.023, shaftLength, 8),
              new MeshBasicMaterial({ color, toneMapped: false }));
            shaft.position.copy(previous).addScaledVector(delta, shaftLength / (2 * length));
            shaft.quaternion.setFromUnitVectors(up, delta.divideScalar(length));
            volumes.add(shaft);
          }
          routeSegments++;
          if (highlight) highlightedRoutes++;
        }
        previous = point;
      }
    }
    if (state.tracks.some(track => track.checkpoints.some(node => node.zoneId))) {
      const target = state.selectedTarget;
      const routes = buildSpatialRoutes(state.tracks, state.zones, stage, state.activeTrackId,
        state.hiddenTrackIds, (link3D || onlyActiveZone) && checkpoint && target.kind === 'checkpoint' ? target : undefined);
      for (const route of routes) {
        const highlighted = route.kind === 'incoming' || route.kind === 'outgoing' || route.kind === 'violate';
        const color = route.kind === 'otherTrack' ? colors[route.trackIndex % colors.length] : routeColors[route.kind];
        const lift = route.edgeKind === 'violate' ? 0.34 : route.edgeKind === 'travel' ? 0.2 : 0.07;
        const from = anchors.get(route.sourceZoneId)?.clone().addScaledVector(up, lift);
        const to = anchors.get(route.targetZoneId)?.clone().addScaledVector(up, lift);
        if (!from || !to) continue;
        const offset = new Vector3().subVectors(to, from).cross(up).normalize().multiplyScalar(0.07);
        addRoute([from.add(offset), to.add(offset)], color, highlighted, route.kind === 'otherTrack' ? 0.5 : 1);
      }
    } else {
      addRoute(anchors.values(), '#fff09a');
    }
    root.updateMatrixWorld(true);
    host.dataset.zoneVolumes = String(meshes.length);
    host.dataset.routeSegments = String(routeSegments);
    host.dataset.highlightedRoutes = String(highlightedRoutes);
    host.dataset.activeFlowZone = activeFlowZone;
    invalidate();
  }

  function updateV2Markers() {
    clear(v2Markers);
    v2MarkerCount = 0;
    const state = useZones.getState();
    if (state.meta.mode !== 'v2') { invalidate(); return; }
    const selected = selectedCheckpoint(state);
    const activeTrack = state.tracks.find(track => track.id === state.activeTrackId && !state.hiddenTrackIds.includes(track.id));
    const checkpoints = selected ? [selected] : activeTrack?.checkpoints ?? [];
    const marker = (point: V2SpatialPoint, kind: 'npc' | 'waypoint' | 'interact' | 'warp' | 'point', radius = 0.38, number?: number) => {
      if (point.stage !== stage) return;
      const color = kind === 'interact' ? '#6fd69b' : kind === 'warp' ? '#64b5f6' :
        kind === 'npc' || kind === 'waypoint' ? '#ffc366' : '#ff95df';
      const base = vector(point).addScaledVector(up, 0.07);
      const height = kind === 'npc' ? 1.45 : kind === 'waypoint' ? 0.5 : 0.25;
      const tip = base.clone().addScaledVector(up, height);
      const outline = ring(radius, color);
      outline.position.copy(base);
      v2Markers.add(outline, arrow(tip, tip.clone().addScaledVector(direction(point.yaw), 1.35), color, 0.36));
      if (kind === 'npc' || kind === 'waypoint') {
        const post = new Mesh(new CylinderGeometry(kind === 'npc' ? 0.2 : 0.085, kind === 'npc' ? 0.24 : 0.12, height, 12),
          new MeshBasicMaterial({ color, toneMapped: false }));
        post.position.copy(base).lerp(tip, 0.5);
        v2Markers.add(post);
      }
      if (kind === 'interact' || kind === 'warp') {
        const mark = new Mesh(new RingGeometry(kind === 'warp' ? 0.2 : radius * 0.88, radius, 48),
          new MeshBasicMaterial({ color, side: DoubleSide, transparent: true, opacity: 0.52, depthWrite: false, toneMapped: false }));
        mark.rotation.x = -Math.PI / 2;
        mark.position.copy(base);
        v2Markers.add(mark);
      }
      if (number !== undefined) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 64;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#192333';
          ctx.beginPath();
          ctx.arc(32, 32, 29, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = color;
          ctx.font = 'bold 36px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(number), 32, 32);
          const label = new Sprite(new SpriteMaterial({ map: new CanvasTexture(canvas), depthWrite: false, toneMapped: false }));
          label.position.copy(tip).addScaledVector(up, 0.33);
          label.scale.set(0.5, 0.5, 1);
          v2Markers.add(label);
        }
      }
      v2MarkerCount++;
      return base;
    };
    for (const checkpoint of checkpoints) {
      const config = getV2NodeConfig(checkpoint);
      if (config?.nodeType === 'npc') {
        let previous = config.spawnPoint ? marker(config.spawnPoint, 'npc') : undefined;
        if (!config.spawnPoint) {
          const spawn = activeTrack?.checkpoints.slice(0, activeTrack.checkpoints.indexOf(checkpoint)).reverse()
            .map(getV2NodeConfig).find(node => node?.nodeType === 'npc' && node.npcVar === config.npcVar && node.operation === 'spawn');
          if (spawn?.nodeType === 'npc' && spawn.spawnPoint) previous = marker(spawn.spawnPoint, 'npc');
        }
        for (const [index, point] of (config.waypoints ?? []).entries()) {
          const current = marker({ ...point, yaw: point.yaw ?? 0 }, 'waypoint', 0.28, index + 1);
          if (previous && current && previous.distanceToSquared(current) > 0.001) {
            const lift = new Vector3(0, 0.19, 0);
            v2Markers.add(arrow(previous.clone().add(lift), current.clone().add(lift), '#ffc366', 0.42));
          }
          previous = current;
        }
      } else if (config?.nodeType === 'interact') {
        marker(config.point, 'interact', config.radius);
        extractV2NodeSpatialPoints(checkpoint, state.zones).slice(1).forEach(point => marker(point, 'point'));
      } else if (config?.nodeType === 'stageWarp') {
        marker(config.destination, 'warp', 0.55);
      } else {
        extractV2NodeSpatialPoints(checkpoint, []).forEach(point => marker(point, 'point'));
      }
    }
    invalidate();
  }

  function updateActionMarker() {
    clear(actionMarker);
    const preview = useStudio.getState().actionPreview;
    if (preview && (!preview.stage || preview.stage === stage)) {
      const color = '#ff59da';
      const base = vector(preview).addScaledVector(up, 0.04);
      const tip = base.clone().addScaledVector(up, 0.9);
      const target = new Mesh(new RingGeometry(0.29, 0.39, 48), new MeshBasicMaterial({
        color, side: DoubleSide, toneMapped: false,
      }));
      target.rotation.x = -Math.PI / 2;
      target.position.copy(base);
      const post = new Mesh(new CylinderGeometry(0.023, 0.023, 0.9, 8),
        new MeshBasicMaterial({ color, toneMapped: false }));
      post.position.copy(base).lerp(tip, 0.5);
      const heading = arrow(tip, tip.clone().addScaledVector(direction(preview.yaw), 1.4), '#74ffef', 0.42);
      actionMarker.name = preview.label;
      actionMarker.add(target, post, heading);
    }
    invalidate();
  }

  function handlePositions(area: SpatialArea): Partial<Record<Handle, Vector3>> & { xz: Vector3; y: Vector3 } {
    const anchor = vector(areaAnchor(area));
    const right = new Vector3(Math.cos(camera.rotation.y), 0, -Math.sin(camera.rotation.y));
    const width = area.type === 'cuboid' ? area.w / 2 : area.r;
    const axes = area.type === 'cuboid' ? cuboidAxes(area) : undefined;
    const center = vector(areaCenter(area));
    return {
      ...(axes && area.type === 'cuboid' && {
        length: vector({ x: area.x2, y: area.y2 + area.h / 2, z: area.z2 }),
        width: center.addScaledVector(axes.width, area.w / 2),
      }),
      xz: anchor.clone().addScaledVector(up, 0.14),
      y: anchor.clone().addScaledVector(up, 0.78).addScaledVector(right, -Math.max(0.35, width * 0.55)),
      radius: anchor.clone().addScaledVector(up, 0.14).addScaledVector(right, width),
      height: anchor.clone().addScaledVector(up, area.type === 'sphere' ? 0 : area.h),
    };
  }

  function projectHandles() {
    camera.updateMatrixWorld();
    const positions = selected && handlePositions(selected);
    axisLine.visible = !!positions;
    if (positions) {
      const foot = positions.y.clone().setY(positions.xz.y);
      const position = axisLine.geometry.attributes.position;
      [positions.xz, foot, positions.y].forEach((p, index) => position.setXYZ(index, p.x, p.y, p.z));
      position.needsUpdate = true;
    }
    for (const { kind, marker } of markers) {
      const point = positions?.[kind]?.project(camera);
      const visible = point && Math.abs(point.x) < 1 && Math.abs(point.y) < 1 && Math.abs(point.z) < 1 &&
        (kind !== 'radius' || (selected && selected.type !== 'cuboid')) &&
        (kind !== 'height' || (selected && selected.type !== 'sphere'));
      marker.hidden = !visible;
      if (visible) {
        marker.style.left = ((1 + point.x) * 50) + '%';
        marker.style.top = ((1 - point.y) * 50) + '%';
      }
    }
  }

  function screenRay(x: number, y: number) {
    const bounds = host.getBoundingClientRect();
    camera.updateMatrixWorld();
    ray.setFromCamera(new Vector2((x - bounds.left) / bounds.width * 2 - 1,
      1 - (y - bounds.top) / bounds.height * 2), camera);
  }

  function surface() {
    const [colliders, scene] = targets();
    const collider = ray.intersectObjects(colliders, false)[0];
    const visual = ray.intersectObjects(scene, false)[0];
    // Use collision geometry on coincident surfaces, while respecting occluding visible objects.
    return collider && (!visual || collider.distance <= visual.distance + 0.055) ? collider : visual;
  }

  function preview(shift = lastPointer?.shift ?? false) {
    const state = useZones.getState();
    let hit: Vec3 | null = null;
    if (lastPointer && !drag && (shift || state.interactionMode === 'pick')) {
      screenRay(lastPointer.x, lastPointer.y);
      const result = surface();
      if (result) {
        const normal = result.face?.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(result.object.matrixWorld)) ?? up;
        halo.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), normal);
        halo.position.copy(result.point).addScaledVector(normal, 0.025);
        hit = rounded(result.point);
      }
    }
    const wasVisible = halo.visible;
    halo.visible = !!hit;
    const previous = state.hit;
    if (hit?.x !== previous?.x || hit?.y !== previous?.y || hit?.z !== previous?.z) useZones.setState({ hit });
    if (hit || wasVisible) invalidate();
  }

  function closeMenu() {
    menu?.remove();
    menu = null;
  }

  function snap() {
    const { area } = selection(useZones.getState());
    if (!area || area.stage !== stage || area.type === 'stage') return;
    const anchor = vector(areaAnchor(area));
    const y = ground(anchor.x, anchor.z, anchor.y + 0.08, anchor.y - 1000);
    if (y !== null) useZones.getState().editArea(moveArea(area, unity(anchor.setY(y))));
  }

  function locateRequested() {
    const point = useStudio.getState().v2SpatialFocus;
    if (point?.stage === stage) {
      if (focus(vector(point), point.yaw, 1)) useStudio.setState({ v2SpatialFocus: null });
      return;
    }
    const state = useZones.getState();
    if (state.focusStage !== stage) return;
    const { zone, area } = selection(state);
    if (zone && area && area.stage === stage && area.type !== 'stage') {
      if (focus(vector(areaAnchor(area)), orientation(state, zone.id), area.type === 'cuboid' ? Math.max(area.w / 2, area.h / 2) : area.r)) {
        useZones.setState({ focusStage: null });
      }
    }
  }

  const unsubscribe = useZones.subscribe((state, previous) => {
    if (state.zones !== previous.zones || state.selectedZoneId !== previous.selectedZoneId ||
        state.selectedAreaIndex !== previous.selectedAreaIndex || state.hidden !== previous.hidden ||
        state.orientations !== previous.orientations || state.tracks !== previous.tracks ||
        state.hiddenTrackIds !== previous.hiddenTrackIds || state.activeTrackId !== previous.activeTrackId ||
        state.selectedTarget !== previous.selectedTarget) rebuild();
    if (state.meta.mode !== previous.meta.mode || state.tracks !== previous.tracks ||
        state.hiddenTrackIds !== previous.hiddenTrackIds || state.activeTrackId !== previous.activeTrackId ||
        state.selectedTarget !== previous.selectedTarget) updateV2Markers();
    if (state.focusStage !== previous.focusStage) locateRequested();
    if (state.snapRequest !== previous.snapRequest) snap();
    if (state.interactionMode !== previous.interactionMode) {
      host.dataset.interaction = state.interactionMode;
      preview();
    }
  });
  const unsubscribeStudio = useStudio.subscribe((state, previous) => {
    if (state.v2SpatialFocus && state.v2SpatialFocus !== previous.v2SpatialFocus) locateRequested();
    if (state.actionPreview !== previous.actionPreview) updateActionMarker();
    if (state.link3D !== previous.link3D || state.onlyActiveZone !== previous.onlyActiveZone) rebuild();
  });
  host.dataset.interaction = useZones.getState().interactionMode;
  rebuild();
  updateV2Markers();
  updateActionMarker();

  function click(event: PointerEvent) {
    screenRay(event.clientX, event.clientY);
    const hitSurface = surface();
    const state = useZones.getState();
    const picking = state.interactionMode === 'pick' || event.shiftKey;
    const hitZone = ray.intersectObjects(meshes, false).find(hit => hit.distance > camera.near);
    if (picking && state.pickAction === 'move' && hitSurface) {
      const { area } = selection(state);
      if (area && area.type !== 'stage' && area.stage === stage) state.editArea(moveArea(area, rounded(hitSurface.point)));
    } else if (picking && state.pickAction === 'addArea' && hitSurface) {
      state.addAreaAtPoint(stage, rounded(hitSurface.point));
    } else if (hitZone && (!hitSurface || hitZone.distance <= hitSurface.distance + 0.055)) {
      state.select(hitZone.object.userData.id, hitZone.object.userData.index);
    } else if (picking && hitSurface) {
      state.addZone(stage, rounded(hitSurface.point));
    }
  }

  return {
    root, projectHandles, preview, closeMenu, rebuild, locateRequested, v2MarkerCount: () => v2MarkerCount,
    get dragging() { return drag !== null; },
    down(event: PointerEvent) {
      closeMenu();
      if (event.button !== 0 || drag) return false;
      screenRay(event.clientX, event.clientY);
      const kind = (event.target as HTMLElement).dataset.handle as Handle | undefined;
      if (kind && selected) {
        const position = handlePositions(selected)[kind];
        if (!position) return true;
        const boxAxis = selected.type === 'cuboid' && (kind === 'length' || kind === 'width')
          ? cuboidAxes(selected)[kind] : undefined;
        const axis = boxAxis ?? new Vector3(Math.cos(camera.rotation.y), 0, -Math.sin(camera.rotation.y));
        let normal = kind === 'xz' ? up : new Vector3(-axis.z, 0, axis.x);
        if (boxAxis) {
          const view = camera.position.clone().sub(position);
          normal = view.addScaledVector(axis, -view.dot(axis)).normalize();
          if (normal.lengthSq() === 0) return true;
        }
        const plane = new Plane().setFromNormalAndCoplanarPoint(normal, position);
        const start = ray.ray.intersectPlane(plane, new Vector3());
        if (start) {
          drag = { kind, area: selected, plane, start, axis, pointer: event.pointerId };
          useZones.getState().beginDrag();
          host.setPointerCapture(event.pointerId);
          preview();
        }
        return true;
      }
      clickStart = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      return true;
    },
    move(event: PointerEvent) {
      lastPointer = { x: event.clientX, y: event.clientY, shift: event.shiftKey };
      if (!drag) { preview(); return; }
      if (event.pointerId !== drag.pointer) return;
      screenRay(event.clientX, event.clientY);
      const point = ray.ray.intersectPlane(drag.plane, new Vector3());
      if (!point) return;
      const delta = point.sub(drag.start);
      const { area, kind } = drag;
      let next = area;
      let readout: string;
      if (area.type === 'cuboid' && (kind === 'length' || kind === 'width')) {
        const metrics = cuboidToBoxMetrics(area);
        const size = Math.max(0.2, round(metrics[kind] + 2 * delta.dot(drag.axis)));
        next = boxMetricsToCuboid(area, { [kind]: size });
        const actual = cuboidToBoxMetrics(next)[kind];
        readout = (kind === 'length' ? translate("length") : translate("width")) + actual.toFixed(2) + ' m';
      } else if (kind === 'radius' && area.type !== 'cuboid') {
        const radius = Math.max(0.2, round(area.r + delta.dot(drag.axis)));
        next = { ...area, r: radius };
        readout = translate("radius") + radius.toFixed(2) + ' m';
      } else if (kind === 'height' && area.type !== 'sphere') {
        const height = Math.max(0.3, round(area.h + delta.y));
        next = { ...area, h: height };
        readout = translate("height") + height.toFixed(2) + ' m';
      } else {
        if (kind === 'y') delta.set(0, delta.y, 0);
        if (kind === 'xz') delta.y = 0;
        const anchor = vector(areaAnchor(area)).add(delta);
        next = moveArea(area, unity(anchor));
        const p = rounded(anchor);
        readout = translate("position") + p.x + ', ' + p.y + ', ' + p.z + ')';
      }
      useZones.getState().editArea(next, true);
      useZones.setState({ dragReadout: readout });
    },
    finish(commit: boolean, event?: PointerEvent) {
      if (clickStart && (!event || event.pointerId === clickStart.pointer)) {
        const start = clickStart;
        clickStart = null;
        if (commit && event && Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 4) click(event);
      }
      if (!drag || (event && event.pointerId !== drag.pointer)) return;
      drag = null;
      useZones.getState().endDrag(commit);
      preview();
    },
    leave() { lastPointer = null; clickStart = null; preview(); },
    context(event: PointerEvent) {
      const state = useZones.getState();
      const { area } = selection(state);
      if (!area || area.type === 'stage' || area.stage !== stage) return;
      screenRay(event.clientX, event.clientY);
      const hit = surface();
      if (!hit) return;
      closeMenu();
      const point = rounded(hit.point);
      const bounds = host.getBoundingClientRect();
      menu = document.createElement('button');
      menu.type = 'button';
      menu.className = 'gizmo-menu';
      menu.textContent = translate("moveCurrentAreaHere");
      menu.style.left = Math.min(event.clientX - bounds.left, Math.max(0, bounds.width - 160)) + 'px';
      menu.style.top = Math.min(event.clientY - bounds.top, Math.max(0, bounds.height - 40)) + 'px';
      menu.onpointerdown = event => event.stopPropagation();
      menu.onclick = () => {
        const current = selection(useZones.getState()).area;
        if (current === area) useZones.getState().editArea(moveArea(area, point));
        closeMenu();
        host.focus();
      };
      host.append(menu);
      menu.focus();
    },
    dispose() {
      unsubscribeLocale();
      unsubscribe();
      unsubscribeStudio();
      if (drag) useZones.getState().endDrag(false);
      useZones.setState({ hit: null });
      clear(volumes);
      clear(actionMarker);
      clear(v2Markers);
      halo.geometry.dispose();
      halo.material.dispose();
      axisLine.geometry.dispose();
      axisLine.material.dispose();
      markerLayer.remove();
      closeMenu();
    },
  };
}
