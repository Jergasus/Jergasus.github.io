'use client';

import { Component, type ReactNode } from 'react';

/**
 * Renders nothing once a child throws and reports it once through `onError`.
 * Used around the lazy scene chunk (DOM) and inside the R3F tree (a GLB that
 * fails to load, a shader), so the page carries on without the street.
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
