import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3, VideoTexture, type PerspectiveCamera } from 'three';
import { classifyPlayError, CLIP_TYPE } from '@/features/stage/scene/screenPlayback';
import type { CaseMedia } from '../media';
import { LAYOUTS, pageCentre, type FilmFrame, type Layout } from '../timeline';

/*
 * Beat 4, it comes alive (spec §6, §8d): the built page cross-fades into the
 * real clip of the site, playing. The clip is a plane laid exactly over the
 * settled page (same size, a hair in front), so the cross-fade never moves.
 * It reuses the stage's clip rules (stage/scene/Screens.tsx): the video only
 * gets its `src` near its beat (`frame.clipNear`), plays only while it shows,
 * pauses when hidden, and a refused autoplay keeps the built page for good.
 * Lite shows no clip: the built page is its poster. Each frame it also writes
 * the page's rectangle on screen, where the live site opens on a desktop.
 */

/** In front of the settled pieces (the deepest sits at 0.75 · 0.04 + 0.02). */
const Z = 0.07;
/** How fast the clip fades up once its first frame has decoded (per second). */
const DECODE_FADE = 5;

const CLIP_PLAYABLE = () => typeof document !== 'undefined' && document.createElement('video').canPlayType(CLIP_TYPE) !== '';

export interface AliveOptions {
  /** Fewer effects: no clip, the built page stands in for it. */
  lite: boolean;
  /** The real site is open over the film: the clip is covered, so it rests. */
  live: boolean;
}

export interface Alive {
  group: Group;
  /** The page's layout changed (a rotated phone): its own clip and size. */
  setLayout(layout: Layout, media: CaseMedia): void;
  update(frame: FilmFrame, dt: number, camera: PerspectiveCamera, view: { width: number; height: number }, opts: AliveOptions, out: { x: number; y: number; width: number; height: number }): void;
  /** The frame loop stops (hidden tab, film out of view, the live site full screen): nothing plays. */
  pause(): void;
  dispose(): void;
}

export function createAlive(initial: Layout, media: CaseMedia, full: boolean): Alive {
  const group = new Group();
  group.name = 'alive';
  const geometry = new PlaneGeometry(1, 1);
  const material = new MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false, opacity: 0 });
  const mesh = new Mesh(geometry, material);
  mesh.renderOrder = 40;
  mesh.visible = false;
  group.add(mesh);

  const playable = full && CLIP_PLAYABLE();
  let video: HTMLVideoElement | null = null;
  let texture: VideoTexture | null = null;
  let failed = false;
  let clip = media.clip;
  let decoded = 0;
  let wasAlive = 0;
  const centre = new Vector3();
  const corner = new Vector3();
  const tmp: [number, number, number] = [0, 0, 0];
  const page = { w: 1, h: 1 };

  const fail = () => {
    failed = true;
  };
  const onError = () => {
    if (video?.getAttribute('src')) fail();
  };

  const ensureVideo = (): HTMLVideoElement => {
    if (video) return video;
    const v = document.createElement('video');
    v.muted = true;
    v.setAttribute('muted', ''); // iOS only autoplays a video it can see is muted
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.loop = true;
    v.preload = 'auto';
    v.addEventListener('error', onError);
    texture = new VideoTexture(v);
    texture.colorSpace = SRGBColorSpace;
    video = v;
    return v;
  };

  const pause = () => {
    if (video && !video.paused) video.pause();
  };
  const onVisibility = () => {
    if (document.hidden) pause();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const place = (layout: Layout) => {
    const L = LAYOUTS[layout];
    page.w = L.page.w;
    page.h = L.page.h;
    pageCentre(layout, tmp);
    centre.set(tmp[0], tmp[1], tmp[2] + Z);
    mesh.position.copy(centre);
    mesh.scale.set(page.w, page.h, 1);
  };

  /** The page's rectangle on screen: its four corners through the camera. */
  const project = (camera: PerspectiveCamera, view: { width: number; height: number }, out: { x: number; y: number; width: number; height: number }) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 4; i++) {
      corner.set(centre.x + (i & 1 ? 0.5 : -0.5) * page.w, centre.y + (i & 2 ? 0.5 : -0.5) * page.h, centre.z).project(camera);
      const x = ((corner.x + 1) / 2) * view.width;
      const y = ((1 - corner.y) / 2) * view.height;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    out.x = x0;
    out.y = y0;
    out.width = x1 - x0;
    out.height = y1 - y0;
  };

  place(initial);

  return {
    group,
    setLayout(layout, next) {
      place(layout);
      if (next.clip === clip) return;
      clip = next.clip;
      decoded = 0;
      failed = false;
      if (video?.getAttribute('src')) {
        pause();
        video.removeAttribute('src');
        video.load();
      }
    },
    update(f, dt, camera, view, opts, out) {
      camera.updateMatrixWorld();
      project(camera, view, out);

      const wanted = playable && !opts.lite && !failed;
      if (wanted && f.clipNear) {
        const v = ensureVideo();
        if (!v.getAttribute('src')) v.src = clip;
      }
      const v = video;
      const show = wanted && f.alive > 0 && v !== null && Boolean(v.getAttribute('src'));
      if (v && show && wasAlive === 0 && v.readyState >= HTMLMediaElement.HAVE_METADATA) {
        // Coming alive again: from its first frame, which is the shot the page was built from.
        v.currentTime = 0;
      }
      wasAlive = f.alive;

      const play = show && !opts.live && !document.hidden;
      if (v && play && v.paused) {
        v.play().catch((error: unknown) => {
          // Refused autoplay keeps the built page for good; an AbortError (a pause raced it) does not.
          if (classifyPlayError(error) === 'poster') fail();
        });
      } else if (v && !play) pause();

      const ready = show && v!.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
      decoded = ready ? Math.min(1, decoded + dt * DECODE_FADE) : show ? decoded : 0;
      const opacity = f.alive * decoded * (1 - 0.65 * f.placeholder);
      mesh.visible = opacity > 0.002 && texture !== null;
      if (mesh.visible && material.map !== texture) {
        material.map = texture;
        material.needsUpdate = true;
      }
      material.opacity = opacity;
    },
    pause,
    dispose() {
      document.removeEventListener('visibilitychange', onVisibility);
      if (video) {
        video.removeEventListener('error', onError);
        pause();
        video.removeAttribute('src');
        video.load();
      }
      texture?.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
