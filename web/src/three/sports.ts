import * as THREE from 'three';
import type { SceneQuality, SportId } from './contract';
import { easeOutCubic, easeOutQuart } from './ease';
import { createShadowTexture, disposeKit, emptyKit, mergeGeometries, trackObject, type Kit } from './kit';
import { INK, hexColor } from './palette';

/**
 * Procedural sport sculptures. sin/cos here build profiles, seams, and intro paths.
 * The camera basis lives in camera.ts and is not rebuilt from these angles.
 */

export const SPORT_IDS = ['football', 'soccer', 'hockey', 'basketball', 'baseball', 'f1'] as const satisfies readonly SportId[];

export const SOCCER_BALL_RADIUS = 0.56;

export type SportPiece = {
  id: SportId;
  object: THREE.Group;
  materials: Kit['materials'];
  dispose: () => void;
  /** Absolute intro time in seconds. Returns false once the rest pose is held. */
  tickIntro: (elapsed: number) => boolean;
  settle: () => void;
};

export function createSport(id: SportId, quality: SceneQuality, seed: number): SportPiece {
  switch (id) {
    case 'football':
      return football(quality, seed);
    case 'soccer':
      return soccer(quality, seed);
    case 'hockey':
      return hockey(quality, seed);
    case 'basketball':
      return basketball(quality, seed);
    case 'baseball':
      return baseball(quality, seed);
    case 'f1':
      return formula(quality, seed);
    default: {
      const neverId: never = id;
      throw new Error(`Unknown sport ${neverId}`);
    }
  }
}

function segments(quality: SceneQuality, desktop: number, mobile: number) {
  return quality === 'mobile' ? mobile : desktop;
}

function lit(hex: string, roughness: number, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color: hexColor(hex), roughness, metalness });
}

function finish(id: SportId, seed: number, object: THREE.Group, kit: Kit, motion: Pick<SportPiece, 'tickIntro' | 'settle'>): SportPiece {
  object.name = id;
  object.userData.sport = id;
  object.userData.seed = seed;
  trackObject(object, kit);
  return {
    id,
    object,
    materials: kit.materials,
    dispose: () => {
      object.removeFromParent();
      disposeKit(kit);
    },
    tickIntro: motion.tickIntro,
    settle: motion.settle,
  };
}

function addStage(
  parent: THREE.Group,
  quality: SceneQuality,
  opts: { plinth: number; infield: number; infieldColor: string; shadow: number },
) {
  const radial = segments(quality, 36, 22);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(opts.plinth, opts.plinth * 1.05, 0.07, radial),
    lit(INK.plinth, 0.92, 0.02),
  );
  plinth.position.y = -0.035;
  parent.add(plinth);

  const ground = new THREE.Mesh(new THREE.CircleGeometry(opts.infield, radial), lit(opts.infieldColor, 0.88));
  // CircleGeometry faces +z. Rx(-90°) sends that normal to +y. See camera/ground test.
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.004;
  ground.name = 'ground';
  parent.add(ground);

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(opts.shadow, segments(quality, 28, 16)),
    new THREE.MeshBasicMaterial({
      map: createShadowTexture(),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.009;
  shadow.name = 'shadow';
  parent.add(shadow);
}

function football(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.25, infield: 1.05, infieldColor: INK.fieldFootball, shadow: 0.72 });

  const yards = new THREE.Mesh(yardLines(), lit(INK.yard, 0.62));
  yards.name = 'yards';
  object.add(yards);

  const bodyGeo = footballBody(quality);
  bodyGeo.computeBoundingBox();
  const halfY = bodyGeo.boundingBox?.max.y ?? 0.5;
  const body = new THREE.Mesh(bodyGeo, lit(INK.leather, 0.58, 0.02));
  body.name = 'body';
  const laces = new THREE.Mesh(laceGeometry(halfY), lit(INK.lace, 0.42));
  laces.name = 'laces';

  const orient = new THREE.Group();
  orient.rotation.y = 1.15;
  orient.add(body, laces);
  const spin = new THREE.Group();
  spin.name = 'spin';
  spin.position.y = halfY;
  spin.add(orient);
  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(spin);
  object.add(rig);

  const duration = 1.05;
  const settle = () => {
    rig.position.set(0, 0, 0);
    rig.scale.set(1, 1, 1);
    spin.rotation.set(0, 0, 0);
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    const travel = easeOutCubic(t);
    const remaining = 1 - travel;
    const lift = remaining * 0.16 + Math.sin(Math.PI * t) * 0.04;
    rig.position.set(-0.14 * remaining, lift, 0);
    spin.rotation.set(0, 0, -Math.PI * remaining);
    const land = t > 0.8 ? Math.sin(((t - 0.8) / 0.2) * Math.PI) : 0;
    rig.scale.set(1 + land * 0.03, 1 - land * 0.07, 1 + land * 0.03);
    return true;
  };
  settle();
  return finish('football', seed, object, kit, { tickIntro, settle });
}

