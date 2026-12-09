import { translate } from './i18n';
import {
  ACESFilmicToneMapping, AmbientLight, Color, DirectionalLight, DoubleSide, EdgesGeometry, Group, HemisphereLight,
  LineBasicMaterial, LineSegments, Matrix3, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry,
  RingGeometry, CylinderGeometry, Scene, SphereGeometry, SRGBColorSpace, Texture, Vector3, Raycaster,
  type Material, type Object3D, type WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import { poiColor } from '../shared/pois';
import type { LandmarkMap, NativePoi } from '../shared/desktop-api';
import type { GroundProbe } from './camera';
import { vector } from './zone-viewport';

export function dispose(root: Object3D, keepGeometry = false) {
  const geometries = new Set<Mesh['geometry']>();
  const materials = new Set<Material>();
  const textures = new Set<Texture>();
  root.traverse(node => {
    if (!(node instanceof Mesh || node instanceof LineSegments)) return;
    geometries.add(node.geometry);
    for (const material of [].concat(node.material)) {
      materials.add(material);
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    }
  });
  if (!keepGeometry) geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
  const bitmaps = new Set<ImageBitmap>();
  for (const texture of textures) {
    if (texture.image instanceof ImageBitmap) bitmaps.add(texture.image);
    texture.dispose();
  }
  bitmaps.forEach(bitmap => bitmap.close());
}

export function prepare(root: Object3D) {
  const meshes: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (!(node instanceof Mesh) || !node.geometry.attributes.position?.count) return;
    node.geometry.boundsTree ??= new MeshBVH(node.geometry, { indirect: true });
    node.raycast = acceleratedRaycast;
    meshes.push(node);
  });
  return meshes;
}

export function rayGround(meshes: Mesh[]): GroundProbe {
  const ray = new Raycaster();
  const normalMatrix = new Matrix3();
  const normal = new Vector3();
  ray.ray.direction.set(0, -1, 0);
  return (x, z, top, bottom) => {
    ray.ray.origin.set(x, top, z);
    ray.far = top - bottom;
    const hit = ray.intersectObjects(meshes, false).find(({ face, object }) =>
      face && normal.copy(face.normal).applyNormalMatrix(normalMatrix.getNormalMatrix(object.matrixWorld)).y > 0.55);
    return hit?.point.y ?? null;
  };
}

export function litScene(renderer: WebGLRenderer, mapId: string) {
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new Scene();
  scene.background = new Color(mapId === 'Park' ? '#becfd9' : '#252e3a');
  scene.add(new HemisphereLight('#edf5ff', '#ded2c8', 1.65), new AmbientLight('#ffffff', 0.37));
  const mainLight = new DirectionalLight('#fff2db', 1.8);
  mainLight.position.set(4, 10, 6);
  const fill = new DirectionalLight('#d3e9ff', 0.85);
  fill.position.set(-5, 4, -5);
  scene.add(mainLight, fill);

  return scene;
}

export function mapMarkers(points: NativePoi[], landmarks: LandmarkMap['landmarks']) {
  const markerGeometry = new SphereGeometry(0.25, 20, 14);
  const markerMaterial = new MeshBasicMaterial({ color: '#ff251b', toneMapped: false });
  const markers = new Group();
  for (const landmark of landmarks) {
    const marker = new Mesh(markerGeometry, markerMaterial);
    marker.position.copy(vector(landmark));
    markers.add(marker);
  }
  const pois = new Group();
  const poiMeshes: Mesh[] = [];
  const diamond = new OctahedronGeometry(0.19);
  const stem = new CylinderGeometry(0.018, 0.018, 0.48, 6);
  const ring = new RingGeometry(0.17, 0.22, 20);
  ring.rotateX(-Math.PI / 2);
  const poiMaterials = new Map<string, MeshBasicMaterial>();
  for (const poi of points) {
    const anchor = new Group();
    anchor.position.copy(vector(poi));
    let material = poiMaterials.get(poi.type);
    if (!material) {
      material = new MeshBasicMaterial({ color: poiColor(poi.type), toneMapped: false, side: DoubleSide, transparent: true });
      poiMaterials.set(poi.type, material);
    }
    const head = new Mesh(diamond, material);
    head.position.y = 0.55;
    head.scale.y = 1.25;
    const pin = new Mesh(stem, material);
    pin.position.y = 0.25;
    const base = new Mesh(ring, material);
    base.position.y = 0.035;
    for (const mesh of [head, pin, base]) {
      mesh.renderOrder = 30;
      mesh.userData.poi = poi;
      poiMeshes.push(mesh);
      anchor.add(mesh);
    }
    pois.add(anchor);
  }
  return {
    markers, pois, poiMeshes,
    dispose() {
      markerGeometry.dispose();
      markerMaterial.dispose();
      diamond.dispose();
      stem.dispose();
      ring.dispose();
      poiMaterials.forEach(material => material.dispose());
    },
  };
}

