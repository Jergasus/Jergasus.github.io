import { AdditiveBlending, Group, Mesh, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three';
import { slotPoint, type HubSlot } from '../hub';
import { windowOf } from '../shopTimeline';
import type { FilmFrame } from '../timeline';
import { COLORSPACE, WARM_LINEAR } from './common';


/*
 * The world outside a story's window (spec §8i/§8h): the ink world, from the
 * torii path to the plaza where every stall stands. It shows all along the
 * journey and on the plaza, and in a stall's story while the camera is in
 * front of the stall (never inside a build's own space). A story dives through its
 * stall's opening: a pane of warm light over it, as strong as the frame's
 * glass on the way in (and its exit glow on the way out), so the camera
 * always passes through light.
 */

/** A window turned to light: warm, hotter at its middle, soft at its edges. */
const paneMaterial = () =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // Over the opening it stands behind: the camera reaches the opening, never this.
    depthTest: false,
    blending: AdditiveBlending,
    toneMapped: false,
    uniforms: { uStrength: { value: 0 }, uWarm: { value: WARM_LINEAR.clone() } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uStrength; uniform vec3 uWarm; varying vec2 vUv;
      void main(){
        vec2 c = abs(vUv - 0.5) * 2.0;
        float edge = 1.0 - smoothstep(0.86, 1.0, max(c.x, c.y));
        float core = 0.75 + 0.25 * exp(-dot(c, c) * 1.5);
        gl_FragColor = vec4(uWarm * core * edge * uStrength * 1.15, 1.0);
        ${COLORSPACE}
      }`,
  });

/** What stands in the world (the ink world, scene/../ink/world.ts): drawn with the outside, told the tier each frame. */
export interface Venue {
  group: Group;
  update(camera: { position: Vector3 }, time: number, lite: boolean): void;
  dispose(): void;
}

export interface Outside {
  group: Group;
  venue: Venue | null;
  setVenue(venue: Venue): void;
  /** `target`: the stall whose story plays (its opening takes the frame's glass), null on the film. */
  update(frame: FilmFrame, time: number, camera: { position: Vector3 }, lite: boolean, target?: HubSlot | null): void;
  /** Shows everything once, so the renderer can compile it before the camera gets there. */
  showAll(on: boolean): void;
  dispose(): void;
}

export function createOutside(): Outside {
  const group = new Group();
  group.name = 'outside';
  group.visible = false;
  const pane = new Mesh(new PlaneGeometry(1, 1), paneMaterial());
  pane.name = 'stall-pane';
  pane.renderOrder = 40;
  pane.visible = false;
  group.add(pane);
  let paneFor: HubSlot | null = null;
  const at: [number, number, number] = [0, 0, 0];
  /**
   * Puts the pane over a stall's opening (its slot's frame), a little behind it: the camera goes right up
   * to the opening, and the pane must still be ahead of it there (past the near plane) to fill the view.
   */
  const placePane = (slot: HubSlot) => {
    const w = windowOf(slot);
    slotPoint(slot, w.x, w.y, w.z - 0.2, at);
    pane.position.set(at[0], at[1], at[2]);
    pane.rotation.set(0, slot.rotY, 0);
    pane.scale.set(w.w, w.h, 1);
    paneFor = slot;
  };

  const api: Outside = {
    group,
    venue: null,
    setVenue(venue) {
      if (api.venue) return;
      api.venue = venue;
      group.add(venue.group);
    },
    update(f, time, camera, lite, target = null) {
      const on = f.street > 0;
      group.visible = on;
      if (!on) return;
      const story = f.shop && target ? target : null;
      const light = Math.max(f.glass, f.exitGlass);
      if (story && paneFor !== story) placePane(story);
      (pane.material as ShaderMaterial).uniforms.uStrength.value = story ? light : 0;
      pane.visible = story !== null && light > 0.001;
      api.venue?.update(camera, time, lite);
    },
    showAll(on) {
      group.visible = on;
      pane.visible = on;
    },
    dispose() {
      pane.geometry.dispose();
      (pane.material as ShaderMaterial).dispose();
      api.venue?.dispose();
    },
  };
  return api;
}