function footballBody(quality: SceneQuality) {
  const points: THREE.Vector2[] = [];
  const steps = 16;
  for (let index = 0; index <= steps; index += 1) {
    const y = -1 + (2 * index) / steps;
    const radius = Math.pow(Math.max(0, 1 - y * y), 0.72) * 0.4;
    points.push(new THREE.Vector2(Math.max(radius, 0.001), y * 1.02));
  }
  const geometry = new THREE.LatheGeometry(points, segments(quality, 28, 16));
  // Lathe revolves around Y. Rz(+90°) lays the long axis along X so it crosses the screen.
  geometry.rotateZ(Math.PI / 2);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box) {
    const center = box.getCenter(new THREE.Vector3());
    geometry.translate(-center.x, -center.y, -center.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function laceGeometry(halfY: number) {
  const parts: THREE.BufferGeometry[] = [];
  const top = halfY - 0.012;
  for (const x of [-0.16, -0.08, 0, 0.08, 0.16]) {
    const bar = new THREE.BoxGeometry(0.055, 0.04, 0.22);
    bar.translate(x, top, 0);
    parts.push(bar);
  }
  const seam = new THREE.BoxGeometry(0.48, 0.014, 0.026);
  seam.translate(0, top - 0.004, 0);
  parts.push(seam);
  return mergeGeometries(parts);
}

function yardLines() {
  const parts: THREE.BufferGeometry[] = [];
  const rows = [
    { z: -0.62, length: 0.62 },
    { z: -0.32, length: 1.05 },
    { z: -0.02, length: 0.78 },
    { z: 0.28, length: 1.12 },
    { z: 0.56, length: 0.5 },
  ];
  for (const row of rows) {
    const line = new THREE.BoxGeometry(row.length, 0.008, 0.022);
    line.translate(0.08, 0.014, row.z);
    parts.push(line);
  }
  return mergeGeometries(parts);
}

function soccer(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.28, infield: 1.12, infieldColor: INK.pitchDeep, shadow: 0.62 });

  const arcGeo = new THREE.TorusGeometry(0.98, 0.016, 6, segments(quality, 48, 28), Math.PI * 1.25);
  arcGeo.rotateX(-Math.PI / 2);
  const arc = new THREE.Mesh(arcGeo, lit(INK.paint, 0.55));
  arc.position.y = 0.014;
  arc.name = 'pitch';
  object.add(arc);

  const radius = SOCCER_BALL_RADIUS;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(radius, segments(quality, 32, 20), segments(quality, 24, 14)),
    lit(INK.ball, 0.46, 0.02),
  );
  ball.name = 'body';
  const panels = soccerPanels(quality, radius);
  const orient = new THREE.Group();
  orient.rotation.y = 0.4;
  orient.add(ball, panels);
  const spin = new THREE.Group();
  spin.name = 'spin';
  spin.position.y = radius;
  spin.add(orient);
  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(spin);
  object.add(rig);

  const distance = 0.7;
  const duration = 0.9;
  const settle = () => {
    rig.position.set(0, 0, 0);
    spin.rotation.set(0, 0, 0);
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    const remaining = 1 - easeOutCubic(t);
    // Positive Z spin while traveling +x: top of the ball moves with the travel. Angle = arc length / radius.
    rig.position.set(-distance * remaining, 0, 0);
    spin.rotation.set(0, 0, (distance * remaining) / radius);
    return true;
  };
  settle();
  return finish('soccer', seed, object, kit, { tickIntro, settle });
}

