import * as THREE from 'three';

export type TrackedMaterial = {
  material: THREE.Material;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
};

export type Kit = {
  geometries: THREE.BufferGeometry[];
  materials: TrackedMaterial[];
  textures: THREE.Texture[];
};

export function emptyKit(): Kit {
  return { geometries: [], materials: [], textures: [] };
}

const MAP_KEYS = ['map', 'normalMap', 'roughnessMap', 'alphaMap'] as const;

/** Record geometries, materials, and textures currently under `root`. Call once after the piece is built. */
export function trackObject(root: THREE.Object3D, kit: Kit) {
  const seenG = new Set<THREE.BufferGeometry>();
  const seenM = new Set<THREE.Material>();
  const seenT = new Set<THREE.Texture>();
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.geometry && !seenG.has(mesh.geometry)) {
      seenG.add(mesh.geometry);
      kit.geometries.push(mesh.geometry);
    }
    if (!mesh.material) return;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of list) {
      if (seenM.has(material)) continue;
      seenM.add(material);
      kit.materials.push({
        material,
        opacity: material.opacity,
        transparent: material.transparent,
        depthWrite: material.depthWrite,
      });
      const mapped = material as THREE.MeshStandardMaterial;
      for (const key of MAP_KEYS) {
        const texture = mapped[key];
        if (texture && !seenT.has(texture)) {
          seenT.add(texture);
          kit.textures.push(texture);
        }
      }
    }
  });
}

export function applyOpacity(materials: TrackedMaterial[], factor: number) {
  for (const item of materials) {
    const opacity = item.opacity * factor;
    item.material.opacity = opacity;
    const fading = factor < 0.995;
    item.material.transparent = fading || item.transparent;
    item.material.depthWrite = fading ? false : item.depthWrite;
  }
}

export function disposeKit(kit: Kit) {
  for (const geometry of kit.geometries) geometry.dispose();
  for (const item of kit.materials) item.material.dispose();
  for (const texture of kit.textures) texture.dispose();
  kit.geometries.length = 0;
  kit.materials.length = 0;
  kit.textures.length = 0;
}

export function mergeGeometries(parts: THREE.BufferGeometry[]) {
  const prepared = parts.map((geometry) => (geometry.index ? geometry.toNonIndexed() : geometry));
  let count = 0;
  for (const geometry of prepared) count += geometry.getAttribute('position').count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  let cursor = 0;
  for (const geometry of prepared) {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    for (let index = 0; index < position.count; index += 1) {
      const offset = (cursor + index) * 3;
      positions[offset] = position.getX(index);
      positions[offset + 1] = position.getY(index);
      positions[offset + 2] = position.getZ(index);
      normals[offset] = normal.getX(index);
      normals[offset + 1] = normal.getY(index);
      normals[offset + 2] = normal.getZ(index);
    }
    cursor += position.count;
  }
  for (const geometry of parts) geometry.dispose();
  for (const geometry of prepared) {
    if (!parts.includes(geometry)) geometry.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return merged;
}

/** Soft disc under the subject. One small texture, no shadow map. */
export function createShadowTexture() {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x - center) / center;
      const dy = (y - center) / center;
      const falloff = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
      const alpha = falloff ** 1.7;
      const index = (y * size + x) * 4;
      data[index] = 8;
      data[index + 1] = 10;
      data[index + 2] = 14;
      data[index + 3] = Math.floor(alpha * 170);
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
