import * as THREE from 'three';

/** Camera sits on +z and looks toward the origin, so screen-right is world +x. */
export function placeStageCamera(camera: THREE.PerspectiveCamera) {
  camera.position.set(0, 4.2, 12);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
}

/** Plane z = 2, in front of the camera. Normal points +z. */
export const STREAM_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), -2);

export function pointerOnPlane(camera: THREE.PerspectiveCamera, ndcX: number, ndcY: number) {
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
  const hit = new THREE.Vector3();
  return raycaster.ray.intersectPlane(STREAM_PLANE, hit) ? hit : null;
}

const TRAIL = 56;
const STREAMS = [
  { color: 0xf6e2a8, width: 0.09, lag: 0.42, phase: 0 },
  { color: 0x9ed7b2, width: 0.055, lag: 0.28, phase: 1.7 },
  { color: 0xe7a090, width: 0.04, lag: 0.22, phase: 3.4 },
] as const;

type Stream = {
  points: THREE.Vector3[];
  mesh: THREE.Mesh;
  positions: Float32Array;
  color: number;
  width: number;
  lag: number;
  phase: number;
};

function makeStream(color: number, width: number, lag: number, phase: number): Stream {
  const positions = new Float32Array(TRAIL * 2 * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const indices: number[] = [];
  for (let index = 0; index < TRAIL - 1; index += 1) {
    const vertex = index * 2;
    indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
  }
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return {
    points: Array.from({ length: TRAIL }, () => new THREE.Vector3(0, 0.6, 2)),
    mesh: new THREE.Mesh(geometry, material),
    positions,
    color,
    width,
    lag,
    phase,
  };
}

/**
 * Night field plus pointer streamers.
 * The camera is the only view frame: screen-right is its matrix column 0.
 */
export function mountStage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x07080b, 0.055);
  const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 80);
  placeStageCamera(camera);

  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
  const view = new THREE.Vector3();
  camera.getWorldDirection(view);
  if (view.z >= 0 || right.x < 0.8) {
    throw new Error('Stage camera is not looking down -z with screen-right at +x.');
  }

  const grid = new THREE.GridHelper(56, 56, 0xe7b85a, 0x4a3d28);
  const gridMaterials = Array.isArray(grid.material) ? grid.material : [grid.material];
  for (const material of gridMaterials) {
    material.transparent = true;
    material.opacity = 0.38;
  }
  grid.position.y = -1.8;
  scene.add(grid);

  const yard = new THREE.Mesh(
    new THREE.PlaneGeometry(36, 0.03),
    new THREE.MeshBasicMaterial({ color: 0xf3dd9a, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
  );
  yard.rotation.x = -Math.PI / 2;
  yard.position.y = -1.78;
  scene.add(yard);

  const dustCount = 520;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let index = 0; index < dustCount; index += 1) {
    dustPositions[index * 3] = (Math.random() - 0.5) * 32;
    dustPositions[index * 3 + 1] = Math.random() * 7 - 1.2;
    dustPositions[index * 3 + 2] = (Math.random() - 0.5) * 24;
  }
  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
    color: 0xf6e2a8,
    size: 0.045,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  scene.add(dust);

  const gem = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85, 0),
    new THREE.MeshBasicMaterial({ color: 0xe7b85a, wireframe: true, transparent: true, opacity: 0.45 }),
  );
  gem.position.set(5.2, 2.6, -3);
  scene.add(gem);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(3.4, 0.012, 8, 90),
    new THREE.MeshBasicMaterial({ color: 0xf3dd9a, transparent: true, opacity: 0.35 }),
  );
  ring.rotation.x = Math.PI / 2.3;
  ring.position.set(-3.5, 0.2, -1);
  scene.add(ring);

  const streams = STREAMS.map((stream) => makeStream(stream.color, stream.width, stream.lag, stream.phase));
  for (const stream of streams) scene.add(stream.mesh);

  const sparkPositions = new Float32Array(96 * 3);
  for (let index = 0; index < 96; index += 1) sparkPositions[index * 3 + 1] = -20;
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparks = new THREE.Points(sparkGeometry, new THREE.PointsMaterial({
    color: 0xfff6df,
    size: 0.07,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  scene.add(sparks);
  const sparkState = Array.from({ length: 96 }, () => ({
    position: new THREE.Vector3(0, -10, 0),
    velocity: new THREE.Vector3(),
    life: 0,
  }));

  const target = new THREE.Vector3(0, 0.7, 2);
  const side = new THREE.Vector3();
  const segment = new THREE.Vector3();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let frame = 0;
  let running = true;
  let time = 0;

  const resize = () => {
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
  };

  const onMove = (event: PointerEvent) => {
    const rectangle = canvas.getBoundingClientRect();
    const ndcX = ((event.clientX - rectangle.left) / rectangle.width) * 2 - 1;
    const ndcY = -((event.clientY - rectangle.top) / rectangle.height) * 2 + 1;
    const hit = pointerOnPlane(camera, ndcX, ndcY);
    if (hit) target.copy(hit);
    document.documentElement.style.setProperty('--px', ndcX.toFixed(3));
    document.documentElement.style.setProperty('--py', ndcY.toFixed(3));
  };

  const writeRibbon = (stream: Stream, now: number) => {
    const head = target.clone();
    head.x += Math.sin(now * 3 + stream.phase) * 0.18;
    head.y += Math.cos(now * 2.4 + stream.phase) * 0.12;
    const first = stream.points[0];
    if (!first) return;
    first.lerp(head, stream.lag);
    for (let index = 1; index < stream.points.length; index += 1) {
      const previous = stream.points[index - 1];
      const point = stream.points[index];
      if (previous && point) point.lerp(previous, 0.38);
    }
    camera.getWorldDirection(view);
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    for (let index = 0; index < stream.points.length; index += 1) {
      const point = stream.points[index];
      const next = stream.points[Math.min(index + 1, stream.points.length - 1)];
      if (!point || !next) continue;
      segment.subVectors(next, point);
      if (segment.lengthSq() < 1e-6) side.copy(right);
      else side.crossVectors(segment, view);
      if (side.lengthSq() < 1e-6) side.copy(right);
      else side.normalize();
      const fade = 1 - index / stream.points.length;
      side.multiplyScalar(stream.width * fade);
      const left = index * 6;
      stream.positions[left] = point.x - side.x;
      stream.positions[left + 1] = point.y - side.y;
      stream.positions[left + 2] = point.z - side.z;
      stream.positions[left + 3] = point.x + side.x;
      stream.positions[left + 4] = point.y + side.y;
      stream.positions[left + 5] = point.z + side.z;
    }
    const attribute = stream.mesh.geometry.getAttribute('position');
    if (attribute) attribute.needsUpdate = true;
  };

  const spawnSpark = () => {
    const spark = sparkState.find((item) => item.life <= 0);
    if (!spark) return;
    spark.position.copy(target);
    spark.velocity.set((Math.random() - 0.5) * 0.8, (Math.random() - 0.2) * 0.8, (Math.random() - 0.5) * 0.4);
    spark.life = 1;
  };

  const tick = () => {
    if (!running) return;
    time += 0.016;
    const scroll = Number(document.documentElement.style.getPropertyValue('--scroll') || window.scrollY || 0);
    camera.position.y = 4.2 + scroll * 0.0016;
    camera.lookAt(0, scroll * 0.0004, 0);
    camera.updateMatrixWorld(true);
    gem.rotation.y += 0.008;
    gem.rotation.x += 0.003;
    ring.rotation.z += 0.004;
    dust.rotation.y += 0.0008;
    for (const stream of streams) writeRibbon(stream, time);
    if (Math.random() < 0.35) spawnSpark();
    for (let index = 0; index < sparkState.length; index += 1) {
      const spark = sparkState[index];
      if (!spark || spark.life <= 0) {
        sparkPositions[index * 3 + 1] = -20;
        continue;
      }
      spark.life -= 0.02;
      spark.position.addScaledVector(spark.velocity, 0.016);
      sparkPositions[index * 3] = spark.position.x;
      sparkPositions[index * 3 + 1] = spark.position.y;
      sparkPositions[index * 3 + 2] = spark.position.z;
    }
    const sparkAttribute = sparks.geometry.getAttribute('position');
    if (sparkAttribute) sparkAttribute.needsUpdate = true;
    renderer.render(scene, camera);
    frame = requestAnimationFrame(tick);
  };

  resize();
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('resize', resize);
  if (reduced) renderer.render(scene, camera);
  else frame = requestAnimationFrame(tick);

  return () => {
    running = false;
    cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('resize', resize);
    dustGeometry.dispose();
    sparkGeometry.dispose();
    gem.geometry.dispose();
    (gem.material as THREE.Material).dispose();
    ring.geometry.dispose();
    (ring.material as THREE.Material).dispose();
    (yard.material as THREE.Material).dispose();
    yard.geometry.dispose();
    for (const material of gridMaterials) material.dispose();
    grid.geometry.dispose();
    for (const stream of streams) {
      stream.mesh.geometry.dispose();
      (stream.mesh.material as THREE.Material).dispose();
    }
    (dust.material as THREE.Material).dispose();
    (sparks.material as THREE.Material).dispose();
    renderer.dispose();
  };
}