function soccerPanels(quality: SceneQuality, radius: number) {
  const phi = (1 + Math.sqrt(5)) / 2;
  const verts: Array<[number, number, number]> = [
    [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
    [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
    [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
  ];
  const geometry = new THREE.CircleGeometry(1, 5);
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index += 1) {
    const point = new THREE.Vector3(position.getX(index), position.getY(index), 1.85).normalize().multiplyScalar(radius * 1.012);
    position.setXYZ(index, point.x, point.y, point.z);
  }
  geometry.computeVertexNormals();
  const material = lit(INK.panel, 0.4);
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  const mesh = new THREE.InstancedMesh(geometry, material, verts.length);
  mesh.name = 'panels';
  const dummy = new THREE.Object3D();
  const outward = new THREE.Vector3();
  const from = new THREE.Vector3(0, 0, 1);
  for (let index = 0; index < verts.length; index += 1) {
    const vert = verts[index];
    if (!vert) continue;
    outward.set(vert[0], vert[1], vert[2]).normalize();
    dummy.position.set(0, 0, 0);
    dummy.quaternion.setFromUnitVectors(from, outward);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function hockey(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.32, infield: 1.16, infieldColor: INK.fieldHockey, shadow: 0.7 });

  const ringGeo = new THREE.TorusGeometry(0.92, 0.018, 8, segments(quality, 48, 28));
  ringGeo.rotateX(-Math.PI / 2);
  const ring = new THREE.Mesh(ringGeo, lit(INK.ice, 0.35, 0.08));
  ring.position.y = 0.016;
  ring.name = 'rink';
  object.add(ring);

  const radius = 0.72;
  const height = 0.24;
  const radial = segments(quality, 40, 24);
  const side = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height * 0.62, radial, 1, true),
    lit(INK.puckSide, 0.34, 0.22),
  );
  side.name = 'puck-side';
  const bevelGeo = new THREE.TorusGeometry(radius * 0.98, height * 0.2, 6, radial);
  bevelGeo.rotateX(Math.PI / 2);
  const bevel = new THREE.Mesh(bevelGeo, lit(INK.puckSide, 0.3, 0.28));
  const top = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.94, radial), lit(INK.puckTop, 0.46, 0.08));
  top.name = 'puck-top';
  top.rotation.x = -Math.PI / 2;
  top.position.y = height * 0.34;
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.94, radial), lit(INK.puckSide, 0.5, 0.12));
  bottom.rotation.x = Math.PI / 2;
  bottom.position.y = -height * 0.34;
  const highlight = new THREE.Mesh(new THREE.BoxGeometry(radius * 1.15, 0.012, 0.045), lit('#d7e6f5', 0.18, 0.35));
  highlight.name = 'highlight';
  highlight.position.y = height * 0.36;

  const puck = new THREE.Group();
  puck.name = 'puck';
  puck.add(side, bevel, top, bottom, highlight);
  const tilt = -0.62;
  puck.rotation.x = tilt;
  puck.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(puck);
  puck.position.y = -box.min.y + 0.012;

  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(puck);
  object.add(rig);

  const distance = 0.78;
  const duration = 0.75;
  const settle = () => {
    rig.position.set(0, 0, 0);
    puck.rotation.set(tilt, 0, 0);
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    const remaining = 1 - easeOutQuart(t);
    rig.position.set(-distance * remaining, 0, 0);
    puck.rotation.set(tilt, 0.24 * remaining, 0);
    return true;
  };
  settle();
  return finish('hockey', seed, object, kit, { tickIntro, settle });
}

function basketball(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.26, infield: 1.08, infieldColor: INK.fieldBasketball, shadow: 0.6 });

  const courtGeo = new THREE.TorusGeometry(1.02, 0.015, 6, segments(quality, 40, 24), Math.PI * 0.95);
  courtGeo.rotateX(-Math.PI / 2);
  const court = new THREE.Mesh(courtGeo, lit(INK.court, 0.58));
  court.position.set(0.05, 0.014, 0.05);
  court.name = 'court';
  object.add(court);

  const radius = 0.56;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(radius, segments(quality, 32, 20), segments(quality, 24, 14)),
    lit(INK.orange, 0.68, 0.02),
  );
  ball.name = 'body';
  const seamMat = lit(INK.channel, 0.72);
  seamMat.polygonOffset = true;
  seamMat.polygonOffsetFactor = -1;
  seamMat.polygonOffsetUnits = -1;
  const seams = new THREE.Mesh(basketSeams(quality, radius), seamMat);
  seams.name = 'seams';
  const ballGroup = new THREE.Group();
  ballGroup.position.y = radius;
  ballGroup.add(ball, seams);
  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(ballGroup);
  object.add(rig);

  const duration = 0.85;
  const settle = () => {
    rig.position.set(0, 0, 0);
    rig.scale.set(1, 1, 1);
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    rig.position.set(0, Math.sin(Math.PI * t) * 0.4, 0);
    const land = t > 0.82 ? Math.sin(((t - 0.82) / 0.18) * Math.PI) * 0.05 : 0;
    rig.scale.set(1 + land * 0.4, 1 - land, 1 + land * 0.4);
    return true;
  };
  settle();
  return finish('basketball', seed, object, kit, { tickIntro, settle });
}

