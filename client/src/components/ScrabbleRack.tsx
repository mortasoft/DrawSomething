import React, { useEffect, useRef, useState } from 'react';
import { Bomb, Delete, Flag, RotateCcw, Shuffle } from 'lucide-react';
import { ScrabbleTile, normalizeWord, shuffleArray } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { Presence } from './Presence';

interface ScrabbleRackProps {
  roundKey: string;
  wordLength: number;
  wordCategory: string | null;
  tiles: ScrabbleTile[];
  bombUsed: boolean;
  onSubmitGuess: (guess: string) => Promise<boolean>;
  onUseBomb: () => void;
  onGiveUp: () => void;
}

export const ScrabbleRack: React.FC<ScrabbleRackProps> = ({
  roundKey,
  wordLength,
  wordCategory,
  tiles,
  bombUsed,
  onSubmitGuess,
  onUseBomb,
  onGiveUp,
}) => {
  const [placedTileIds, setPlacedTileIds] = useState<(string | null)[]>([]);
  const [tileOrder, setTileOrder] = useState<string[]>([]);
  const [shuffleCount, setShuffleCount] = useState(0);
  const [wrongFlash, setWrongFlash] = useState(false);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  const submittingRef = useRef(false);

  // Reset slots and tile order on new round / wordLength
  useEffect(() => {
    setPlacedTileIds(Array(wordLength).fill(null));
    setTileOrder(tiles.map((t) => t.id));
    setShuffleCount(0);
    setWrongFlash(false);
    setConfirmGiveUp(false);
    submittingRef.current = false;
  }, [roundKey, wordLength]);

  // Keep tileOrder synced if tiles arrive after mount (e.g. reconnect)
  useEffect(() => {
    const incomingIds = tiles.map((t) => t.id);
    setTileOrder((prev) => {
      const incomingSet = new Set(incomingIds);
      const validPrev = prev.filter((id) => incomingSet.has(id));
      if (validPrev.length === incomingIds.length) return prev;
      return incomingIds;
    });
  }, [tiles]);

  // If bomb eliminates a tile currently placed in a slot, clear that slot
  useEffect(() => {
    const eliminatedIds = new Set(
      tiles.filter((t) => t.eliminated).map((t) => t.id)
    );
    setPlacedTileIds((prev) =>
      prev.map((id) => (id && eliminatedIds.has(id) ? null : id))
    );
  }, [tiles]);

  const tileMap = new Map(tiles.map((t) => [t.id, t]));
  const orderedTiles =
    tileOrder.length === tiles.length
      ? tileOrder
        .map((id) => tileMap.get(id))
        .filter((t): t is ScrabbleTile => Boolean(t))
      : tiles;
  const usedSet = new Set(placedTileIds.filter((id): id is string => Boolean(id)));

  const handleShuffleTiles = () => {
    if (submittingRef.current || wrongFlash || tiles.length < 2) return;
    soundFX.playShuffle();
    setTileOrder((prev) => {
      const base = prev.length === tiles.length ? prev : tiles.map((t) => t.id);
      let next = shuffleArray(base);
      // Ensure visible order actually changes when possible
      if (next.every((id, idx) => id === base[idx])) {
        next = [...base.slice(1), base[0]];
      }
      return next;
    });
    setShuffleCount((c) => c + 1);
  };

  const triggerCheck = async (nextSlots: (string | null)[]) => {
    if (nextSlots.some((s) => s === null) || submittingRef.current) return;
    const guess = nextSlots
      .map((id) => (id ? tileMap.get(id)?.letter ?? '' : ''))
      .join('');
    if (guess.length !== wordLength) return;

    submittingRef.current = true;
    const correct = await onSubmitGuess(guess);
    if (!correct) {
      soundFX.playWrongGuess();
      setWrongFlash(true);
      setTimeout(() => {
        setWrongFlash(false);
        setPlacedTileIds(Array(wordLength).fill(null));
        submittingRef.current = false;
      }, 460);
    } else {
      submittingRef.current = false;
    }
  };

  const placeTile = (tileId: string) => {
    if (submittingRef.current || wrongFlash) return;
    const tile = tileMap.get(tileId);
    if (!tile || tile.eliminated || usedSet.has(tileId)) return;

    const emptyIdx = placedTileIds.findIndex((id) => id === null);
    if (emptyIdx === -1) return;

    soundFX.playTileClick();
    const next = [...placedTileIds];
    next[emptyIdx] = tileId;
    setPlacedTileIds(next);
    void triggerCheck(next);
  };

  const removeSlot = (slotIdx: number) => {
    if (submittingRef.current || wrongFlash) return;
    if (!placedTileIds[slotIdx]) return;
    soundFX.playTileRemove();
    const next = [...placedTileIds];
    next[slotIdx] = null;
    setPlacedTileIds(next);
  };

  const clearSlots = () => {
    if (submittingRef.current || wrongFlash) return;
    if (placedTileIds.some(Boolean)) soundFX.playTileRemove();
    setPlacedTileIds(Array(wordLength).fill(null));
  };

  const removeLastSlot = () => {
    if (submittingRef.current || wrongFlash) return;
    for (let i = placedTileIds.length - 1; i >= 0; i--) {
      if (placedTileIds[i] !== null) {
        removeSlot(i);
        break;
      }
    }
  };

  // Physical keyboard support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (confirmGiveUp) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setConfirmGiveUp(false);
        }
        return;
      }

      if (e.key === 'Backspace') {
        e.preventDefault();
        removeLastSlot();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        clearSlots();
        return;
      }
      if (e.key === ' ' || e.code === 'Space') {
        const tag = target?.tagName;
        if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleShuffleTiles();
        return;
      }

      const norm = normalizeWord(e.key);
      if (norm.length === 1) {
        const match = tiles.find(
          (t) => !t.eliminated && !usedSet.has(t.id) && t.letter === norm
        );
        if (match) {
          e.preventDefault();
          placeTile(match.id);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const canUseBomb = !bombUsed && tiles.length - wordLength > 0;

  return (
    <div className="arcade-card-sm rounded-2xl sm:rounded-3xl p-3 short:p-2 sm:p-5 space-y-2.5 short:space-y-1.5 sm:space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex short:hidden items-center gap-1.5 sm:gap-2 flex-wrap">
          <span className="px-2.5 sm:px-3 py-1 rounded-full bg-brand text-ink border-2 border-ink font-display font-bold text-xs uppercase">
            Adivina ({wordLength} letras)
          </span>
          {wordCategory && (
            <span className="px-2.5 py-1 rounded-full bg-indigo-100 border-2 border-ink font-extrabold text-xs text-indigo-950">
              Pista: {wordCategory}
            </span>
          )}
        </div>

        <div className="rack-actions flex items-center gap-1 sm:gap-2 compact:gap-1 w-full sm:w-auto compact:w-full lg:w-full lg:grid lg:grid-cols-2">
          <button
            type="button"
            disabled={!canUseBomb}
            aria-label={bombUsed ? 'Bomba ya usada' : 'Usar bomba para eliminar 4 letras distractoras'}
            onClick={() => {
              soundFX.playBomb();
              onUseBomb();
            }}
            className="flex-1 sm:flex-none compact:flex-1 justify-center arcade-btn min-h-[44px] px-1.5 sm:px-3 py-2 rounded-xl bg-sun text-ink font-extrabold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Bomb className="w-4 h-4 shrink-0" />
            {bombUsed ? 'Bomba usada' : 'Bomba (-25%)'}
          </button>
          <button
            type="button"
            onClick={handleShuffleTiles}
            title="Mezclar orden de las letras (Espacio)"
            aria-label="Mezclar letras"
            className="arcade-btn justify-center min-h-[44px] px-3 sm:px-2.5 py-2 rounded-xl bg-indigo-100 text-indigo-950 font-extrabold text-xs flex items-center gap-1 cursor-pointer"
          >
            <Shuffle className="w-4 h-4" />
            <span className="hidden sm:inline compact:hidden">Mezclar</span>
          </button>
          <button
            type="button"
            onClick={clearSlots}
            title="Limpiar letras (Esc)"
            aria-label="Limpiar letras colocadas"
            className="arcade-btn justify-center min-h-[44px] px-3 sm:px-2.5 py-2 rounded-xl bg-slate-100 text-slate-800 font-extrabold text-xs flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span className="hidden sm:inline compact:hidden">Limpiar</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmGiveUp(true)}
            aria-label="Rendirse en esta ronda"
            className="flex-1 sm:flex-none compact:flex-1 justify-center arcade-btn min-h-[44px] px-1.5 sm:px-2.5 py-2 rounded-xl bg-rose-100 text-rose-800 font-extrabold text-xs flex items-center gap-1 cursor-pointer"
          >
            <Flag className="w-4 h-4 shrink-0" />
            Rendirse
          </button>
        </div>
      </div>

      <div className="hidden roomy:flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
        <span>Teclado:</span>
        <span>Letras para colocar</span>
        <span>·</span>
        <span>Espacio: mezclar</span>
        <span>·</span>
        <span>Retroceso: borrar</span>
        <span>·</span>
        <span>Esc: limpiar</span>
      </div>

      {/* Answer Slots */}
      <div
        role="group"
        aria-label={`Palabra de ${wordLength} letras`}
        aria-live="polite"
        className={`rack-slots flex ${wordLength <= 9 ? '' : 'flex-wrap'} items-center justify-center gap-1 sm:gap-2.5 lg:gap-1.5 compact:gap-1 py-0.5 sm:py-1 ${wrongFlash ? 'animate-shake-x' : ''
          }`}
      >
        {placedTileIds.map((tileId, idx) => {
          const tile = tileId ? tileMap.get(tileId) : null;
          return (
            <button
              key={idx}
              type="button"
              disabled={!tile}
              onClick={() => removeSlot(idx)}
              aria-label={
                tile
                  ? `Quitar letra ${tile.letter} de la posición ${idx + 1}`
                  : `Posición ${idx + 1} vacía`
              }
              className={`min-w-0 w-10 h-[clamp(3rem,6.5dvh,3.75rem)] sm:w-12 sm:h-14 lg:w-10 lg:h-12 landscape-tile rounded-xl flex items-center justify-center font-display text-xl sm:text-3xl lg:text-2xl font-bold transition-all ${wrongFlash
                  ? 'bg-rose-600 text-white border-[3px] border-ink'
                  : tile
                    ? 'scrabble-tile cursor-pointer animate-pop-in'
                    : 'bg-indigo-50 border-[3px] border-dashed border-indigo-400 text-transparent'
                }`}
            >
              {tile ? tile.letter : '_'}
            </button>
          );
        })}
        <button
          type="button"
          onClick={removeLastSlot}
          aria-label="Borrar última letra"
          title="Borrar última letra (Retroceso)"
          className="ml-1 shrink-0 arcade-btn min-w-[44px] min-h-[44px] p-2 sm:p-2.5 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center cursor-pointer"
        >
          <Delete className="w-5 h-5" />
        </button>
      </div>

      {/* 12 Scrambled Scrabble Tiles */}
          <div
            key={`rack-${shuffleCount}`}
            className="grid grid-cols-6 sm:grid-cols-12 lg:grid-cols-6 compact:grid-cols-6 gap-1.5 sm:gap-2 max-w-3xl mx-auto"
          >
            {orderedTiles.map((tile) => {
              const isPlaced = usedSet.has(tile.id);
              if (tile.eliminated) {
                return (
                  <div
                    key={tile.id}
                    aria-hidden="true"
                    className="h-[clamp(3rem,7dvh,4.25rem)] sm:h-13 landscape-tile rounded-xl border-2 border-dashed border-rose-300 bg-rose-50/60 flex items-center justify-center text-rose-300 font-display text-lg sm:text-xl line-through select-none"
                  >
                    {tile.letter}
                  </div>
                );
              }

              if (isPlaced) {
                return (
                  <div
                    key={tile.id}
                    className="h-[clamp(3rem,7dvh,4.25rem)] sm:h-13 landscape-tile rounded-xl border-[2.5px] border-indigo-200 bg-indigo-50/70"
                  />
                );
              }

              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => placeTile(tile.id)}
                  aria-label={`Colocar letra ${tile.letter}`}
                  className={`scrabble-tile h-[clamp(3rem,7dvh,4.25rem)] sm:h-13 landscape-tile rounded-xl flex items-center justify-center font-bold text-xl sm:text-2xl cursor-pointer select-none ${shuffleCount > 0 ? 'animate-pop-in' : ''
                    }`}
                >
                  {tile.letter}
                </button>
              );
            })}
          </div>

      <Presence>
      {confirmGiveUp && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="give-up-title"
          className="fixed inset-0 z-50 bg-ink/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmGiveUp(false)}
        >
          <div
            className="arcade-card rounded-3xl p-5 max-w-sm w-full text-center space-y-4 animate-pop-in bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-300 border-[3px] border-ink shadow-hard-4 flex items-center justify-center">
              <Flag className="w-7 h-7 text-ink" />
            </div>
            <div className="space-y-1.5">
              <h2
                id="give-up-title"
                className="font-display text-2xl font-bold text-ink"
              >
                ¿Rendirse en esta ronda?
              </h2>
              <p className="text-sm font-bold text-slate-600">
                No sumarás puntos como adivinador en este turno.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={() => {
                  soundFX.playBack();
                  setConfirmGiveUp(false);
                }}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-white text-ink font-display font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmGiveUp(false);
                  soundFX.playGiveUp();
                  onGiveUp();
                }}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-amber-300 text-ink font-display font-bold text-sm cursor-pointer"
              >
                Sí, rendirse
              </button>
            </div>
          </div>
        </div>
      )}
      </Presence>
    </div>
      );
};
