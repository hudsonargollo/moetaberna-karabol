import React, { Component, Suspense, lazy, type ErrorInfo, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { BoardPage } from './pages/BoardPage';
import { BrandMark } from './components/BrandMark';
import './theme.css';
import './grunge.css';

// Loaded on demand so the bar's TV never downloads the staff panel.
const App = lazy(() => import('./App').then((m) => ({ default: m.App })));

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
      // The crash screen is still the brand's screen: same lockup, same tokens, so
      // a host who hits it knows the panel broke rather than the bar going offline.
      return (
        <div className="crash-screen">
          <BrandMark variant="hero" />
          <h1>La pantalla se trabó</h1>
          <p>Recarga para volver a la lista. Si sigue así, avisa a soporte.</p>
          <pre>{this.state.error}</pre>
          <button onClick={() => window.location.reload()}>Recargar página</button>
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
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </GoogleOAuthProvider>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>{root}</ErrorBoundary>
  </React.StrictMode>
);