function basketSeams(quality: SceneQuality, radius: number) {
  const make = (turn: (geometry: THREE.BufferGeometry) => void) => {
    const geometry = new THREE.TorusGeometry(radius * 0.998, 0.012, 5, segments(quality, 48, 28));
    turn(geometry);
    return geometry;
  };
  return mergeGeometries([
    make((geometry) => geometry.rotateX(Math.PI / 2)),
    make(() => undefined),
    make((geometry) => geometry.rotateY(Math.PI / 2)),
    make((geometry) => {
      geometry.rotateY(Math.PI / 5);
      geometry.rotateZ(Math.PI / 3);
    }),
  ]);
}

function baseball(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.24, infield: 1.06, infieldColor: INK.fieldBaseball, shadow: 0.58 });

  const chalk = new THREE.Mesh(diamondChalk(), lit(INK.chalk, 0.5));
  chalk.name = 'chalk';
  object.add(chalk);

  const radius = 0.56;
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(radius, segments(quality, 32, 20), segments(quality, 24, 14)),
    lit(INK.baseball, 0.4, 0.02),
  );
  ball.name = 'body';
  const seamMat = lit(INK.stitch, 0.45);
  const seams = new THREE.Mesh(baseballSeams(radius), seamMat);
  seams.name = 'seams';
  const stitches = baseballStitches(radius);
  const spin = new THREE.Group();
  spin.name = 'spin';
  spin.position.y = radius;
  spin.add(ball, seams, stitches);
  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.add(spin);
  object.add(rig);

  const duration = 0.8;
  const settle = () => {
    rig.position.set(0, 0, 0);
    spin.rotation.set(0, 0, 0);
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    const remaining = 1 - easeOutCubic(t);
    rig.position.set(0, 0, 0.2 * remaining);
    spin.rotation.set(0, 1.15 * remaining, 0);
    return true;
  };
  settle();
  return finish('baseball', seed, object, kit, { tickIntro, settle });
}

function diamondChalk() {
  const foul = new THREE.BoxGeometry(0.95, 0.008, 0.02);
  foul.translate(-0.1, 0.014, 0.42);
  const line = new THREE.BoxGeometry(0.02, 0.008, 0.72);
  line.translate(-0.52, 0.014, 0.08);
  return mergeGeometries([foul, line]);
}

function seamPoints(radius: number, turn: number) {
  const points: THREE.Vector3[] = [];
  const steps = 28;
  const quaternion = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  for (let index = 0; index <= steps; index += 1) {
    const t = (index / steps) * Math.PI;
    const point = new THREE.Vector3(Math.cos(t), Math.sin(t) * 0.55, Math.sin(t) * Math.cos(t) * 1.25);
    point.normalize().multiplyScalar(radius + 0.012).applyQuaternion(quaternion);
    points.push(point);
  }
  return points;
}

function baseballSeams(radius: number) {
  const first = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPoints(radius, 0)), 36, 0.011, 5, false);
  const second = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seamPoints(radius, Math.PI)), 36, 0.011, 5, false);
  return mergeGeometries([first, second]);
}

