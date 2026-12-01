'use client';

import { useEffect, useRef, type RefObject } from 'react';
import { invalidate, useFrame } from '@react-three/fiber';
import { Mesh, MeshBasicMaterial, SRGBColorSpace, TextureLoader, VideoTexture, type BufferGeometry, type Texture } from 'three';
import { CASES, SECTION_ORDER, type CaseSlug } from '@/content/showcase';
import { inspectSnapshot, subscribeInspect } from '../inspectStore';
import { stageState } from '../state';
import { TIER_SETTINGS, type LiveTier } from '../tier';
import { keepRendering } from './frames';
import { classifyPlayError, CLIP_TYPE, EXPLODED_POSTER, explodedScreenLevel, screenLevel } from './screenPlayback';
import type { ShopRig } from './shopRig';

/** A case's clip gets its `src` once the rail is this close to its section (index space), so it is ready when shown. */
export const SCREEN_RANGE = 0.75;

/** One case's media: its poster, and on the full tier its clip. */
interface Clip {
  id: CaseSlug;
  /** Rail index (SECTION_ORDER) of the case's section. */
  index: number;
  poster: Texture;
  video: HTMLVideoElement | null;
  videoTexture: VideoTexture | null;
  /** play() was refused (autoplay policy) or the clip errored: the poster stays. */
  failed: boolean;
  /** The pending requestVideoFrameCallback while the clip plays, or 0. */
  frameCallback: number;
}

interface ScreenSet {
  mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  clips: Clip[];
  /** Whether the browser tells us about each new video frame (requestVideoFrameCallback). */
  frameCallbacks: boolean;
  dispose: () => void;
}

const src = (id: CaseSlug, ext: 'mp4' | 'webp') => `/stage/screens/${id}.${ext}`;

function createVideo(): HTMLVideoElement {
  const video = document.createElement('video');
  video.muted = true;
  video.setAttribute('muted', '');
  video.playsInline = true;
  video.loop = true;
  video.preload = 'none';
  return video;
}

