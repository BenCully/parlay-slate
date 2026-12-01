import * as THREE from 'three';
import { placeShowcaseCamera } from './camera';
import type { SceneHandle, SceneHooks, SceneState } from './contract';
import { approach } from './ease';
import { applyOpacity, type TrackedMaterial } from './kit';
import { INK, hexColor } from './palette';
import { createSport, type SportPiece } from './sports';
import { createTicketPiece, legIdOf, type TicketPiece } from './tickets';

const YAW_STEP = Math.PI / 12;
const YAW_RATE = YAW_STEP / 0.16;
const HOVER_LIMIT = 0.09;
const DRAG_TILT_LIMIT = 0.65;
const DT_CAP = 0.05;
const FADE_SECONDS = 0.4;

type Slot = {
  object: THREE.Group;
  materials: TrackedMaterial[];
  dispose: () => void;
  sport: SportPiece | null;
  ticket: TicketPiece | null;
};

/**
 * Lazy scene runtime. SceneHost imports this module only when 3D is on.
 * This file and the modules it imports are the Three.js chunk.
 */
export function mountScene(
  canvas: HTMLCanvasElement,
  initial: SceneState,
  hooks: SceneHooks,
): SceneHandle {
  let disposed = false;
  let failSent = false;
  let renderer: THREE.WebGLRenderer | null = null;
  let current: Slot | null = null;
  let outgoing: Slot | null = null;
  let rafId = 0;
  let loopOn = false;
  const cleanups: Array<() => void> = [];

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    stopLoop();
    for (const cleanup of cleanups) {
      try {
        cleanup();
      } catch {
        // Listener or capture already released.
      }
    }
    cleanups.length = 0;
    current?.dispose();
    outgoing?.dispose();
    current = null;
    outgoing = null;
    renderer?.dispose();
    renderer = null;
  };

  const fail = (reason: string) => {
    if (failSent || disposed) return;
    failSent = true;
    try {
      hooks.onFailure(reason);
    } catch {
      // The host records the failure and unmounts.
    }
    dispose();
  };

  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: initial.quality !== 'mobile',
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!renderer.getContext()) throw new Error('WebGL context missing');
    renderer.setClearColor(hexColor(INK.night), 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
  } catch (error) {
    fail(error instanceof Error && error.message ? error.message : 'WebGL unavailable');
    return { setState() {}, resize() {}, dispose };
  }
  if (!renderer) {
    fail('WebGL unavailable');
    return { setState() {}, resize() {}, dispose };
  }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.08, 30);
  placeShowcaseCamera(camera);

  const hemisphere = new THREE.HemisphereLight(0xe7eef6, 0x2a211c, 0.72);
  const key = new THREE.DirectionalLight(0xfff0e2, 2.6);
  key.position.set(3.4, 5.4, 2.5);
  const fill = new THREE.DirectionalLight(0xc9d7ea, 0.7);
  fill.position.set(-2.4, 1.5, 3.1);
  const rim = new THREE.DirectionalLight(0x8ef0d0, 1.45);
  rim.position.set(-3.1, 2.6, -2.8);
  scene.add(hemisphere, key, fill, rim);

  const subjectRoot = new THREE.Group();
  subjectRoot.rotation.order = 'YXZ';
  scene.add(subjectRoot);

  let state = initial;
  let fade = 1;
  let fading = false;
  let introPlaying = false;
  let introQueued = false;
  let introElapsed = 0;
  let introSerial = initial.introToken;
  let resetSerial = initial.resetToken;
  let yawTarget = initial.yawSteps * YAW_STEP;
  let yaw = yawTarget;
  let dragYaw = 0;
  let dragYawTarget = 0;
  let dragTilt = 0;
  let dragTiltTarget = 0;
  let hoverYaw = 0;
  let hoverYawTarget = 0;
  let hoverTilt = 0;
  let hoverTiltTarget = 0;
  let ready = false;
  let lastNow = 0;
  let sinceDraw = 0;
  let hot = false;
  let dragging = false;
  let pointerId = -1;
  let moved = 0;
  let lastX = 0;
  let lastY = 0;

  const ndc = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();

  const liveRenderer = renderer;

  function stopLoop() {
    loopOn = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function draw() {
    if (disposed) return;
    try {
      const gl = liveRenderer.getContext() as { isContextLost?: () => boolean } | null;
      if (!gl || gl.isContextLost?.()) {
        fail('WebGL context lost');
        return;
      }
      liveRenderer.render(scene, camera);
    } catch (error) {
      fail(error instanceof Error && error.message ? error.message : 'WebGL failed');
      return;
    }
    if (!ready && !disposed) {
      ready = true;
      try {
        hooks.onReady();
      } catch {
        // The host records readiness.
      }
    }
  }

  function applyPose() {
    subjectRoot.rotation.y = yaw + dragYaw + hoverYaw;
    subjectRoot.rotation.x = dragTilt + hoverTilt;
    subjectRoot.rotation.z = 0;
  }

  function moving() {
    if (disposed || state.motion.paused || state.motion.mode === 'reduced') return false;
    if (introPlaying || fading) return true;
    if (Math.abs(yaw - yawTarget) > 0.0008) return true;
    if (Math.abs(dragYaw - dragYawTarget) > 0.0008) return true;
    if (Math.abs(dragTilt - dragTiltTarget) > 0.0008) return true;
    if (Math.abs(hoverYaw - hoverYawTarget) > 0.0008) return true;
    if (Math.abs(hoverTilt - hoverTiltTarget) > 0.0008) return true;
    if (current?.ticket?.isBusy()) return true;
    return false;
  }

  function chase(currentValue: number, target: number, dt: number, minimumRate: number) {
    const rate = Math.max(minimumRate, Math.abs(target - currentValue) / 0.22);
    return approach(currentValue, target, dt, rate);
  }

  function update(dt: number) {
    if (introPlaying && current?.sport) {
      introElapsed += dt;
      introPlaying = current.sport.tickIntro(introElapsed);
    }
    if (fading && current) {
      fade = Math.min(1, fade + dt / FADE_SECONDS);
      const blend = fade * fade * (3 - 2 * fade);
      applyOpacity(current.materials, blend);
      if (outgoing) applyOpacity(outgoing.materials, 1 - blend);
      if (fade >= 1) {
        outgoing?.dispose();
        outgoing = null;
        fading = false;
        applyOpacity(current.materials, 1);
      }
    }
    yaw = chase(yaw, yawTarget, dt, YAW_RATE);
    dragYaw = chase(dragYaw, dragYawTarget, dt, YAW_RATE);
    dragTilt = chase(dragTilt, dragTiltTarget, dt, 1.4);
    hoverYaw = chase(hoverYaw, hoverYawTarget, dt, HOVER_LIMIT / 0.12);
    hoverTilt = chase(hoverTilt, hoverTiltTarget, dt, HOVER_LIMIT / 0.12);
    applyPose();
    current?.ticket?.tick(dt, state.selectedLegId, false);
  }

  function frame(now: number) {
    rafId = 0;
    if (!loopOn || disposed || state.motion.paused || state.motion.mode === 'reduced') {
      loopOn = false;
      return;
    }
    let dt = (now - lastNow) / 1000;
    lastNow = now;
    if (!(dt >= 0)) dt = 0;
    if (dt > DT_CAP) dt = DT_CAP;
    const fast = hot || dragging;
    hot = false;
    update(dt);
    sinceDraw += dt;
    const budget = fast ? 1 / 60 : 1 / 30;
    if (sinceDraw >= budget * 0.85 || !moving()) {
      sinceDraw = 0;
      draw();
    }
    if (!disposed && loopOn && moving()) {
      rafId = requestAnimationFrame(frame);
    } else {
      loopOn = false;
    }
  }

  function kick() {
    if (disposed || state.motion.paused || state.motion.mode === 'reduced') return;
    if (loopOn) return;
    if (!moving() && !hot && !dragging) return;
    loopOn = true;
    lastNow = performance.now();
    rafId = requestAnimationFrame(frame);
  }

  function readNdc(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || canvas.clientWidth || 1;
    const height = rect.height || canvas.clientHeight || 1;
    ndc.x = ((event.clientX - rect.left) / width) * 2 - 1;
    ndc.y = -((event.clientY - rect.top) / height) * 2 + 1;
  }

  function pick(event: PointerEvent) {
    if (state.mode !== 'ticket' || !current?.ticket || current.ticket.pickIds.length === 0) return;
    readNdc(event);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(current.ticket.object, true);
    for (const hit of hits) {
      const id = legIdOf(hit.object);
      if (!id) continue;
      hooks.onSelectLeg(id);
      return;
    }
  }

  function onPointerDown(event: PointerEvent) {
    if (disposed || event.button !== 0) return;
    dragging = true;
    moved = 0;
    pointerId = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    if (typeof canvas.setPointerCapture === 'function') {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        // The pointer can already be inactive.
      }
    }
    hot = true;
    kick();
  }

  function onPointerMove(event: PointerEvent) {
    if (disposed) return;
    if (dragging) {
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      lastX = event.clientX;
      lastY = event.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      dragYaw += dx * 0.008;
      dragYawTarget = dragYaw;
      dragTilt = Math.min(DRAG_TILT_LIMIT, Math.max(-DRAG_TILT_LIMIT, dragTilt + dy * 0.005));
      dragTiltTarget = dragTilt;
      hoverYawTarget = 0;
      hoverTiltTarget = 0;
      applyPose();
      if (state.motion.paused || state.motion.mode === 'reduced') {
        draw();
        return;
      }
      hot = true;
      kick();
      return;
    }
    if (state.motion.paused || state.motion.mode === 'reduced') return;
    readNdc(event);
    hoverYawTarget = Math.min(HOVER_LIMIT, Math.max(-HOVER_LIMIT, ndc.x * HOVER_LIMIT));
    hoverTiltTarget = Math.min(HOVER_LIMIT, Math.max(-HOVER_LIMIT, -ndc.y * HOVER_LIMIT));
    hot = true;
    kick();
  }

  function endDrag(event: PointerEvent, pickClick: boolean) {
    if (disposed) return;
    const wasDrag = moved > 6;
    dragging = false;
    if (typeof canvas.releasePointerCapture === 'function' && canvas.hasPointerCapture?.(event.pointerId)) {
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch {
        // Capture was already released.
      }
    }
    if (pickClick && !wasDrag) pick(event);
    if (!state.motion.paused && state.motion.mode !== 'reduced') kick();
  }

  function onPointerUp(event: PointerEvent) {
    endDrag(event, true);
  }

  function onPointerCancel(event: PointerEvent) {
    endDrag(event, false);
  }

  function onPointerLeave() {
    if (disposed || dragging) return;
    hoverYawTarget = 0;
    hoverTiltTarget = 0;
    if (state.motion.paused || state.motion.mode === 'reduced') {
      hoverYaw = 0;
      hoverTilt = 0;
      applyPose();
      draw();
      return;
    }
    kick();
  }

  function onContextLost(event: Event) {
    event.preventDefault();
    fail('WebGL context lost');
  }

  function makeSlot(next: SceneState): Slot {
    const snap = next.motion.mode === 'reduced' || next.motion.paused;
    if (next.mode === 'sport') {
      const sport = createSport(next.sport, next.quality, next.seed);
      return {
        object: sport.object,
        materials: sport.materials,
        dispose: () => sport.dispose(),
        sport,
        ticket: null,
      };
    }
    const ticket = createTicketPiece(next.mode === 'empty' ? 'empty' : 'ticket', next.ticket, next.quality);
    ticket.arm(next.selectedLegId, snap);
    return {
      object: ticket.object,
      materials: ticket.materials,
      dispose: () => ticket.dispose(),
      sport: null,
      ticket,
    };
  }

  function swap(next: Slot, animate: boolean) {
    if (!animate || !current) {
      outgoing?.dispose();
      outgoing = null;
      current?.dispose();
      current = next;
      subjectRoot.add(next.object);
      applyOpacity(next.materials, 1);
      fading = false;
      fade = 1;
      return;
    }
    outgoing?.dispose();
    outgoing = current;
    current = next;
    subjectRoot.add(next.object);
    fade = 0;
    fading = true;
    applyOpacity(next.materials, 0);
    if (outgoing) applyOpacity(outgoing.materials, 1);
  }

  function settlePose(snap: boolean) {
    if (!snap) return;
    yaw = yawTarget;
    dragYaw = dragYawTarget;
    dragTilt = dragTiltTarget;
    hoverYaw = 0;
    hoverTilt = 0;
    hoverYawTarget = 0;
    hoverTiltTarget = 0;
  }

  function setState(next: SceneState) {
    if (disposed) return;
    const previous = state;
    state = next;
    const snap = next.motion.mode === 'reduced' || next.motion.paused;
    if (viewKey(previous) !== viewKey(next)) {
      introPlaying = false;
      swap(makeSlot(next), !snap);
    }
    if (next.introToken !== introSerial) {
      introSerial = next.introToken;
      introQueued = next.mode === 'sport' && next.motion.mode !== 'reduced';
    }
    if (next.mode !== 'sport' || next.motion.mode === 'reduced') introQueued = false;
    if (next.resetToken !== resetSerial) {
      resetSerial = next.resetToken;
      introPlaying = false;
      introQueued = false;
      current?.sport?.settle();
      dragYawTarget = 0;
      dragTiltTarget = 0;
      hoverYawTarget = 0;
      hoverTiltTarget = 0;
    }
    yawTarget = next.yawSteps * YAW_STEP;
    if (introQueued && !snap && next.mode === 'sport' && current?.sport) {
      introQueued = false;
      introPlaying = true;
      introElapsed = 0;
      current.sport.tickIntro(0);
    }
    if (snap) {
      if (next.motion.mode === 'reduced') {
        introPlaying = false;
        current?.sport?.settle();
        if (fading && current) {
          applyOpacity(current.materials, 1);
          outgoing?.dispose();
          outgoing = null;
          fading = false;
          fade = 1;
        }
      }
      current?.ticket?.tick(0, next.selectedLegId, true);
      settlePose(true);
      applyPose();
      stopLoop();
      draw();
      return;
    }
    current?.ticket?.tick(0, next.selectedLegId, false);
    applyPose();
    if (moving()) {
      draw();
      kick();
    } else {
      stopLoop();
      draw();
    }
  }

  function resize(width: number, height: number, pixelRatio: number) {
    if (disposed) return;
    const nextWidth = Math.max(1, Math.floor(width));
    const nextHeight = Math.max(1, Math.floor(height));
    const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
    liveRenderer.setPixelRatio(ratio);
    liveRenderer.setSize(nextWidth, nextHeight, false);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
    draw();
  }

  try {
  mountContent();
  } catch (error) {
    fail(error instanceof Error && error.message ? error.message : 'Scene failed');
    return { setState() {}, resize() {}, dispose };
  }

  return { setState, resize, dispose };

  function mountContent() {
  canvas.addEventListener('webglcontextlost', onContextLost);
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerCancel);
  canvas.addEventListener('pointerleave', onPointerLeave);
  cleanups.push(() => {
    canvas.removeEventListener('webglcontextlost', onContextLost);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerCancel);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    if (pointerId >= 0 && typeof canvas.releasePointerCapture === 'function' && canvas.hasPointerCapture?.(pointerId)) {
      canvas.releasePointerCapture(pointerId);
    }
  });

  const width = Math.max(1, Math.floor(canvas.clientWidth || 1));
  const height = Math.max(1, Math.floor(canvas.clientHeight || 1));
  liveRenderer.setPixelRatio(1);
  liveRenderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();

  current = makeSlot(initial);
  subjectRoot.add(current.object);
  applyOpacity(current.materials, 1);
  applyPose();
  draw();
  kick();
  }
}

function viewKey(state: SceneState) {
  const quality = state.quality;
  if (state.mode === 'empty') return `empty:${quality}`;
  if (state.mode === 'sport') return `sport:${state.sport}:${quality}:${state.seed}`;
  const ticket = state.ticket;
  if (!ticket || ticket.legacy || ticket.legs.length === 0) return `legacy:${ticket?.id ?? 'none'}:${quality}`;
  const legs = ticket.legs.map((leg) => `${leg.id}:${leg.number}`).join(',');
  return `ticket:${ticket.id}:${legs}:${quality}`;
}