export function colliderOverlayFor(colliderMeshes: Mesh[]) {
  const colliderOverlay = new Group();
  const colliderMaterial = new MeshStandardMaterial({
    color: '#42ffff', emissive: '#20cbdc', wireframe: true, transparent: true,
    opacity: 0.30, depthWrite: false, side: DoubleSide,
  });
  for (const mesh of colliderMeshes) {
    const overlay = new Mesh(mesh.geometry, colliderMaterial);
    overlay.matrix.copy(mesh.matrixWorld);
    overlay.matrixAutoUpdate = false;
    colliderOverlay.add(overlay);
  }
  return { root: colliderOverlay, dispose: () => colliderMaterial.dispose() };
}

export function boundaryOverlay(original: Object3D) {
  const boundaries = new Group();
  const boundaryFace = new MeshBasicMaterial({
    color: '#ff4d5a', opacity: 0.20, transparent: true, depthWrite: false, side: DoubleSide,
    toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const boundaryEdge = new LineBasicMaterial({
    color: '#ff4d5a', toneMapped: false, opacity: 0.88, transparent: true, depthWrite: false,
  });
  const boundaryLines = new Map<Mesh['geometry'], EdgesGeometry>();
  original.updateMatrixWorld(true);
  original.traverse(node => {
    if (!(node instanceof Mesh) || !node.geometry.attributes.position?.count) return;
    // The overlay owns the shared geometry after the source materials are released.
    const mesh = new Mesh(node.geometry, boundaryFace);
    let edges = boundaryLines.get(node.geometry);
    if (!edges) {
      edges = new EdgesGeometry(node.geometry);
      boundaryLines.set(node.geometry, edges);
    }
    mesh.add(new LineSegments(edges, boundaryEdge));
    mesh.matrix.copy(node.matrixWorld);
    mesh.matrixAutoUpdate = false;
    boundaries.add(mesh);
  });
  dispose(original, true);
  return boundaries;
}

export async function loadGlb(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(translate('readGlbFailed', response.status));
  return (await new GLTFLoader().parseAsync(await response.arrayBuffer(), '')).scene;
}

export function chooseViewpoint(anchor: Vector3, target: Vector3, yaw: number,
  rings: { distance: number; height: number }[], meshes: Mesh[]) {
  const ray = new Raycaster() as Raycaster & { firstHitOnly: boolean };
  ray.firstHitOnly = true;
  let best: Vector3 | undefined;
  let visibleDistance = -Infinity;
  for (const { distance, height } of rings) {
    for (const offset of [0, 45, -45, 90, -90, 135, -135, 180]) {
      const angle = (yaw + offset) * Math.PI / 180;
      const position = anchor.clone().add(new Vector3(-Math.sin(angle) * distance, height, Math.cos(angle) * distance));
      const line = target.clone().sub(position);
      ray.set(position, line.clone().normalize());
      ray.far = line.length() - 0.05;
      const hit = ray.intersectObjects(meshes, false)[0];
      if (!hit) return { position, clear: true };
      if (hit.distance > visibleDistance) {
        best = position;
        visibleDistance = hit.distance;
      }
    }
  }
  return { position: best!, clear: false };
}
