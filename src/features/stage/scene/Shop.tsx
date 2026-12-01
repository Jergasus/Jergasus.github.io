'use client';

import { use, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { MathUtils, type Group } from 'three';
import type { Locale } from '@/i18n/routing';
import { stageState } from '../state';
import type { LiveTier } from '../tier';
import { CursorLight } from './CursorLight';
import { keepRendering } from './frames';
import { Glow } from './Glow';
import { loadShop } from './kit';
import { readBackdrops } from './palette';
import { Screens } from './Screens';
import { applyFrame, createShopRig, glassTarget, type ShopRig } from './shopRig';
import { Sign } from './Sign';
import { WindowPick } from './WindowPick';

/** Damping (1/s) of the window glass between clear and screen. */
const GLASS_RATE = 6;

/**
 * The clay shop (spec §7): built from the kit once per mount, posed, opened
 * and dressed every frame from `stageState.frame` (the Director writes it
 * first). Suspends until the kit, its lightmap and the fonts are in. The
 * rig is built in a layout effect, so every child's effect and first frame
 * already find it in `rig.current` (layout effects run before passive ones).
 */
export function Shop({ tier, locale, children }: { tier: LiveTier; locale: Locale; children?: ReactNode }) {
  const kit = use(loadShop());
  const host = useRef<Group>(null);
  const rig = useRef<ShopRig | null>(null);
  const glass = useRef({ opacity: 0 });

  useLayoutEffect(() => {
    const created = createShopRig(kit, readBackdrops());
    const parent = host.current;
    // The first frame must already be posed: apply the current frame before it renders.
    glass.current.opacity = glassTarget(stageState.frame);
    applyFrame(created, stageState.frame, glass.current);
    parent?.add(created.root);
    rig.current = created;
    return () => {
      rig.current = null;
      parent?.remove(created.root);
      created.dispose();
    };
  }, [kit]);

  useFrame((_, delta) => {
    const shop = rig.current;
    if (!shop) return;
    const f = stageState.frame;
    const g = glass.current;
    const goal = glassTarget(f);
    g.opacity = stageState.ready ? MathUtils.damp(g.opacity, goal, GLASS_RATE, Math.min(delta, 1 / 20)) : goal;
    if (Math.abs(g.opacity - goal) < 1e-3) g.opacity = goal;
    else keepRendering();
    applyFrame(shop, f, g);
  }, -1);

  return (
    <group ref={host}>
      <Sign rig={rig} locale={locale} />
      <Glow rig={rig} tier={tier} />
      <CursorLight rig={rig} />
      <Screens rig={rig} tier={tier} />
      <WindowPick rig={rig} />
      {children}
    </group>
  );
}
