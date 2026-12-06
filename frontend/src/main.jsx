import React from 'react';
import { createRoot } from 'react-dom/client';
import Root from './Root.jsx';
import { btn } from './theme';
import './index.css';

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="p-8 text-center">
        <h2 className="text-2xl font-bold my-5">Algo salió mal</h2>
        <p className="text-muted my-4">Recargá la página. Si el problema continúa, avisale a soporte.</p>
        <button onClick={() => window.location.reload()} className={btn()}>Recargar</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary><Root /></ErrorBoundary>
);
