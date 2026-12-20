import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { App } from './App';
import { BoardPage } from './pages/BoardPage';
import './theme.css';

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: string }> {
  state = { hasError: false, error: '' };
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught:', error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 40, textAlign: 'center', color: '#fff', background: '#0c0e10', minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          <h1 style={{ color: 'var(--gold, #ffd60a)', marginBottom: 16 }}>MOE TABERNA</h1>
          <p style={{ opacity: 0.8, marginBottom: 24 }}>Se produjo un error al cargar la vista.</p>
          <pre style={{ background: '#1c1e20', padding: '12px 20px', borderRadius: 8, fontSize: '0.85rem', color: 'var(--magenta, #ff2ea6)' }}>{this.state.error}</pre>
          <button onClick={() => window.location.reload()} style={{ marginTop: 24, padding: '10px 24px', background: 'var(--lime, #c7f300)', color: '#000', border: 'none', borderRadius: 8, fontWeight: 'bold', cursor: 'pointer' }}>
            Recargar Página
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// /board or /tv is the unauthenticated route — a bar's own TV/tablet has no
// staff login, so it's routed here before the App's login gate rather than
// through it.
const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
const isBoard = typeof window !== 'undefined' && (
  window.location.pathname.includes('/board') ||
  window.location.pathname.includes('/tv') ||
  searchParams.get('view') === 'board'
);
const boardVenue = searchParams.get('venue') || searchParams.get('slug') || searchParams.get('venueId') || '';

const root = isBoard ? (
  <BoardPage venueId={boardVenue} />
) : (
  <GoogleOAuthProvider clientId="720746121278-rju7laells5hi8hakcl3uc0og00b45eg.apps.googleusercontent.com">
    <App />
  </GoogleOAuthProvider>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>{root}</ErrorBoundary>
  </React.StrictMode>
);
