import React, { useEffect, useRef, useState } from 'react';
import { Check, Eye, Tv, X } from 'lucide-react';
import { soundFX } from '../utils/sound';
import { trackEvent } from '../utils/analytics';
import { ShareQrCode } from './ShareQrCode';

interface RoomShareModalProps {
  roomCode: string;
  onClose: () => void;
}

export const RoomShareModal: React.FC<RoomShareModalProps> = ({
  roomCode,
  onClose,
}) => {
  const [copiedType, setCopiedType] = useState<'watch' | 'tv' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        soundFX.playBack();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const watchUrl = `${window.location.origin}/?room=${roomCode}&spectator=1`;
  const tvUrl = `${window.location.origin}/?room=${roomCode}&tv=1`;

  const copyLink = async (url: string, type: 'watch' | 'tv') => {
    try {
      await navigator.clipboard.writeText(url);
      soundFX.playCopy();
      trackEvent('room_share', { method: type, context: 'game' });
      setError(null);
      setCopiedType(type);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedType(null), 2000);
    } catch {
      setError('No se pudo copiar el enlace. Comparte el código manualmente.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="room-share-title"
      className="fixed inset-0 z-[80] bg-ink/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="arcade-card rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 animate-pop-in bg-white my-auto"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-sky-100 border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
              <Tv className="w-6 h-6 text-ink" />
            </div>
            <div>
              <h2
                id="room-share-title"
                className="font-display text-2xl font-bold text-ink"
              >
                TV / Espectador
              </h2>
              <p className="text-xs font-bold text-slate-600">
                Comparte la partida en vivo
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-ink text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl border-2 border-ink bg-indigo-50 p-4 text-center space-y-1">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
            Código de sala
          </div>
          <div className="font-display text-4xl font-bold tracking-[0.3em] text-ink">
            {roomCode}
          </div>
        </div>

        <div className="flex justify-center">
          <ShareQrCode
            value={watchUrl}
            label="Escanea para ver como espectador"
          />
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-50 border-2 border-rose-500 text-xs font-extrabold text-rose-800 text-center">
            {error}
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            onClick={() => void copyLink(watchUrl, 'watch')}
            className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-100 text-ink font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {copiedType === 'watch' ? (
              <Check className="w-4 h-4" />
            ) : (
              <Eye className="w-4 h-4" />
            )}
            {copiedType === 'watch'
              ? '¡Enlace espectador copiado!'
              : 'Copiar enlace para espectador'}
          </button>
          <button
            type="button"
            onClick={() => void copyLink(tvUrl, 'tv')}
            className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-amber-100 text-ink font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            {copiedType === 'tv' ? (
              <Check className="w-4 h-4" />
            ) : (
              <Tv className="w-4 h-4" />
            )}
            {copiedType === 'tv'
              ? '¡Enlace TV copiado!'
              : 'Copiar enlace para TV'}
          </button>
          <button
            type="button"
            onClick={() => {
              trackEvent('room_share', { method: 'tv_tab', context: 'game' });
              window.open(tvUrl, '_blank', 'noopener,noreferrer');
            }}
            className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-white text-ink font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
          >
            <Tv className="w-4 h-4" />
            Abrir TV en otra pestaña
          </button>
        </div>

        <p className="text-xs font-bold text-slate-600 leading-relaxed">
          Los espectadores ven el dibujo en vivo, el marcador y los
          resultados. La palabra secreta permanece oculta hasta que se
          revela.
        </p>
      </div>
    </div>
  );
};
