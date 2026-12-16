import { vi } from 'vitest';
import type { Hero, Point } from '../../types/atlas.js';

export { connectUrl, endSession, mapRoot, readLive } from '#atlas/bridge';
export let webLive = false;
export let hosted = false;
export let ended = false;
export function hostedTab(active: boolean, done = false) {
  hosted = webLive = active;
  ended = done;
}

export const backup = vi.fn(() => ({ entries: [] as unknown[] }));
export const downloadBackup = vi.fn();
export const hint = { textContent: '' };
export const standalone = false;
export const enabled = new Set<number>();
export const origins = [
  [10, 20],
  [30, 40],
];
export const localizeProgress = <T>(value: T) => value;
export const replaceLoot = vi.fn();
export const routeUI = vi.fn();
export const save = vi.fn();
export const startPlanner = vi.fn();
export const build = vi.fn();
export const fit = vi.fn();
export const focus = vi.fn();
export const draw = vi.fn();
export const resize = vi.fn();
export const project = (x: number, y: number) => [x, y];
export const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const g = {
  globalAlpha: 1,
  save: vi.fn(),
  restore: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fill: vi.fn(),
  translate: vi.fn(),
  beginPath: vi.fn(),
  closePath: vi.fn(),
  setLineDash: vi.fn(),
  arc: vi.fn(),
  rotate: vi.fn(),
};
export const c = { clientWidth: 320, clientHeight: 600 };
export const atlasState = {
  live: null as Hero | null,
  profile: 'offline',
  tier: 0,
  lastAdvance: 0,
  lastFrame: -1,
  zoom: 1,
  angle: 0,
  track: [] as [number, number, number][],
  veil: false,
  lastSave: 0,
  lastEvent: '',
  automatic: {},
  renderProgress: vi.fn(),
};

export const pendingTrails = new Map<string, (typeof atlasState)['track']>();

export function switchHero(profile: string) {
  atlasState.profile = profile;
  atlasState.track = pendingTrails.get(profile) ?? [];
}

function element() {
  return Object.assign(new EventTarget(), {
    setAttribute: vi.fn(),
    parentElement: undefined as object | undefined,
    lastElementChild: null,
    children: [],
    tabIndex: -1,
    append(child: { parentElement?: object }) {
      child.parentElement = this;
    },
    prepend(...children: { parentElement?: object }[]) {
      for (const child of children) child.parentElement = this;
    },
    querySelector: (selector: string) => (selector === 'span' ? hint : null),
    textContent: '',
    title: '',
    value: '',
    hidden: true,
    disabled: false,
    checked: false,
    selectedIndex: 0,
    open: false,
    onclick: undefined as (() => void) | undefined,
    onchange: undefined as (() => void) | undefined,
    close: vi.fn(),
  });
}
const controls: Record<string, ReturnType<typeof element>> = {};
export function resetLiveDialogs() {
  delete controls.relief;
  delete controls.explorer;
}

export function $(id: string) {
  return (controls[id] ??= element());
}
