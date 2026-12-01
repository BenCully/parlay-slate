import * as THREE from 'three';
import type { SceneQuality, TicketSceneData } from './contract';
import { easeOutCubic } from './ease';
import { createShadowTexture, disposeKit, emptyKit, mergeGeometries, trackObject, type Kit } from './kit';
import { INK, hexColor } from './palette';

const BUILD_SECONDS = 0.36;
const ACCENT_SECONDS = 0.14;

const DIGITS = ['abcfed', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgecd', 'abc', 'abcdefg', 'abfgcd'] as const;

/** x, z, width, depth. Negative z is the top of the digit (farther from the camera, higher on screen). */
const SEGMENTS: Record<string, [number, number, number, number]> = {
  a: [0, -0.07, 0.078, 0.018],
  b: [0.04, -0.034, 0.018, 0.056],
  c: [0.04, 0.034, 0.018, 0.056],
  d: [0, 0.07, 0.078, 0.018],
  e: [-0.04, 0.034, 0.018, 0.056],
  f: [-0.04, -0.034, 0.018, 0.056],
  g: [0, 0, 0.078, 0.018],
};

export type TicketPiece = {
  object: THREE.Group;
  materials: Kit['materials'];
  /** Saved leg ids that can be picked. Empty for legacy, zero-leg, and empty mode. */
  pickIds: string[];
  dispose: () => void;
  arm: (selectedId: string | null, snap: boolean) => void;
  /** Returns true while the build or the selection accent still wants frames. */
  tick: (dt: number, selectedId: string | null, snap: boolean) => boolean;
  isBusy: () => boolean;
};

export function legIdOf(object: THREE.Object3D | null) {
  let current: THREE.Object3D | null = object;
  while (current) {
    const id = current.userData.legId;
    if (typeof id === 'string') return id;
    current = current.parent;
  }
  return null;
}

export function createTicketPiece(
  mode: 'ticket' | 'empty',
  ticket: TicketSceneData | null,
  quality: SceneQuality,
): TicketPiece {
  if (mode === 'empty') return emptyPlinth(quality);
  if (!ticket || ticket.legacy || ticket.legs.length === 0) return legacyTicket(quality);
  return legTicket(ticket, quality);
}

function lit(hex: string, roughness: number, metalness = 0) {
  const material = new THREE.MeshStandardMaterial({ color: hexColor(hex), roughness, metalness });
  material.emissive = new THREE.Color(INK.mint);
  material.emissiveIntensity = 0;
  return material;
}

function stage(parent: THREE.Group, quality: SceneQuality, radius: number) {
  const radial = quality === 'mobile' ? 20 : 32;
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 1.05, 0.07, radial),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.plinth), roughness: 0.92 }),
  );
  plinth.position.y = -0.035;
  parent.add(plinth);
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.92, radial),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.graphite), roughness: 0.9 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0.004;
  ground.name = 'ground';
  parent.add(ground);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.55, quality === 'mobile' ? 16 : 24),
    new THREE.MeshBasicMaterial({ map: createShadowTexture(), transparent: true, opacity: 0.88, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.009;
  shadow.name = 'shadow';
  parent.add(shadow);
}

function wrap(
  name: string,
  object: THREE.Group,
  kit: Kit,
  pickIds: string[],
  motion: Omit<TicketPiece, 'object' | 'materials' | 'pickIds' | 'dispose'>,
): TicketPiece {
  object.name = name;
  trackObject(object, kit);
  return {
    object,
    materials: kit.materials,
    pickIds,
    dispose: () => {
      object.removeFromParent();
      disposeKit(kit);
    },
    ...motion,
  };
}

function idleMotion(): Omit<TicketPiece, 'object' | 'materials' | 'pickIds' | 'dispose'> {
  return {
    arm() {},
    tick() {
      return false;
    },
    isBusy: () => false,
  };
}

function emptyPlinth(quality: SceneQuality): TicketPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  stage(object, quality, 1.05);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.012, 8, quality === 'mobile' ? 20 : 32),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.mute), roughness: 0.45, metalness: 0.12 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.1;
  ring.name = 'mark';
  object.add(ring);
  return wrap('empty', object, kit, [], idleMotion());
}

