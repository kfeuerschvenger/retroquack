import { Component, type ReactNode } from 'react';
import { es } from './es.ts';

const reloadPage = () => globalThis.location.reload();

interface Props {
  children: ReactNode;
  /** Runs to reload the page. A test replaces it. */
  reload?: () => void;
  /** What to say when it fails. It says that the office failed when it is left out. */
  message?: string;
  /** The class of the notice. The default covers the whole page, which is right for the office and wrong for a window. */
  className?: string;
  /** Runs once when it catches a failure, so that whoever mounted it can let go of what the failed part held. */
  onError?: () => void;
}

/**
 * Catches a failure of the office while it loads, such as a script that no longer exists after a new version was deployed or a connection that dropped. Without it the whole interface would unmount to a blank page, so it offers the one thing that fixes it.
 */
export class OfficeBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  /** React already reports the error that it caught, so this only lets the owner know. */
  componentDidCatch(): void {
    this.props.onError?.();
  }

  render(): ReactNode {
    if (!this.state.failed) {return this.props.children;}
    const reload = this.props.reload ?? reloadPage;
    return (
      <div role="alert" className={this.props.className ?? 'office-failed'}>
        <p>{this.props.message ?? es.office.failed}</p>
        <button type="button" className="small-button" onClick={reload}>
          {es.office.reload}
        </button>
      </div>
    );
  }
}
