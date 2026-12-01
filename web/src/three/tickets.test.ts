import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { placeShowcaseCamera } from './camera';
import type { TicketSceneData } from './contract';
import { createTicketPiece, legIdOf } from './tickets';

const twoLegs: TicketSceneData = {
  id: 'ticket-2',
  legacy: false,
  legs: [
    { id: 'ticket-2:0', label: 'Home', number: 1 },
    { id: 'ticket-2:1', label: 'Away', number: 2 },
  ],
};

function findLeg(root: THREE.Object3D, id: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((node) => {
    if (node.name === 'leg-node' && node.userData.legId === id) found = node;
  });
  return found;
}

function legIds(root: THREE.Object3D) {
  const ids = new Set<string>();
  root.traverse((node) => {
    if (typeof node.userData.legId === 'string') ids.add(node.userData.legId);
  });
  return [...ids];
}

describe('ticket sculpture', () => {
  it('exposes the saved legs and does not invent any for legacy or empty tickets', () => {
    const piece = createTicketPiece('ticket', twoLegs, 'desktop');
    expect(piece.pickIds).toEqual(['ticket-2:0', 'ticket-2:1']);
    expect(legIds(piece.object)).toEqual(['ticket-2:0', 'ticket-2:1']);
    piece.dispose();

    const three = createTicketPiece('ticket', {
      id: 'ticket-3',
      legacy: false,
      legs: [
        { id: 'a', label: 'One', number: 1 },
        { id: 'b', label: 'Two', number: 2 },
        { id: 'c', label: 'Three', number: 3 },
      ],
    }, 'desktop');
    expect(three.pickIds).toEqual(['a', 'b', 'c']);
    three.dispose();

    const legacy = createTicketPiece('ticket', {
      id: 'old',
      legacy: true,
      legs: [{ id: 'made-up', label: 'Nope', number: 1 }],
    }, 'desktop');
    expect(legacy.pickIds).toEqual([]);
    expect(legIds(legacy.object)).toEqual([]);
    expect(legacy.object.getObjectByName('sculpture')).toBeTruthy();
    legacy.dispose();

    const emptyLegs = createTicketPiece('ticket', { id: 'none', legacy: false, legs: [] }, 'desktop');
    expect(emptyLegs.pickIds).toEqual([]);
    expect(legIds(emptyLegs.object)).toEqual([]);
    emptyLegs.dispose();

    const empty = createTicketPiece('empty', null, 'desktop');
    expect(empty.pickIds).toEqual([]);
    expect(empty.object.name).toBe('empty');
    empty.dispose();
  });

  it('moves nodes into place once and accents a leg without rebuilding them', () => {
    const piece = createTicketPiece('ticket', twoLegs, 'desktop');
    piece.arm(null, false);
    const node = findLeg(piece.object, 'ticket-2:0');
    expect(node).toBeTruthy();
    piece.tick(0.36, null, false);
    const placed = node!.position.x;
    expect(Math.abs(placed)).toBeGreaterThan(0.2);
    piece.tick(0.14, 'ticket-2:0', false);
    expect(node!.position.x).toBeCloseTo(placed);
    const medallion = node!.children.find((child) => child.userData.legId === 'ticket-2:0') as THREE.Mesh;
    const material = medallion.material as THREE.MeshStandardMaterial;
    expect(material.emissiveIntensity).toBeGreaterThan(0.5);
    piece.tick(0.14, 'ticket-2:1', false);
    expect(node!.position.x).toBeCloseTo(placed);
    expect(material.emissiveIntensity).toBeLessThan(0.05);
    expect(piece.pickIds).toEqual(['ticket-2:0', 'ticket-2:1']);
    piece.dispose();
  });

  it('snaps the build in reduced mode', () => {
    const piece = createTicketPiece('ticket', twoLegs, 'mobile');
    piece.arm('ticket-2:1', true);
    expect(piece.tick(0, 'ticket-2:1', true)).toBe(false);
    expect(piece.isBusy()).toBe(false);
    const node = findLeg(piece.object, 'ticket-2:1');
    expect(Math.abs(node?.position.x ?? 0)).toBeGreaterThan(0.2);
    piece.dispose();
  });

  it('raycasts a resting node to its saved leg id', () => {
    const piece = createTicketPiece('ticket', twoLegs, 'desktop');
    piece.arm('ticket-2:0', true);
    piece.object.updateMatrixWorld(true);
    const node = findLeg(piece.object, 'ticket-2:0');
    expect(node).toBeTruthy();
    const camera = new THREE.PerspectiveCamera(28, 1.6, 0.08, 30);
    placeShowcaseCamera(camera);
    camera.aspect = 1.6;
    camera.updateProjectionMatrix();
    const center = new THREE.Box3().setFromObject(node!).getCenter(new THREE.Vector3());
    const projected = center.clone().project(camera);
    expect(projected.z).toBeLessThan(1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(projected.x, projected.y), camera);
    const hits = raycaster.intersectObject(piece.object, true);
    expect(legIdOf(hits[0]?.object ?? null) === 'ticket-2:0' || hits.some((hit) => legIdOf(hit.object) === 'ticket-2:0')).toBe(true);

    const legacy = createTicketPiece('ticket', { id: 'old', legacy: true, legs: [] }, 'desktop');
    legacy.object.updateMatrixWorld(true);
    const legacyHits = raycaster.intersectObject(legacy.object, true);
    expect(legacyHits.some((hit) => legIdOf(hit.object))).toBe(false);
    piece.dispose();
    legacy.dispose();
  });
});