function legacyTicket(quality: SceneQuality): TicketPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  stage(object, quality, 1.15);
  const card = new THREE.Group();
  card.position.y = 0.24;
  card.rotation.x = 0.42;
  const slab = new THREE.Mesh(ticketSlab(1.16, 0.74, 0.14, 0.05), lit(INK.raised, 0.5, 0.06));
  slab.name = 'sculpture';
  const mark = new THREE.Mesh(
    new THREE.TorusGeometry(0.16, 0.014, 8, 28),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.mint), roughness: 0.4, metalness: 0.12 }),
  );
  mark.rotation.x = Math.PI / 2;
  mark.position.y = 0.045;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.012, 0.03),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.mute), roughness: 0.5 }),
  );
  stripe.position.set(0, 0.046, 0.22);
  card.add(slab, mark, stripe);
  object.add(card);
  return wrap('ticket-legacy', object, kit, [], idleMotion());
}

type NodeState = {
  id: string;
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  restX: number;
  restZ: number;
  accent: number;
  accentFrom: number;
  accentTo: number;
};

function legTicket(ticket: TicketSceneData, quality: SceneQuality): TicketPiece {
  const object = new THREE.Group();
  const kit = emptyKit();
  stage(object, quality, 1.3);

  const legs = ticket.legs;
  const count = legs.length;
  const span = count <= 1 ? 0 : count === 2 ? 0.72 : Math.min(0.92, 0.4 * (count - 1));
  const track = new THREE.Group();
  track.name = 'track';
  track.position.y = 0.14;
  // Positive X rotation tips the track normal toward the +z camera.
  track.rotation.x = 0.4;

  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(Math.max(1.15, span * 2 + 0.55), 0.028, 0.2),
    new THREE.MeshStandardMaterial({ color: hexColor('#243140'), roughness: 0.72 }),
  );
  bar.position.y = 0.02;
  bar.name = 'rail';
  track.add(bar);

  const center = new THREE.Mesh(
    new THREE.TorusGeometry(0.1, 0.012, 8, 24),
    new THREE.MeshStandardMaterial({ color: hexColor(INK.mute), roughness: 0.4, metalness: 0.2 }),
  );
  center.rotation.x = Math.PI / 2;
  center.position.y = 0.05;
  center.name = 'center';
  track.add(center);

  const radial = quality === 'mobile' ? 18 : 28;
  const nodes: NodeState[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const direction = new THREE.Vector3();
  const links: THREE.Mesh[] = [];

  legs.forEach((leg, index) => {
    const restX = count <= 1 ? 0 : -span + (2 * span * index) / (count - 1);
    const restZ = count === 2 ? 0.05 : index === Math.floor((count - 1) / 2) && count > 2 ? -0.08 : 0.1;
    const material = lit('#d7e4f0', 0.42, 0.04);
    const group = new THREE.Group();
    group.name = 'leg-node';
    group.userData.legId = leg.id;
    const medallion = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, radial), material);
    medallion.position.y = 0.08;
    medallion.userData.legId = leg.id;
    const digit = new THREE.Mesh(digitGeometry(leg.number), new THREE.MeshStandardMaterial({
      color: hexColor(INK.text),
      roughness: 0.4,
    }));
    digit.position.y = 0.125;
    digit.scale.setScalar(2);
    group.add(medallion, digit);
    track.add(group);
    nodes.push({
      id: leg.id,
      group,
      material,
      restX,
      restZ,
      accent: 0,
      accentFrom: 0,
      accentTo: 0,
    });

    if (index > 0) {
      const previous = nodes[index - 1];
      if (!previous) return;
      direction.set(restX - previous.restX, 0, restZ - previous.restZ);
      const length = direction.length();
      if (length < 1e-4) return;
      direction.multiplyScalar(1 / length);
      const link = new THREE.Mesh(
        new THREE.CylinderGeometry(0.01, 0.01, 1, 6),
        new THREE.MeshStandardMaterial({ color: hexColor(INK.mint), roughness: 0.42 }),
      );
      link.position.set((previous.restX + restX) / 2, 0.08, (previous.restZ + restZ) / 2);
      link.quaternion.setFromUnitVectors(up, direction);
      link.userData.span = length;
      link.name = 'link';
      track.add(link);
      links.push(link);
    }
  });

  object.add(track);

  let selectedId: string | null = null;
  let buildT = 1;
  let accentT = 1;
  let busy = false;

  const present = () => {
    const shown = easeOutCubic(buildT);
    for (const node of nodes) {
      node.group.position.set(node.restX * shown, 0, node.restZ * shown);
      const scale = (0.86 + 0.14 * shown) * (1 + 0.055 * node.accent);
      node.group.scale.setScalar(scale);
      node.material.emissiveIntensity = node.accent * 0.8;
    }
    for (const link of links) {
      const span = typeof link.userData.span === 'number' ? link.userData.span : 1;
      link.scale.y = span * shown;
      link.visible = shown > 0.05;
    }
  };

  const arm = (selected: string | null, snap: boolean) => {
    selectedId = selected;
    buildT = snap ? 1 : 0;
    accentT = 1;
    for (const node of nodes) {
      node.accent = node.id === selected ? 1 : 0;
      node.accentFrom = node.accent;
      node.accentTo = node.accent;
    }
    busy = !snap;
    present();
  };

  const tick = (dt: number, selected: string | null, snap: boolean) => {
    if (snap) {
      buildT = 1;
      accentT = 1;
      selectedId = selected;
      for (const node of nodes) node.accent = node.id === selected ? 1 : 0;
      busy = false;
      present();
      return false;
    }
    let moving = false;
    if (buildT < 1) {
      buildT = Math.min(1, buildT + dt / BUILD_SECONDS);
      moving = buildT < 1;
    }
    if (selected !== selectedId) {
      selectedId = selected;
      accentT = 0;
      for (const node of nodes) {
        node.accentFrom = node.accent;
        node.accentTo = node.id === selected ? 1 : 0;
      }
    }
    if (accentT < 1) {
      accentT = Math.min(1, accentT + dt / ACCENT_SECONDS);
      const blend = easeOutCubic(accentT);
      for (const node of nodes) node.accent = node.accentFrom + (node.accentTo - node.accentFrom) * blend;
      if (accentT < 1) moving = true;
    }
    busy = moving;
    present();
    return moving;
  };

  present();
  return wrap('ticket', object, kit, nodes.map((node) => node.id), {
    arm,
    tick,
    isBusy: () => busy,
  });
}

