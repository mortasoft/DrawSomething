import React, { Suspense } from 'react';

const Notice: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen flex items-center justify-center p-4">
    <div className="arcade-card rounded-2xl px-6 py-4 bg-white font-display font-bold text-sm text-ink text-center space-y-3">
      {children}
    </div>
  </div>
);

interface LazyPageProps {
  children: React.ReactNode;
}

/**
 * Wraps a page loaded with React.lazy: shows a notice while it downloads, and
 * a way out if it cannot (no connection, or a new version was deployed).
 */
export class LazyPage extends React.Component<LazyPageProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <Notice>
          <p role="alert">No se pudo abrir esta pantalla. Revisa tu conexión.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="arcade-btn min-h-[44px] px-5 py-2 rounded-xl bg-sun text-ink cursor-pointer"
          >
            Volver a cargar
          </button>
        </Notice>
      );
    }
    return (
      <Suspense fallback={<Notice>Cargando...</Notice>}>
        {this.props.children}
      </Suspense>
    );
  }
}
