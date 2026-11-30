'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  Group,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  VideoTexture,
  type BufferGeometry,
} from 'three';
import type { ProjectSlug } from '@/content/projects';
import { subscribeInspect, inspectSnapshot } from '../inspectStore';
import { stageState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { classifyPlayError, CLIP_TYPE } from './screenPlayback';

/** A screen's clip gets its `src` and plays only while the rail is this close to its section (index space). */
export const SCREEN_RANGE = 0.75;

/** The clips are recorded at 1280x768 (scripts/record-screens.ts); the still is a 1440x900 desktop shot. */
/** Media aspect per kind: the scene scales each slot's matrix to this so the media is never stretched. */
export const SCREEN_ASPECT = { video: 1280 / 768, still: 1440 / 900 } as const;

/** Where one site plays: a screen mesh of the model (its geometry and world matrix) and the rail index it is shown at. */
export interface ScreenSlot {
  id: ProjectSlug;
  kind: 'video' | 'still';
  /** The model's screen geometry; shared, never disposed here. */
  geometry: BufferGeometry;
  /** Screen-local to world, scaled so the media sits in its slot at its own aspect (ASPECT), never stretched. */
  matrix: Matrix4;
  /** Rail index (SECTION_ORDER) of the section this screen belongs to. */
  index: number;
}

interface Screen {
  slot: ScreenSlot;
  index: number;
  material: MeshBasicMaterial;
  poster: Texture;
  /** Full tier and a clip screen only. */
  video: HTMLVideoElement | null;
  videoTexture: VideoTexture | null;
  /** play() was refused (autoplay policy) or the clip errored: the poster stays. */
  failed: boolean;
}

interface ScreenSet {
  group: Group;
  screens: Screen[];
  dispose: () => void;
}

const src = (id: ProjectSlug, ext: 'mp4' | 'webp') => `/stage/screens/${id}.${ext}`;

function createVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('muted', '');
  video.playsInline = true;
  video.loop = true;
  video.preload = 'none';
  return video;
}

function createScreens(slots: readonly ScreenSlot[], tier: LiveTier): ScreenSet {
  const group = new Group();
  group.name = 'screens';
  const loader = new TextureLoader();
  // Lite shows posters; so does a browser that cannot play the H.264 clips.
  const clips = TIER_SETTINGS[tier].screens === 'video' && document.createElement('video').canPlayType(CLIP_TYPE) !== '';
  const screens: Screen[] = [];

  for (const slot of slots) {
    const poster = loader.load(src(slot.id, 'webp'));
    poster.colorSpace = SRGBColorSpace;
    // The model has glTF UVs (v runs down the image): an image texture must not be flipped again.
    poster.flipY = false;
    // No tone mapping: the site has to read clearly.
    const material = new MeshBasicMaterial({ map: poster, toneMapped: false, fog: true });
    const mesh = new Mesh(slot.geometry, material);
    mesh.name = `screen-${slot.id}`;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(slot.matrix);
    group.add(mesh);

    let video: HTMLVideoElement | null = null;
    let videoTexture: VideoTexture | null = null;
    if (clips && slot.kind === 'video') {
      video = createVideo();
      videoTexture = new VideoTexture(video);
      videoTexture.colorSpace = SRGBColorSpace;
      videoTexture.flipY = false;
    }
    screens.push({ slot, index: slot.index, material, poster, video, videoTexture, failed: false });
  }

  const pauseAll = () => {
    if (document.hidden) for (const s of screens) s.video?.pause();
  };
  document.addEventListener('visibilitychange', pauseAll);

  return {
    group,
    screens,
    dispose: () => {
      document.removeEventListener('visibilitychange', pauseAll);
      for (const s of screens) {
        if (s.video) {
          s.video.pause();
          s.video.removeAttribute('src');
          s.video.load();
        }
        s.videoTexture?.dispose();
        s.poster.dispose();
        s.material.dispose();
      }
      // The slots' geometry is the model's, shared: never disposed here.
    },
  };
}

function fail(screen: Screen): void {
  screen.failed = true;
  if (!stageState.screensFailed.includes(screen.slot.id)) stageState.screensFailed.push(screen.slot.id);
}

/** Moves one screen's clip to where the rail is. Cheap: nothing allocates on the hot path. */
function update(screen: Screen, t: number): void {
  const { video, videoTexture, material } = screen;
  if (!video || !videoTexture) return;
  const near = Math.abs(t - screen.index) <= SCREEN_RANGE;
  if (!near) {
    if (!video.paused) video.pause();
    return;
  }
  if (!video.getAttribute('src') && !screen.failed) {
    video.src = src(screen.slot.id, 'mp4');
    video.addEventListener('error', () => fail(screen), { once: true });
    if (!stageState.screensLoaded.includes(screen.slot.id)) stageState.screensLoaded.push(screen.slot.id);
  }
  if (video.paused && !screen.failed && !document.hidden) {
    // Refused autoplay keeps the poster for good; an AbortError (pause() raced
    // the play) is no failure, the next in-range frame plays again.
    video.play().catch((error: unknown) => {
      if (classifyPlayError(error) === 'poster') fail(screen);
    });
  }
  // The poster until the first frame has decoded, then the live site.
  const live = !screen.failed && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  const map = live ? videoTexture : screen.poster;
  if (material.map !== map) {
    material.map = map;
  }
}

/**
 * The real sites on the shop window (spec §8.1): a clip on the full tier,
 * the poster on lite, a still where there is no clip. A clip is requested
 * and plays only while the rail is within SCREEN_RANGE of its section.
 */
export function Screens({ slots, tier }: { slots: readonly ScreenSlot[]; tier: LiveTier }) {
  const host = useRef<Group>(null);
  const live = useRef<ScreenSet | null>(null);

  useEffect(() => {
    const created = createScreens(slots, tier);
    live.current = created;
    const parent = host.current;
    parent?.add(created.group);
    return () => {
      live.current = null;
      parent?.remove(created.group);
      created.dispose();
    };
  }, [slots, tier]);

  // The inspect dialog plays the same clip in the DOM: pause the 3D copies meanwhile (the frame
  // loop stops too, so nothing would pause them). The rail loop plays them again on close.
  useEffect(
    () =>
      subscribeInspect(() => {
        if (inspectSnapshot().phase !== 'open') return;
        for (const screen of live.current?.screens ?? []) screen.video?.pause();
      }),
    [],
  );

  useFrame(() => {
    const current = live.current;
    if (!current) return;
    for (const screen of current.screens) update(screen, stageState.t);
  });

  return <group ref={host} />;
}
