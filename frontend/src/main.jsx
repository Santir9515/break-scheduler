import React from 'react';
import { createRoot } from 'react-dom/client';
import * as XLSX from 'xlsx';
import App from './App.jsx';

// El código de importación/exportación usa window.XLSX (instalado por npm, sin CDN en runtime)
window.XLSX = XLSX;

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: '2rem', fontFamily: 'system-ui, sans-serif', textAlign: 'center' }}>
        <h2>Algo salió mal</h2>
        <p style={{ color: '#717171' }}>Recargá la página. Si el problema continúa, avisale a soporte.</p>
        <button onClick={() => window.location.reload()}>Recargar</button>
      </div>
    );
  }
}

createRoot(document.getElementById('root')).render(
  <ErrorBoundary><App /></ErrorBoundary>
);
