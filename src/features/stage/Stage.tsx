'use client';

import { useEffect } from 'react';
import { exposeDebug, resetStageState, stageState } from './state';

/**
 * The 3D stage behind the page: one shopfront that changes with the scroll.
 * Until the scene lands (Task 6) it mounts nothing and marks
 * `<html data-stage="static">`, so the page runs as plain HTML. Unmounting
 * (leaving the home) clears the attribute and the shared state.
 */
export function Stage() {
  useEffect(() => {
    const html = document.documentElement;
    stageState.tier = 'static';
    exposeDebug();
    html.dataset.stage = 'static';
    return () => {
      resetStageState();
      delete html.dataset.stage;
    };
  }, []);
  return null;
}