function digitGeometry(number: number) {
  const index = Math.abs(Math.floor(number)) % 10;
  const on = DIGITS[index] ?? DIGITS[0];
  const parts: THREE.BufferGeometry[] = [];
  for (const segment of on) {
    const spec = SEGMENTS[segment];
    if (!spec) continue;
    const box = new THREE.BoxGeometry(spec[2], 0.012, spec[3]);
    box.translate(spec[0], 0, spec[1]);
    parts.push(box);
  }
  return mergeGeometries(parts);
}

function ticketSlab(width: number, height: number, radius: number, depth: number) {
  const shape = new THREE.Shape();
  const halfW = width / 2;
  const halfH = height / 2;
  const curve = Math.min(radius, halfW, halfH);
  shape.moveTo(-halfW + curve, -halfH);
  shape.lineTo(halfW - curve, -halfH);
  shape.absarc(halfW - curve, -halfH + curve, curve, -Math.PI / 2, 0, false);
  shape.lineTo(halfW, halfH - curve);
  shape.absarc(halfW - curve, halfH - curve, curve, 0, Math.PI / 2, false);
  shape.lineTo(-halfW + curve, halfH);
  shape.absarc(-halfW + curve, halfH - curve, curve, Math.PI / 2, Math.PI, false);
  shape.lineTo(-halfW, -halfH + curve);
  shape.absarc(-halfW + curve, -halfH + curve, curve, Math.PI, Math.PI * 1.5, false);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}
