import { Component, type ErrorInfo, type ReactNode } from "react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Unhandled UI error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="center-screen">
          <div className="landing-card" style={{ textAlign: "center" }}>
            <h2 style={{ marginBottom: 10 }}>Something went wrong</h2>
            <p className="tagline" style={{ margin: "0 0 20px" }}>
              An unexpected error occurred in the interface. Reload to continue.
            </p>
            <button
              className="btn-primary"
              onClick={() => {
                window.location.href = window.location.pathname;
              }}
            >
              Reload WatchParty
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