function createScreens(rig: ShopRig, tier: LiveTier): ScreenSet {
  const loader = new TextureLoader();
  // Lite shows posters; so does a browser that cannot play the H.264 clips.
  const playable = TIER_SETTINGS[tier].screens === 'video' && document.createElement('video').canPlayType(CLIP_TYPE) !== '';

  const clips: Clip[] = CASES.map((id) => {
    const poster = loader.load(src(id, 'webp'), () => invalidate());
    poster.colorSpace = SRGBColorSpace;
    // window_screen has glTF UVs (v runs down the image): an image texture must not be flipped again.
    poster.flipY = false;
    const clip: Clip = { id, index: SECTION_ORDER.indexOf(id), poster, video: null, videoTexture: null, failed: false, frameCallback: 0 };
    if (playable) {
      const video = createVideo();
      const texture = new VideoTexture(video);
      texture.colorSpace = SRGBColorSpace;
      texture.flipY = false;
      clip.video = video;
      clip.videoTexture = texture;
      // A released clip (no src: the dialog has it) is no failure.
      video.addEventListener('error', () => {
        if (video.getAttribute('src')) fail(clip);
      });
    }
    return clip;
  });

  // The site sits on the glass, unlit and not tone mapped so it reads crisply; pulled a hair
  // toward the camera so the dark glass behind it never shows through.
  const material = new MeshBasicMaterial({
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const mesh = new Mesh(rig.window.geometry, material);
  mesh.name = 'window-site';
  mesh.visible = false;
  rig.front.add(mesh);

  const pauseAll = () => {
    if (document.hidden) for (const c of clips) pause(c);
  };
  document.addEventListener('visibilitychange', pauseAll);

  return {
    mesh,
    clips,
    frameCallbacks: FRAME_CALLBACKS,
    dispose: () => {
      document.removeEventListener('visibilitychange', pauseAll);
      mesh.removeFromParent();
      material.dispose();
      for (const c of clips) {
        release(c);
        c.videoTexture?.dispose();
        c.poster.dispose();
      }
      // The geometry is the kit's, shared: never disposed here.
    },
  };
}

/** Whether the browser tells us about each new video frame. */
const FRAME_CALLBACKS = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

/**
 * The loop renders on demand: a playing clip asks for a frame with each of its
 * own (requestVideoFrameCallback), and stops asking when it pauses.
 */
function watch(clip: Clip): void {
  const { video } = clip;
  if (!FRAME_CALLBACKS || !video || clip.frameCallback) return;
  const onFrame = () => {
    clip.frameCallback = 0;
    if (video.paused) return;
    clip.frameCallback = video.requestVideoFrameCallback(onFrame);
    invalidate();
  };
  clip.frameCallback = video.requestVideoFrameCallback(onFrame);
}

function pause(clip: Clip): void {
  const { video } = clip;
  if (!video) return;
  if (!video.paused) video.pause();
  if (clip.frameCallback) {
    video.cancelVideoFrameCallback(clip.frameCallback);
    clip.frameCallback = 0;
  }
}

/**
 * Pauses the clip and lets its decoder go (iOS runs few at once): the inspect
 * dialog plays the same site in the DOM. The next frame on the glass loads it again.
 */
function release(clip: Clip): void {
  const { video } = clip;
  if (!video) return;
  pause(clip);
  if (video.getAttribute('src')) {
    video.removeAttribute('src');
    video.load();
  }
}

function fail(clip: Clip): void {
  clip.failed = true;
  if (!stageState.screensFailed.includes(clip.id)) stageState.screensFailed.push(clip.id);
}

/** Moves one clip to where the rail is: loads it near its section, plays it only while it is on the glass. */
function update(clip: Clip, t: number, shown: boolean): boolean {
  const { video } = clip;
  if (!video) return false;
  if (!video.getAttribute('src') && !clip.failed && !stageState.inspect && Math.abs(t - clip.index) <= SCREEN_RANGE) {
    video.src = src(clip.id, 'mp4');
    if (!stageState.screensLoaded.includes(clip.id)) stageState.screensLoaded.push(clip.id);
  }
  const play = shown && !clip.failed && !document.hidden && Boolean(video.getAttribute('src'));
  if (!play) {
    pause(clip);
    return false;
  }
  watch(clip);
  if (video.paused) {
    // Refused autoplay keeps the poster for good; an AbortError (pause() raced
    // the play) is no failure, the next frame on the glass plays again.
    video.play().catch((error: unknown) => {
      if (classifyPlayError(error) === 'poster') fail(clip);
    });
  }
  return true;
}

/**
 * The real sites in the shop window (spec §7, §8.1): `frame.screen` plays on
 * `window_screen`, a clip on the full tier, its poster on lite or where the
 * clip cannot play. A clip loads near its section and plays only while it is
 * on the glass, lit, and nothing is inspected (the dialog plays the crisp DOM
 * copy); otherwise it is paused and asks for no frames.
 */
export function Screens({ rig, tier }: { rig: RefObject<ShopRig | null>; tier: LiveTier }) {
  const live = useRef<ScreenSet | null>(null);

  useEffect(() => {
    const shop = rig.current;
    if (!shop) return;
    const created = createScreens(shop, tier);
    live.current = created;
    return () => {
      live.current = null;
      created.dispose();
    };
  }, [rig, tier]);

  // The open dialog stops the frame loop, so nothing per frame would pause the clip: do it here.
  // Open, the dialog plays the crisp DOM copy: release the window's decoder until it closes
  // (the first frame after the close loads it again).
  useEffect(
    () =>
      subscribeInspect(() => {
        const { phase } = inspectSnapshot();
        if (phase === 'closed') return;
        for (const clip of live.current?.clips ?? []) (phase === 'open' ? release : pause)(clip);
      }),
    [],
  );

  useFrame(() => {
    const set = live.current;
    const shop = rig.current;
    if (!set || !shop) return;
    const f = stageState.frame;
    const exploded = shop.root.visible ? explodedScreenLevel(f) : 0;
    const level = shop.root.visible ? screenLevel(f) || exploded : 0;
    const on = level > 0.002;
    let playing = false;
    for (const clip of set.clips) {
      const shown = on && f.screen === clip.id && !stageState.inspect;
      if (update(clip, stageState.t, shown)) playing = true;
      if (f.screen !== clip.id) continue;
      // The poster until the first frame has decoded, then the live site.
      const { video, videoTexture } = clip;
      const decoded = video && videoTexture && !clip.failed && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      const map = decoded ? videoTexture : clip.poster;
      if (set.mesh.material.map !== map) {
        set.mesh.material.map = map;
        set.mesh.material.needsUpdate = true;
      }
    }
    if (exploded > 0.002) {
      // The exploded view floats the screen with Le Tigre's poster on it: a still, no clip plays.
      const poster = set.clips.find((c) => c.id === EXPLODED_POSTER)?.poster;
      if (poster && set.mesh.material.map !== poster) {
        set.mesh.material.map = poster;
        set.mesh.material.needsUpdate = true;
      }
    }
    set.mesh.visible = on;
    set.mesh.material.color.setScalar(level);
    // Without requestVideoFrameCallback, a playing clip keeps the loop drawing.
    if (playing && !set.frameCallbacks) keepRendering();
  });

  return null;
}
