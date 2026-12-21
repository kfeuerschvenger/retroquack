import { Component, type ErrorInfo, type ReactNode } from 'react';
import { es } from './es.ts';

interface Props {
  children: ReactNode;
  /** Runs to reload the page. A test replaces it. */
  reload?: () => void;
}

/**
 * Catches a failure of the office while it loads, such as a script that no longer exists after a new version was deployed or a connection that dropped. Without it the whole interface would unmount to a blank page, so it offers the one thing that fixes it.
 */
export class OfficeBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('The office could not load', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const reload = this.props.reload ?? (() => window.location.reload());
    return (
      <div role="alert" className="office-failed">
        <p>{es.office.failed}</p>
        <button type="button" className="small-button" onClick={reload}>
          {es.office.reload}
        </button>
      </div>
    );
  }
}
