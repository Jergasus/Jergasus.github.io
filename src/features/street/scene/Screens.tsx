'use client';

import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  VideoTexture,
} from 'three';
import { STOP_ORDER, stalls, type Stall, type StallId } from '@/content/stalls';
import { streetState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import type { Kit } from './kit';
import { at } from './StallKit';

/** A stall's clip gets its `src` and plays only while the rail is this close to its stop (index space). */
export const SCREEN_RANGE = 0.75;

/** The clips are recorded at 390x844 (scripts/record-screens.ts); the still is a 1440x900 desktop shot. */
const ASPECT = { video: 390 / 844, still: 1440 / 900 } as const;
/** screen_slot is 1.0 x 0.6 m, wider along kit z: the media sits inside it at its own aspect, never stretched. */
const SLOT = { width: 1.0, height: 0.6 };

interface Screen {
  stall: Stall;
  index: number;
  material: MeshBasicMaterial;
  poster: Texture;
  /** Full tier and a clip stall only. */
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

const src = (id: StallId, ext: 'mp4' | 'webp') => `/street/screens/${id}.${ext}`;

function createVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('muted', '');
  video.playsInline = true;
  video.loop = true;
  video.preload = 'none';
  return video;
}

function createScreens(kit: Kit, tier: LiveTier): ScreenSet {
  const group = new Group();
  group.name = 'screens';
  const loader = new TextureLoader();
  const clips = TIER_SETTINGS[tier].screens === 'video';
  const screens: Screen[] = [];

  for (const stall of stalls) {
    if (stall.screen === 'none') continue;
    const poster = loader.load(src(stall.id, 'webp'));
    poster.colorSpace = SRGBColorSpace;
    // No toon, no outline, no tone mapping: the site has to read clearly at night.
    const material = new MeshBasicMaterial({ map: poster, toneMapped: false, fog: true });
    const mesh = new Mesh(kit.geometry.screen_slot, material);
    mesh.name = `screen-${stall.id}`;
    mesh.matrixAutoUpdate = false;
    const width = Math.min(SLOT.width, SLOT.height * ASPECT[stall.screen]);
    mesh.matrix.copy(at(stall, kit.anchors.anchor_screen)).multiply(new Matrix4().makeScale(1, 1, width / SLOT.width));
    group.add(mesh);

    let video: HTMLVideoElement | null = null;
    let videoTexture: VideoTexture | null = null;
    if (clips && stall.screen === 'video') {
      video = createVideo();
      videoTexture = new VideoTexture(video);
      videoTexture.colorSpace = SRGBColorSpace;
    }
    screens.push({ stall, index: STOP_ORDER.indexOf(stall.id), material, poster, video, videoTexture, failed: false });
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
      // kit.geometry.screen_slot is the kit's, shared: never disposed here.
    },
  };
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
    video.src = src(screen.stall.id, 'mp4');
    video.addEventListener('error', () => (screen.failed = true), { once: true });
    if (!streetState.screensLoaded.includes(screen.stall.id)) streetState.screensLoaded.push(screen.stall.id);
  }
  if (video.paused && !screen.failed && !document.hidden) {
    // Autoplay can still be refused: the poster stays and nothing is thrown.
    video.play().catch(() => (screen.failed = true));
  }
  // The poster until the first frame has decoded, then the live site.
  const live = !screen.failed && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  const map = live ? videoTexture : screen.poster;
  if (material.map !== map) {
    material.map = map;
    material.needsUpdate = true;
  }
}

/**
 * The real sites on the stall counters (spec §8.4): a clip on the full tier,
 * the poster on lite, the still of Rally Voley on both. A clip is requested
 * and plays only while the camera is within SCREEN_RANGE of its stall.
 */
export function Screens({ kit, tier }: { kit: Kit; tier: LiveTier }) {
  const host = useRef<Group>(null);
  const live = useRef<ScreenSet | null>(null);

  useEffect(() => {
    const created = createScreens(kit, tier);
    live.current = created;
    const parent = host.current;
    parent?.add(created.group);
    return () => {
      live.current = null;
      parent?.remove(created.group);
      created.dispose();
    };
  }, [kit, tier]);

  useFrame(() => {
    const current = live.current;
    if (!current) return;
    for (const screen of current.screens) update(screen, streetState.t);
  });

  return <group ref={host} />;
}
