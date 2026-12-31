import React from 'react';

interface MapErrorBoundaryProps {
  onFailure: () => void;
  children: React.ReactNode;
}

interface MapErrorBoundaryState {
  failed: boolean;
}

export default class MapErrorBoundary extends React.Component<
  MapErrorBoundaryProps,
  MapErrorBoundaryState
> {
  state: MapErrorBoundaryState = { failed: false };

  static getDerivedStateFromError(): MapErrorBoundaryState {
    return { failed: true };
  }

  componentDidCatch(): void {
    this.props.onFailure();
  }

  render(): React.ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