function baseballStitches(radius: number) {
  const samples: THREE.Vector3[] = [];
  for (const turn of [0, Math.PI]) {
    const points = seamPoints(radius, turn);
    for (let index = 2; index < points.length - 2; index += 4) {
      const point = points[index];
      if (point) samples.push(point);
    }
  }
  const geometry = new THREE.BoxGeometry(0.05, 0.012, 0.012);
  const mesh = new THREE.InstancedMesh(geometry, lit(INK.stitch, 0.4), samples.length);
  mesh.name = 'stitches';
  const dummy = new THREE.Object3D();
  const tangent = new THREE.Vector3();
  const outward = new THREE.Vector3();
  const side = new THREE.Vector3();
  samples.forEach((point, index) => {
    const next = samples[Math.min(samples.length - 1, index + 1)];
    const prev = samples[Math.max(0, index - 1)];
    if (!next || !prev) return;
    tangent.copy(next).sub(prev);
    if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0);
    tangent.normalize();
    outward.copy(point).normalize();
    side.crossVectors(tangent, outward);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    dummy.position.copy(point).addScaledVector(outward, 0.008);
    dummy.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), side);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function formula(quality: SceneQuality, seed: number): SportPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  addStage(object, quality, { plinth: 1.34, infield: 1.18, infieldColor: INK.fieldF1, shadow: 0.78 });

  const ribbonGeo = new THREE.TorusGeometry(1.15, 0.11, 4, segments(quality, 36, 22), Math.PI * 0.72);
  ribbonGeo.rotateX(-Math.PI / 2);
  const ribbon = new THREE.Mesh(ribbonGeo, lit(INK.graphite, 0.78, 0.08));
  ribbon.scale.y = 0.16;
  ribbon.position.set(0.05, 0.02, -0.08);
  ribbon.name = 'track';
  object.add(ribbon);
  object.add(curb());

  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(0.034, 10, 8),
    new THREE.MeshStandardMaterial({
      color: hexColor(INK.coral),
      emissive: hexColor(INK.coral),
      emissiveIntensity: 0.35,
      roughness: 0.4,
    }),
  );
  glow.name = 'track-light';
  object.add(glow);

  const outer = 0.6;
  const tireGeo = new THREE.TorusGeometry(0.42, 0.18, segments(quality, 12, 8), segments(quality, 36, 22));
  tireGeo.scale(1, 1, 1.38);
  tireGeo.rotateY(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, lit(INK.rubber, 0.9, 0.02));
  tire.name = 'tire';

  const sidewallGeo = new THREE.RingGeometry(0.3, 0.5, segments(quality, 28, 18));
  sidewallGeo.rotateY(Math.PI / 2);
  const sidewallMat = lit(INK.sidewall, 0.78, 0.04);
  sidewallMat.side = THREE.DoubleSide;
  const sidewallNear = new THREE.Mesh(sidewallGeo, sidewallMat);
  sidewallNear.position.x = 0.1;
  sidewallNear.name = 'sidewall';
  const sidewallFar = new THREE.Mesh(sidewallGeo, sidewallMat);
  sidewallFar.position.x = -0.1;

  const hubGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.2, segments(quality, 20, 12));
  hubGeo.rotateZ(-Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, lit(INK.hub, 0.28, 0.82));
  hub.name = 'hub';

  const rimGeo = new THREE.TorusGeometry(0.24, 0.028, 8, segments(quality, 28, 16));
  rimGeo.rotateY(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, lit(INK.rim, 0.18, 0.9));
  rim.name = 'rim';

  const rig = new THREE.Group();
  rig.name = 'rig';
  rig.position.y = outer;
  rig.add(tire, sidewallNear, sidewallFar, hub, rim, spokes());
  object.add(rig);

  const placeLight = (t: number) => {
    const angle = -0.95 + easeOutQuart(t) * 1.35;
    glow.position.set(Math.sin(angle) * 1.02, 0.06, Math.cos(angle) * 0.38 - 0.32);
  };
  const duration = 1;
  const settle = () => {
    rig.position.set(0, outer, 0);
    rig.rotation.set(0, 0, 0);
    placeLight(1);
    const material = glow.material as THREE.MeshStandardMaterial;
    material.emissiveIntensity = 0.12;
  };
  const tickIntro = (elapsed: number) => {
    const t = elapsed / duration;
    if (t >= 1) {
      settle();
      return false;
    }
    const remaining = 1 - easeOutQuart(t);
    rig.position.set(0, outer, 0);
    rig.rotation.set(-2.5 * remaining, 0, 0);
    placeLight(t);
    const material = glow.material as THREE.MeshStandardMaterial;
    material.emissiveIntensity = 0.15 + remaining * 0.7;
    return true;
  };
  settle();
  return finish('f1', seed, object, kit, { tickIntro, settle });
}

function spokes() {
  const geometry = new THREE.BoxGeometry(0.035, 0.32, 0.04);
  const mesh = new THREE.InstancedMesh(geometry, lit(INK.rim, 0.22, 0.8), 6);
  mesh.name = 'spokes';
  const dummy = new THREE.Object3D();
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2;
    dummy.position.set(0, Math.cos(angle) * 0.2, Math.sin(angle) * 0.2);
    dummy.rotation.set(angle, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return mesh;
}

function curb() {
  const count = 8;
  const geometry = new THREE.BoxGeometry(0.11, 0.028, 0.07);
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.52, metalness: 0.02 });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = 'curb';
  const colors = new Float32Array(count * 3);
  const coral = new THREE.Color(INK.coral);
  const white = new THREE.Color(INK.text);
  const dummy = new THREE.Object3D();
  for (let index = 0; index < count; index += 1) {
    const t = index / (count - 1);
    const angle = -0.95 + t * 1.35;
    dummy.position.set(Math.sin(angle) * 1.08, 0.028, Math.cos(angle) * 0.46 - 0.28);
    dummy.rotation.set(0, -angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
    const color = index % 2 === 0 ? coral : white;
    colors[index * 3] = color.r;
    colors[index * 3 + 1] = color.g;
    colors[index * 3 + 2] = color.b;
  }
  mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
  return mesh;
}
