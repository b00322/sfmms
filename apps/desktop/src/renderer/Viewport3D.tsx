import { useI18n, useLocaleStore, messages } from './i18n';
import { poiTypeLabel } from './i18n/dictionaries';
import { useEffect, useRef } from 'react';
import { Group, Matrix3, MeshStandardMaterial, PerspectiveCamera, Raycaster, Vector2, Vector3, WebGLRenderer,
  type Intersection, type Mesh, type Object3D } from 'three';
import { boundaryOverlay, chooseViewpoint, colliderOverlayFor, dispose, litScene, loadGlb, mapMarkers, prepare, rayGround } from './scene-common';
import { CoordinateConverter } from '../shared/coordinate-converter';
import { poiCoordinates } from '../shared/pois';
import { selectPoi } from './PoiPanels';
import type { LandmarkMap, LoadedMap, NativePoi } from '../shared/desktop-api';
import { entryCamera, eyeHeight, groundProbe, walkStep, type GroundProbe } from './camera';
import { useStudio, useZones } from './store';
import { vector, zoneViewport } from './zone-viewport';

export function Viewport3D({ map, landmarks }: { map: LoadedMap; landmarks: LandmarkMap[] }) {
  const { t } = useI18n();
  const mount = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = mount.current!;
    const store = useStudio;
    function webglError(error: string) {
      host.dataset.webglError = error;
      console.error('WebGL Error', error);
      store.getState().failed(error);
    }
    function reportContextError(event: Event) {
      event.preventDefault();
      webglError(event.type);
    }

    const canvas = document.createElement('canvas');
    canvas.addEventListener('webglcontextcreationerror', reportContextError);
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true });
    } catch (error) {
      webglError(String(error));
      return;
    }
    canvas.addEventListener('webglcontextlost', reportContextError);
    host.append(canvas);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const scene = litScene(renderer, map.meta.mapId);

    const camera = new PerspectiveCamera(66, 1, 0.045, 3500);
    camera.rotation.order = 'YXZ';
    const overlayMarkers = mapMarkers(map.pois, landmarks.find(item => item.mapId === map.meta.mapId)?.landmarks ?? []);
    const { markers, pois, poiMeshes } = overlayMarkers;
    scene.add(markers);
    const tooltip = document.createElement('div');
    tooltip.className = 'poi-tooltip';
    tooltip.hidden = true;
    tooltip.setAttribute('role', 'tooltip');
    host.append(tooltip);
    let boundaries = new Group();
    scene.add(pois);

    const keys = new Set<string>();
    const movement = new Vector3();
    const forward = new Vector3();
    const right = new Vector3();
    const pending = new AbortController();
    let renderRoot: Object3D | undefined;
    let colliderRoot: Object3D | undefined;
    let colliderOverlay = new Group();
    let disposeColliderOverlay: (() => void) | undefined;
    let renderMeshes: Mesh[] = [];
    let probe: GroundProbe = () => null;
    let feet: number | null = null;
    let active = false;
    let dirty = true;
    let drag = false;
    let frame = 0;
    let colliderMeshes: Mesh[] = [];
    let rightStart: { x: number; y: number; pointer: number } | null = null;
    let flight: { from: Vector3; position: Vector3; start: number; fromRotation: PerspectiveCamera['quaternion']; rotation: PerspectiveCamera['quaternion'] } | null = null;
    const zones = zoneViewport(host, camera, map.meta.stageType, () => [colliderMeshes, renderMeshes],
      (...args) => probe(...args), () => { dirty = true; }, (anchor, yaw, size) => {
        if (!active) return false;
        const target = anchor.clone().add(new Vector3(0, Math.max(0.35, size * 0.4), 0));
        const distance = Math.max(3.3, size * 2.8);
        const height = Math.max(1.7, size * 1.5);
        const candidate = chooseViewpoint(anchor, target, yaw, [{ distance, height }], renderMeshes);
        const angle = yaw * Math.PI / 180;
        const position = candidate.clear ? candidate.position
          : anchor.clone().add(new Vector3(-Math.sin(angle) * distance, height, Math.cos(angle) * distance));
        const destination = camera.clone();
        destination.position.copy(position);
        destination.lookAt(target);
        flight = { from: camera.position.clone(), position, start: performance.now(),
          fromRotation: camera.quaternion.clone(), rotation: destination.quaternion.clone() };
        store.setState({ walking: false, error: null });
        dirty = true;
        return true;
      });
    scene.add(zones.root);
    let frames = 0;
    let lastTime = performance.now();
    const entry = entryCamera(map);
    let entryFloor: number | null = null;
    const poiRay = new Raycaster();
    const mouse = new Vector2();

    function snap() {
      const { x, y, z } = camera.position;
      feet = probe(x, z, y + 0.01, map.meta.bounds.min.y - 2);
      if (feet !== null) camera.position.y = feet + eyeHeight;
      else store.setState({ walking: false, error: messages["zh-CN"].thereIsNoWalkableSurfaceBelowThis });
    }

    function reset() {
      flight = null;
      camera.position.copy(vector(entry.position));
      if (entryFloor !== null) camera.position.y = entryFloor + eyeHeight;
      tooltip.hidden = true;
      camera.lookAt(vector(entry.lookAt).add(new Vector3(0, camera.position.y - entry.position.y, 0)));
      if (store.getState().walking) snap();
      dirty = true;
    }
    reset();

    function locatePoi(poi: NativePoi) {
      if (!active) return;
      const target = vector(poi).add(new Vector3(0, 0.55, 0));
      const origin = camera.position.clone().sub(target);
      const angle = Math.atan2(origin.z, origin.x);
      for (const offset of [0, 0.8, -0.8, 1.6, -1.6, Math.PI]) {
        const position = target.clone().add(new Vector3(2.5 * Math.cos(angle + offset), 0.85, 2.5 * Math.sin(angle + offset)));
        const ground = probe(position.x, position.z, target.y + 0.25, target.y - 3);
        if (ground === null) continue;
        position.y = ground + eyeHeight;
        poiRay.set(position, target.clone().sub(position).normalize());
        poiRay.far = position.distanceTo(target) - 0.12;
        if (poiRay.intersectObjects(renderMeshes, false).length) continue;
        const destination = camera.clone();
        destination.position.copy(position);
        destination.lookAt(target);
        flight = { from: camera.position.clone(), position, start: performance.now(),
          fromRotation: camera.quaternion.clone(), rotation: destination.quaternion.clone() };
        store.setState({ walking: false, error: null });
        dirty = true;
        return;
      }
      // In tight spaces, turn toward the selected point from the current camera position.
      flight = null;
      camera.lookAt(target);
      dirty = true;
    }

    function hitPoi(event: PointerEvent): NativePoi | undefined {
      if (!store.getState().showPois || useZones.getState().interactionMode !== 'roam' ||
          event.shiftKey || useZones.getState().dragStart || event.target !== canvas) return;
      const box = canvas.getBoundingClientRect();
      mouse.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
      poiRay.setFromCamera(mouse, camera);
      poiRay.far = camera.far;
      const hit = poiRay.intersectObjects(poiMeshes, false)[0];
      if (!hit) return;
      poiRay.far = hit.distance - 0.02;
      if (!poiRay.intersectObjects(renderMeshes, false).length) return hit.object.userData.poi;
    }

    let hoveredPoi: NativePoi | undefined;
    function updatePoiTooltip(poi: NativePoi) {
      const label = poiTypeLabel(poi.type, useLocaleStore.getState().locale);
      tooltip.textContent = label + ' · ' + poi.name + '\nUnity (' + poiCoordinates(poi) + ')';
    }
    const unsubscribeLocale = useLocaleStore.subscribe(() => {
      if (hoveredPoi && !tooltip.hidden) updatePoiTooltip(hoveredPoi);
    });

    function hoverPoi(event: PointerEvent) {
      const poi = hoveredPoi = hitPoi(event);
      tooltip.hidden = !poi;
      if (!poi) return;
      updatePoiTooltip(poi);
      const box = host.getBoundingClientRect();
      tooltip.style.left = Math.max(0, Math.min(event.clientX - box.left + 14, box.width - tooltip.offsetWidth - 4)) + 'px';
      tooltip.style.top = Math.max(0, Math.min(event.clientY - box.top + 14, box.height - tooltip.offsetHeight - 4)) + 'px';
    }

    const resize = new ResizeObserver(() => {
      const { clientWidth, clientHeight } = host;
      if (!clientWidth || !clientHeight) return;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
      dirty = true;
    });
    resize.observe(host);
    const unsubscribe = store.subscribe((state, previous) => {
      if (state.walking !== previous.walking) {
        if (state.walking && active) snap();
        else feet = null;
        dirty = true;
      }
      if (state.reset !== previous.reset) reset();
      if (state.locatePoi && state.locatePoi !== previous.locatePoi) locatePoi(state.locatePoi.poi);
      if (!state.showPois) tooltip.hidden = true;
      if (state.wireframe !== previous.wireframe || state.landmarks !== previous.landmarks ||
          state.showPois !== previous.showPois || state.showBoundaries !== previous.showBoundaries || state.speed !== previous.speed) dirty = true;
    });

    const moveKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight']);
    function keydown(event: KeyboardEvent) {
      if (!active || !host.clientWidth || (event.target instanceof HTMLElement &&
        event.target.closest('button,input,select,textarea,[contenteditable]'))) return;
      if (event.ctrlKey || event.metaKey) return;
      if (event.code === 'Escape') { zones.finish(false); zones.closeMenu(); }
      if (event.code.startsWith('Shift')) zones.preview(true);
      if (moveKeys.has(event.code)) {
        keys.add(event.code);
        event.preventDefault();
        dirty = true;
      }
      if (event.repeat) return;
      const state = store.getState();
      switch (event.code) {
        case 'KeyR': state.goToEntry(); break;
        case 'KeyI': store.setState({ showPois: !state.showPois }); break;
        case 'KeyB': store.setState({ showBoundaries: !state.showBoundaries }); break;
        case 'KeyC': store.setState({ wireframe: !state.wireframe }); break;
        case 'KeyF': store.setState({ walking: !state.walking, error: null }); break;
      }
    }
    function keyup(event: KeyboardEvent) {
      if (keys.delete(event.code)) dirty = true;
      if (event.code.startsWith('Shift')) zones.preview(event.shiftKey);
    }
    function blur() {
      keys.clear();
      drag = false;
      rightStart = null;
      zones.finish(false);
      zones.leave();
      tooltip.hidden = true;
      dirty = true;
    }
    function pointerDown(event: PointerEvent) {
      if (!active || zones.dragging) return;
      host.focus();
      flight = null;
      const poi = event.button === 0 && hitPoi(event);
      if (poi) {
        zones.closeMenu();
        selectPoi(poi);
        return;
      }
      if (zones.down(event) || event.button !== 2) return;
      rightStart = { x: event.clientX, y: event.clientY, pointer: event.pointerId };
      host.setPointerCapture(event.pointerId);
    }
    function pointerMove(event: PointerEvent) {
      if (!rightStart) {
        if (active) {
          zones.move(event);
          hoverPoi(event);
        }
        return;
      }
      tooltip.hidden = true;
      if (!drag && Math.hypot(event.clientX - rightStart.x, event.clientY - rightStart.y) < 4) return;
      drag = true;
      camera.rotation.y -= event.movementX * 0.003;
      camera.rotation.x = Math.max(-1.52, Math.min(1.52, camera.rotation.x - event.movementY * 0.003));
      dirty = true;
    }
    function endDrag(event: PointerEvent) {
      const commit = event.type === 'pointerup';
      zones.finish(commit, event);
      if (rightStart?.pointer !== event.pointerId) return;
      const open = commit && !drag;
      drag = false;
      rightStart = null;
      if (open) zones.context(event);
    }
    function wheel(event: WheelEvent) {
      event.preventDefault();
      if (zones.dragging) return;
      store.getState().changeSpeed(event.deltaY < 0 ? 1.2 : 1 / 1.2);
    }

    const options = { signal: pending.signal };
    window.addEventListener('keydown', keydown, options);
    window.addEventListener('keyup', keyup, options);
    window.addEventListener('blur', blur, options);
    host.addEventListener('contextmenu', event => event.preventDefault(), options);
    host.addEventListener('pointerleave', () => { zones.leave(); tooltip.hidden = true; }, options);
    host.addEventListener('pointercancel', endDrag, options);
    host.addEventListener('pointerdown', pointerDown, options);
    host.addEventListener('pointermove', pointerMove, options);
    host.addEventListener('lostpointercapture', endDrag, options);
    host.addEventListener('pointerup', endDrag, options);
    host.addEventListener('wheel', wheel, { ...options, passive: false });

    const visibilityRay = new Raycaster() as Raycaster & { firstHitOnly: boolean };
    visibilityRay.firstHitOnly = true;
    const projected = new Vector3();
    const markerTop = new Vector3();
    function visibleLandmarks() {
      if (!markers.visible) return 0;
      return markers.children.filter(marker => {
        markerTop.copy(marker.position);
        markerTop.y += 0.19;
        projected.copy(markerTop).project(camera);
        if (Math.abs(projected.x) >= 0.90 || Math.abs(projected.y) >= 0.85 || Math.abs(projected.z) >= 1) return false;
        visibilityRay.ray.origin.copy(camera.position);
        visibilityRay.ray.direction.subVectors(markerTop, camera.position).normalize();
        visibilityRay.far = camera.position.distanceTo(markerTop) - 0.05;
        return visibilityRay.intersectObjects(renderMeshes, false).length === 0;
      }).length;
    }

    function move(dt: number, speed: number, walking: boolean) {
      forward.set(-Math.sin(camera.rotation.y), 0, -Math.cos(camera.rotation.y));
      right.set(-forward.z, 0, forward.x);
      movement.set(0, walking ? 0 : Number(keys.has('KeyE')) - Number(keys.has('KeyQ')), 0);
      movement.addScaledVector(forward, Number(keys.has('KeyW')) - Number(keys.has('KeyS')));
      movement.addScaledVector(right, Number(keys.has('KeyD')) - Number(keys.has('KeyA')));
      if (!movement.lengthSq()) return false;
      movement.normalize().multiplyScalar(dt * speed);
      if (!walking) camera.position.add(movement);
      else if (feet !== null) {
        const steps = Math.max(1, Math.ceil(movement.length() / 0.18));
        movement.divideScalar(steps);
        for (let i = 0; i < steps; i++) {
          const x = camera.position.x + movement.x;
          const z = camera.position.z + movement.z;
          const y = walkStep(probe, x, z, feet);
          if (y === null) break;
          // Sweep at body height to catch thin walls between ground samples.
          const origin = camera.position.clone();
          origin.y = Math.max(feet, y - eyeHeight) + 0.85;
          const wallRay = new Raycaster(origin, movement.clone().normalize(), 0.001, movement.length());
          const walls = (hits: Intersection[]) => hits.some(hit => hit.face &&
            Math.abs(hit.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(hit.object.matrixWorld)).y) < 0.55);
          if (walls(wallRay.intersectObjects(colliderMeshes, false)) ||
              walls(wallRay.intersectObjects(renderMeshes, false))) break;
          camera.position.set(x, y, z);
          feet = y - eyeHeight;
        }
      }
      return true;
    }

    function tick(time: number) {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (time - lastTime) / 1000);
      lastTime = time;
      if (!active || renderer.getContext().isContextLost()) return;
      const { walking, speed, wireframe, landmarks, showPois, showBoundaries } = store.getState();
      const multiplier = speed * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1);
      const metersPerSecond = (walking ? 2.4 : 6) * multiplier;
      if (flight) {
        const t = Math.max(0, Math.min(1, (time - flight.start) / 420));
        const eased = t * t * (3 - 2 * t);
        camera.position.lerpVectors(flight.from, flight.position, eased);
        camera.quaternion.slerpQuaternions(flight.fromRotation, flight.rotation, eased);
        if (t === 1) flight = null;
        dirty = true;
      } else if (!zones.dragging && move(dt, metersPerSecond, walking)) {
        zones.preview();
        dirty = true;
      }
      if (!dirty) return;
      dirty = false;
      colliderOverlay.visible = wireframe;
      markers.visible = landmarks;
      pois.visible = showPois;
      boundaries.visible = showBoundaries;
      const start = performance.now();
      zones.projectHandles();
      renderer.render(scene, camera);
      const error = renderer.getContext().getError();
      if (error) {
        webglError('gl.getError() = 0x' + error.toString(16));
        active = false;
        return;
      }
      camera.getWorldDirection(forward);
      const direction = CoordinateConverter.position(forward);
      const yaw = (Math.atan2(direction.x, direction.z) * 180 / Math.PI + 360) % 360;
      store.setState({ hud: {
        position: CoordinateConverter.position(camera.position), yaw, groundY: walking ? feet : null,
        speed: metersPerSecond, multiplier, v2Markers: zones.v2MarkerCount(), frames: ++frames, triangles: renderer.info.render.triangles,
        calls: renderer.info.render.calls, frameMs: performance.now() - start,
        visibleLandmarks: visibleLandmarks(),
      } });
      store.getState().ready();
    }

    async function load(url: string) {
      const root = await loadGlb(url, pending.signal);
      if (pending.signal.aborted) {
        dispose(root);
        return;
      }
      return root;
    }

    async function loadScene() {
      renderRoot = await load(map.sceneUrl);
      if (!renderRoot) return;
      colliderRoot = await load(map.colliderUrl);
      if (!colliderRoot) return;
      if (map.boundariesUrl) {
        const original = await load(map.boundariesUrl);
        if (!original) return;
        boundaries = boundaryOverlay(original);
        scene.add(boundaries);
      }
      if (pending.signal.aborted) return;
      renderMeshes = prepare(renderRoot);
      colliderMeshes = prepare(colliderRoot);
      // Keep the original collider material for raycasts, using an overlay for display.
      const overlay = colliderOverlayFor(colliderMeshes);
      colliderOverlay = overlay.root;
      disposeColliderOverlay = overlay.dispose;
      scene.add(renderRoot, colliderOverlay);
      probe = groundProbe(rayGround(colliderMeshes), rayGround(renderMeshes));
      const { x, y, z } = camera.position;
      entryFloor = probe(x, z, y - 0.95, y - 2.45);
      host.dataset.entryFloor = entryFloor === null ? '' : String(entryFloor);
      host.dataset.boundaryCount = String(boundaries.children.length);
      host.dataset.poiCount = String(pois.children.length);
      const trees = new Set<unknown>();
      renderRoot.traverse(node => {
        if (node.userData.terrainTree !== undefined) trees.add(node.userData.terrainTree);
      });
      let terrainTextures = 0;
      let woodFloors = 0;
      for (const mesh of renderMeshes) {
        const textured = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).some(material =>
          material instanceof MeshStandardMaterial && material.map && mesh.geometry.attributes.uv);
        if (textured && mesh.userData.terrain) terrainTextures++;
        if (textured && mesh.name.startsWith('Oak_flooring_at_Y_')) woodFloors++;
      }
      host.dataset.treeCount = String(trees.size);
      host.dataset.terrainTextures = String(terrainTextures);
      host.dataset.woodFloors = String(woodFloors);
      active = true;
      reset();
      zones.rebuild();
      zones.locateRequested();
      frame = requestAnimationFrame(tick);
    }
    void loadScene().catch(error => {
      if (!pending.signal.aborted) store.getState().failed(error);
    });

    return () => {
      pending.abort();
      cancelAnimationFrame(frame);
      unsubscribe();
      unsubscribeLocale();
      zones.dispose();
      resize.disconnect();
      canvas.removeEventListener('webglcontextlost', reportContextError);
      canvas.removeEventListener('webglcontextcreationerror', reportContextError);
      if (renderRoot) dispose(renderRoot);
      if (colliderRoot) dispose(colliderRoot);
      dispose(boundaries);
      overlayMarkers.dispose();
      disposeColliderOverlay?.();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [map, landmarks]);

  return <div ref={mount} className="three-host" tabIndex={0} aria-label={t("mapNavigationCanvas")} />;
}
