import React, { useState } from 'react';
import {
  Eye,
  Hand,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Swords,
} from 'lucide-react';
import { WordEntry } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleTeamSummary,
  TeamBattleTurn,
  TeamId,
} from '../utils/teamBattle';

interface TeamBattleWordPickProps {
  config: TeamBattleConfig;
  turn: TeamBattleTurn;
  choices: [WordEntry, WordEntry];
  turnNumber: number;
  totalTurns: number;
  summaries: Record<TeamId, TeamBattleTeamSummary>;
  rerollUsed: boolean;
  onReroll: () => void;
  onPick: (word: WordEntry) => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
  broadcastButton?: React.ReactNode;
}

export const TeamBattleWordPick: React.FC<TeamBattleWordPickProps> = ({
  config,
  turn,
  choices,
  turnNumber,
  totalTurns,
  summaries,
  rerollUsed,
  onReroll,
  onPick,
  onExit,
  audioControls,
  broadcastButton,
}) => {
  const [revealed, setRevealed] = useState(false);
  const team = config.teams.find((t) => t.id === turn.teamId)!;
  const ui = TEAM_UI[turn.teamId];
  const otherTeam = config.teams.find((t) => t.id !== turn.teamId)!;
  const isTiebreak = turn.round > config.totalRounds;
  const roundLabel = isTiebreak
    ? `Muerte súbita · Desempate ${turn.round - config.totalRounds}`
    : `Ronda ${turn.round}/${config.totalRounds}`;

  return (
    <div className="min-h-[100dvh] w-full max-w-5xl mx-auto p-3 sm:p-6 flex flex-col gap-4">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onExit();
          }}
          className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-sm flex items-center gap-1.5 cursor-pointer"
        >
          Salir
        </button>
        <div className="flex flex-wrap items-center gap-2 justify-end">
          {isTiebreak && (
            <span className="px-3 py-1.5 rounded-full bg-[#8338EC] text-white border-2 border-[#1E1B4B] text-xs font-extrabold">
              ⚡ Desempate
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            {roundLabel} · Dibujo {turnNumber}/{totalTurns}
          </span>
          {broadcastButton}
          {audioControls}
        </div>
      </div>

      {/* Compact score strip */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3">
        {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
          const teamUi = TEAM_UI[teamItem.id];
          const summary = summaries[teamItem.id];
          return (
            <div
              key={teamItem.id}
              className={`arcade-card-sm rounded-2xl px-3 py-2 flex items-center justify-between gap-2 ${teamUi.softBg}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-7 h-7 shrink-0 rounded-lg border-2 border-[#1E1B4B] flex items-center justify-center font-display font-bold text-xs ${teamUi.badge}`}
                >
                  {teamItem.id}
                </span>
                <span className="font-display font-bold text-sm sm:text-base truncate text-[#1E1B4B]">
                  {teamItem.name}
                </span>
              </div>
              <span className="font-display font-bold text-base sm:text-xl text-[#1E1B4B] shrink-0">
                {summary.totalPoints}
                <span className="text-[10px] font-extrabold text-slate-500 ml-1">
                  pts
                </span>
              </span>
            </div>
          );
        })}
      </div>

      {!revealed ? (
        <div className="flex-1 flex items-center justify-center py-4">
          <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-lg w-full text-center space-y-5 animate-pop-in">
            <div
              className={`w-20 h-20 mx-auto rounded-3xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center animate-float-slow ${ui.solidBg}`}
            >
              <Hand className="w-10 h-10 text-white" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider text-indigo-950">
                <ShieldCheck className="w-3.5 h-3.5" />
                Pantalla de privacidad
              </div>
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-[#1E1B4B] text-xs font-extrabold uppercase tracking-wider ${ui.badge}`}
              >
                <Swords className="w-3.5 h-3.5" />
                {team.name}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
                Pasa el dispositivo a {turn.playerName}
              </h2>
              <p className="text-sm font-bold text-slate-600">
                Es el turno de <strong>{team.name}</strong> ({otherTeam.name}{' '}
                espera su turno). Solo {turn.playerName} debe mirar las palabras
                que aparecerán en la siguiente pantalla.
              </p>
            </div>

            <button
              type="button"
              autoFocus
              onClick={() => {
                soundFX.playOptionSelect();
                setRevealed(true);
              }}
              className="arcade-btn w-full min-h-[52px] py-3.5 px-5 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Eye className="w-5 h-5" />
              Soy {turn.playerName}, ver palabras
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center py-2">
          <div className="arcade-card rounded-3xl p-5 sm:p-8 max-w-2xl w-full space-y-5 animate-pop-in">
            <div className="text-center space-y-1.5">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-[#1E1B4B] text-xs font-extrabold uppercase tracking-wider ${ui.badge}`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Turno de {turn.playerName} · {team.name}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
                Elige una palabra para dibujar
              </h2>
              <p className="text-sm font-bold text-slate-600">
                Solo {turn.playerName} debe ver esta pantalla. Al elegir, la
                palabra quedará oculta para que su equipo adivine en voz alta.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {choices.map((entry) => {
                const isEasy = entry.difficulty === 'easy';
                return (
                  <button
                    key={entry.normalized}
                    type="button"
                    onClick={() => onPick(entry)}
                    className={`arcade-btn rounded-3xl p-5 text-left flex flex-col justify-between gap-4 cursor-pointer ${
                      isEasy
                        ? 'bg-gradient-to-b from-emerald-50 to-white'
                        : 'bg-gradient-to-b from-amber-50 to-white'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`px-3 py-1 rounded-full border-2 border-[#1E1B4B] font-display font-bold text-xs uppercase ${
                          isEasy
                            ? 'bg-[#06D6A0] text-[#1E1B4B]'
                            : 'bg-[#8338EC] text-white'
                        }`}
                      >
                        {isEasy ? 'Fácil' : 'Difícil'}
                      </span>
                      <span className="inline-flex items-center gap-1 font-display font-bold text-base text-amber-600">
                        <Star className="w-4 h-4 fill-amber-400 text-[#1E1B4B]" />
                        +{entry.points} pts
                      </span>
                    </div>

                    <div className="py-2 text-center">
                      <div className="font-display text-3xl sm:text-4xl font-bold tracking-wide text-[#1E1B4B]">
                        {entry.word}
                      </div>
                      <div className="text-xs font-extrabold text-slate-500 mt-1 uppercase tracking-wider">
                        {entry.category} · {entry.normalized.length} letras
                      </div>
                    </div>

                    <div className="w-full py-2 rounded-xl bg-[#1E1B4B] text-white font-display font-bold text-center text-sm">
                      Dibujar esta palabra
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                disabled={rerollUsed}
                onClick={() => {
                  if (!rerollUsed) onReroll();
                }}
                className="arcade-btn min-h-[44px] px-5 py-2.5 rounded-2xl bg-indigo-100 text-[#1E1B4B] font-bold text-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
              >
                <RefreshCw className="w-4 h-4" />
                {rerollUsed
                  ? 'Cambio de palabras usado'
                  : 'Cambiar palabras (1 por turno)'}
              </button>
              <p className="text-center text-[11px] font-bold text-slate-400">
                Puedes cambiar las 2 palabras una sola vez antes de elegir en
                este turno.
              </p>
            </div>

            <p className="text-center text-[11px] font-bold text-slate-400">
              Puntuación base: Fácil 100 pts · Difícil 200 pts · Bonus por
              velocidad hasta +100 pts · Bonus por detalle hasta +80 pts
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
