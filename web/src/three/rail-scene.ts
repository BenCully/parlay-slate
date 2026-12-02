import * as THREE from 'three';
import { SHOWCASE_CAMERA, placeShowcaseCamera } from './camera';
import { INK, hexColor } from './palette';
import { RAIL_GLASS, RAIL_ORB_TINTS, orbTintHex } from './rail-orb';

/** One full turn in 32 seconds. Same yaw axis as the slate scene's subject. */
export const RAIL_YAW_SPEED = Math.PI / 16;

export function stepRailYaw(yaw: number, dt: number) {
  return yaw + dt * RAIL_YAW_SPEED;
}

export type RailScene = {
  setMoving: (moving: boolean) => void;
  setTint: (index: number) => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  dispose: () => void;
};

const ORB_Y = 0.42;
const idle = { setMoving() {}, setTint() {}, resize() {}, dispose() {} };

function softDot() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const draw = canvas.getContext('2d');
  if (!draw) return null;
  const glow = draw.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.35, 'rgba(255,255,255,0.45)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  draw.fillStyle = glow;
  draw.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A closed curl around the orb. The angles shape the ribbon, not a camera frame. */
function ribbonGeometry(radius: number, tilt: number, phase: number) {
  const points: THREE.Vector3[] = [];
  const steps = 56;
  for (let i = 0; i <= steps; i += 1) {
    const turn = (i / steps) * Math.PI * 2;
    const wave = Math.sin(turn * 3 + phase) * 0.07;
    const x = Math.cos(turn) * (radius + wave);
    const z = Math.sin(turn) * (radius + wave) * 0.78;
    const lift = Math.sin(turn * 2 + phase) * 0.2;
    points.push(new THREE.Vector3(
      x,
      lift * Math.cos(tilt) - z * Math.sin(tilt),
      lift * Math.sin(tilt) + z * Math.cos(tilt),
    ));
  }
  const curve = new THREE.CatmullRomCurve3(points, true);
  return new THREE.TubeGeometry(curve, 96, 0.02, 8, true);
}

/**
 * A glass orb with a few wisps, on the showcase camera pulled in along the same ray.
 * Touch steps the tint. Glass stays the body; neon only stains it.
 */
