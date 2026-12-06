'use client';

import { Component, type ReactNode } from 'react';

/**
 * Renders nothing once a child throws and reports it once through `onError`.
 * Used around the film's lazy scene (Film.tsx): a chunk that fails to load or
 * a render that throws leaves the calm page, never a blank one.
 */
export class ErrorBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
