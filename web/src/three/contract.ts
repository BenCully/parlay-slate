/** Shared scene contract. The lead owns this file. Do not change it in parallel. */

export type SportId = 'football' | 'soccer' | 'hockey' | 'basketball' | 'baseball' | 'f1';

export type SceneMode = 'sport' | 'ticket' | 'empty';

export type SceneQuality = 'desktop' | 'mobile';

/** Index is zero-based and stable for a saved ticket. Do not use the team name as the id. */
export function ticketLegId(ticketId: string, index: number) {
  return `${ticketId}:${index}`;
}

export type TicketLegView = {
  id: string;
  label: string;
  /** 1-based number shown in the DOM and matched in the scene. */
  number: number;
};

export type TicketSceneData = {
  id: string;
  legacy: boolean;
  /** Empty for a legacy summary or a ticket with no recorded legs. Do not invent legs. */
  legs: TicketLegView[];
};

export type SceneMotion = {
  /** Reduced forbids spatial and automatic scene motion. Full allows the short intro and interaction. */
  mode: 'full' | 'reduced';
  /** Manual pause, a hidden document, or an offscreen host. */
  paused: boolean;
  /** When false the host does not construct a renderer. */
  enabled: boolean;
};

export type SceneState = {
  mode: SceneMode;
  sport: SportId;
  ticket: TicketSceneData | null;
  selectedLegId: string | null;
  motion: SceneMotion;
  quality: SceneQuality;
  /** Increments to play one intro. Ignore repeats of the same number. */
  introToken: number;
  /** Increments to clear pointer drag and return to the rest pose. */
  resetToken: number;
  /** Keyboard rotate. Each step is a small yaw. Reset view sets this back to 0. */
  yawSteps: number;
  /** Deterministic seed for tests. Production uses 1. */
  seed: number;
};

export type SceneHooks = {
  onFailure: (reason: string) => void;
  onSelectLeg: (legId: string) => void;
  onReady: () => void;
};

export type MountScene = (
  canvas: HTMLCanvasElement,
  initial: SceneState,
  hooks: SceneHooks,
) => SceneHandle;

export type SceneHandle = {
  /** Called when the React state changes. Do not rebuild the whole scene unless sport, mode, or ticket id changed. */
  setState: (state: SceneState) => void;
  resize: (width: number, height: number, pixelRatio: number) => void;
  dispose: () => void;
};

export type SceneHostProps = {
  mode: SceneMode;
  sport: SportId;
  ticket: TicketSceneData | null;
  selectedLegId: string | null;
  motion: SceneMotion;
  quality: SceneQuality;
  /** Inline shows the canvas when 3D is on. Collapsed shows the still illustration until the preview is opened. */
  presentation: 'inline' | 'collapsed';
  onReady?: () => void;
  onFailure?: (reason: string) => void;
  onSelectLeg?: (legId: string) => void;
};
