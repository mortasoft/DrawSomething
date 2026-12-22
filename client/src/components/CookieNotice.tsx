import React, { useState, useSyncExternalStore } from 'react';
import { Cookie } from 'lucide-react';
import { Presence } from './Presence';
import {
  getAnalyticsStatus,
  setAnalyticsConsent,
  subscribeAnalyticsStatus,
  type AnalyticsConsent,
} from '../utils/analytics';

/**
 * Asks for permission before loading Google Analytics, and leaves a button to
 * change the answer later. Shows nothing if analytics is not configured.
 */
export const CookieNotice: React.FC = () => {
  const { available, consent } = useSyncExternalStore(
    subscribeAnalyticsStatus,
    getAnalyticsStatus
  );
  const [reopened, setReopened] = useState(false);

  if (!available) return null;

  const answer = (choice: AnalyticsConsent) => {
    setAnalyticsConsent(choice);
    setReopened(false);
  };

  return (
    <>
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setReopened(true)}
          className="min-h-[44px] px-3 text-xs font-extrabold text-white underline underline-offset-4 cursor-pointer"
        >
          Preferencias de cookies
        </button>
      </div>

      <Presence>
        {(consent === null || reopened) && (
          <section
            aria-label="Aviso de cookies"
            className="arcade-card-sm fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-2xl rounded-2xl bg-white p-3 sm:p-4 flex flex-col roomy:flex-row short:landscape:flex-row items-center gap-3 animate-pop-in"
          >
            <div className="flex items-start gap-2.5 flex-1 min-w-0">
              <Cookie className="w-5 h-5 mt-0.5 shrink-0 text-ink" aria-hidden="true" />
              <p className="text-xs sm:text-sm font-bold text-slate-700">
                ¿Nos dejas usar cookies de Google Analytics para saber cómo se
                usa el juego? No enviamos tu apodo, tus dibujos ni el código de
                sala. Puedes jugar igual si las rechazas.
                {reopened && consent && (
                  <span className="block mt-1 font-extrabold text-ink">
                    Ahora mismo están{' '}
                    {consent === 'granted' ? 'aceptadas' : 'rechazadas'}.
                  </span>
                )}
              </p>
            </div>
            <div className="flex gap-2 w-full roomy:w-auto short:landscape:w-auto shrink-0">
              {(
                [
                  ['denied', 'Rechazar'],
                  ['granted', 'Aceptar'],
                ] as const
              ).map(([choice, label]) => (
                <button
                  key={choice}
                  type="button"
                  onClick={() => answer(choice)}
                  className="arcade-btn flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-sun text-ink font-display font-bold text-sm cursor-pointer"
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
        )}
      </Presence>
    </>
  );
};