export function mountRailScene(
  canvas: HTMLCanvasElement,
  hooks: { onReady: () => void; onFailure: (reason: string) => void },
): RailScene {
  let disposed = false;
  let renderer: THREE.WebGLRenderer | null = null;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const keep = (geometry: THREE.BufferGeometry) => {
    geometries.push(geometry);
    return geometry;
  };
  const keepMaterial = <T extends THREE.Material>(material: T) => {
    materials.push(material);
    return material;
  };

  const fail = (reason: string) => {
    if (disposed) return;
    disposed = true;
    try {
      hooks.onFailure(reason);
    } catch {
      // The widget records the failure and drops the canvas.
    }
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    renderer?.dispose();
    renderer = null;
  };

  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
    if (!renderer.getContext()) throw new Error('WebGL context missing');
    renderer.setClearColor(hexColor(INK.night), 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
  } catch (error) {
    fail(error instanceof Error && error.message ? error.message : 'WebGL unavailable');
    return idle;
  }

  const live = renderer;
  if (!live) return idle;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.08, 30);
  placeShowcaseCamera(camera);
  const look = new THREE.Vector3(0, ORB_Y, 0);
  const showcaseLook = new THREE.Vector3(SHOWCASE_CAMERA.target[0], SHOWCASE_CAMERA.target[1], SHOWCASE_CAMERA.target[2]);
  const closer = camera.position.clone().sub(showcaseLook);
  closer.setLength(2.05);
  camera.position.copy(look).add(closer);
  camera.lookAt(look);

  scene.add(new THREE.HemisphereLight(0xe7eef6, 0x1a120e, 0.55));
  const key = new THREE.DirectionalLight(0xfff6ee, 2.2);
  key.position.set(2.4, 3.6, 2.2);
  const rim = new THREE.DirectionalLight(0xd7fff0, 1.6);
  rim.position.set(-2.4, 1.8, -1.6);
  scene.add(key, rim);
  const coreLight = new THREE.PointLight(hexColor(RAIL_GLASS), 0.6, 3.4, 2);
  coreLight.position.copy(look);
  scene.add(coreLight);

  const glass = keepMaterial(new THREE.MeshPhysicalMaterial({
    color: hexColor(RAIL_GLASS),
    roughness: 0.02,
    metalness: 0,
    transmission: 0.96,
    thickness: 0.35,
    ior: 1.45,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    attenuationColor: new THREE.Color(RAIL_GLASS),
    attenuationDistance: 2.4,
    emissive: new THREE.Color(RAIL_GLASS),
    emissiveIntensity: 0.05,
    transparent: true,
    opacity: 0.72,
  }));
  const shell = new THREE.Mesh(keep(new THREE.SphereGeometry(0.42, 48, 32)), glass);

  const sparkMat = keepMaterial(new THREE.MeshBasicMaterial({
    color: hexColor(RAIL_GLASS),
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const spark = new THREE.Mesh(keep(new THREE.SphereGeometry(0.045, 16, 12)), sparkMat);

  const ribbonMat = keepMaterial(new THREE.MeshBasicMaterial({
    color: hexColor(RAIL_GLASS),
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }));
  const ribbons = [0.35, 1.25].map((tilt, index) => {
    const mesh = new THREE.Mesh(keep(ribbonGeometry(0.56 + index * 0.1, tilt, index * 1.7)), ribbonMat);
    mesh.rotation.y = index * 0.9;
    return mesh;
  });

  const dot = softDot();
  if (dot) textures.push(dot);
  const motePositions = new Float32Array([
    0.2, 0.55, 0.15, -0.35, 0.2, 0.4, 0.5, -0.1, -0.2, -0.15, -0.35, 0.25, 0.05, 0.7, -0.3,
  ]);
  const moteGeometry = new THREE.BufferGeometry();
  moteGeometry.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = keepMaterial(new THREE.PointsMaterial({
    color: hexColor(RAIL_GLASS),
    map: dot ?? undefined,
    size: 0.08,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    sizeAttenuation: true,
  }));
  const motes = new THREE.Points(keep(moteGeometry), moteMat);

  const subject = new THREE.Group();
  subject.position.copy(look);
  subject.rotation.order = 'YXZ';
  subject.add(shell, spark, motes, ...ribbons);
  scene.add(subject);

  let moving = false;
  let raf = 0;
  let last = 0;
  let yaw = 0;
  let elapsed = 0;
  const shown = new THREE.Color(RAIL_GLASS);
  const goal = new THREE.Color(RAIL_GLASS);
  let shownGlow = 0.12;
  let goalGlow = 0.12;

  const apply = () => {
    glass.color.copy(shown);
    glass.emissive.copy(shown);
    glass.emissiveIntensity = shownGlow * 0.22;
    glass.attenuationColor.copy(shown);
    glass.attenuationDistance = goalGlow > 0.4 ? 0.85 : 2.4;
    glass.opacity = 0.42 + shownGlow * 0.18;
    sparkMat.color.copy(shown);
    ribbonMat.color.copy(shown);
    ribbonMat.opacity = 0.35 + shownGlow * 0.5;
    moteMat.color.copy(shown);
    moteMat.opacity = 0.25 + shownGlow * 0.4;
    coreLight.color.copy(shown);
    coreLight.intensity = 0.25 + shownGlow * 1.6;
  };

  const draw = () => {
    if (disposed) return;
    const gl = live.getContext() as { isContextLost?: () => boolean } | null;
    if (!gl || gl.isContextLost?.()) {
      fail('WebGL context lost');
      return;
    }
    subject.rotation.y = yaw;
    spark.scale.setScalar(1 + Math.sin(elapsed * 1.6) * 0.08);
    live.render(scene, camera);
  };

  const frame = (now: number) => {
    if (disposed || !moving) return;
    const dt = last === 0 ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    elapsed += dt;
    yaw = stepRailYaw(yaw, dt);
    shown.lerp(goal, 1 - Math.exp(-dt * 7));
    shownGlow += (goalGlow - shownGlow) * (1 - Math.exp(-dt * 7));
    for (let i = 0; i < ribbons.length; i += 1) ribbons[i].rotation.z = elapsed * (0.18 + i * 0.08);
    apply();
    draw();
    raf = requestAnimationFrame(frame);
  };

  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };

  const api: RailScene = {
    setMoving(next) {
      if (disposed) return;
      moving = next;
      stop();
      if (next) raf = requestAnimationFrame(frame);
      else {
        shown.copy(goal);
        shownGlow = goalGlow;
        apply();
        draw();
      }
    },
    setTint(index) {
      if (disposed) return;
      const safe = ((index % RAIL_ORB_TINTS.length) + RAIL_ORB_TINTS.length) % RAIL_ORB_TINTS.length;
      const neon = RAIL_ORB_TINTS[safe].hex != null;
      goal.set(orbTintHex(safe));
      goalGlow = neon ? 0.92 : 0.12;
      if (!moving) {
        shown.copy(goal);
        shownGlow = goalGlow;
        apply();
        draw();
      }
    },
    resize(width, height, pixelRatio) {
      if (disposed) return;
      camera.aspect = width / Math.max(1, height);
      camera.updateProjectionMatrix();
      live.setPixelRatio(pixelRatio);
      live.setSize(width, height, false);
      draw();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      live.dispose();
      renderer = null;
    },
  };

  apply();
  try {
    hooks.onReady();
  } catch {
    // The widget records readiness.
  }
  return api;
}
