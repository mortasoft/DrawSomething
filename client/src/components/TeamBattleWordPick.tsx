import React, { useState } from 'react';
import {
  Eye,
  Hand,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Swords,
} from 'lucide-react';
import { WordEntry } from '@drawsomething/shared';
import { WordChoiceCard } from './WordChoiceCard';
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
    <div className="min-h-[100dvh] w-full max-w-5xl mx-auto p-3 short:p-2 roomy:p-6 flex flex-col gap-3 short:gap-2 roomy:gap-4">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onExit();
          }}
          className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-ink font-display font-bold text-sm flex items-center gap-1.5 cursor-pointer"
        >
          Salir
        </button>
        <div className="flex flex-wrap items-center gap-2 justify-end">
          {isTiebreak && (
            <span className="px-3 py-1.5 rounded-full bg-grape text-white border-2 border-ink text-xs font-extrabold">
              ⚡ Desempate
            </span>
          )}
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-ink text-xs font-extrabold text-ink">
            {roundLabel} · Dibujo {turnNumber}/{totalTurns}
          </span>
          {broadcastButton}
          {audioControls}
        </div>
      </div>

      {/* Compact score strip */}
      <div className="grid short:hidden grid-cols-2 gap-2 roomy:gap-3">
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
                  className={`w-7 h-7 shrink-0 rounded-lg border-2 border-ink flex items-center justify-center font-display font-bold text-xs ${teamUi.badge}`}
                >
                  {teamItem.id}
                </span>
                <span className="font-display font-bold text-sm roomy:text-base truncate text-ink">
                  {teamItem.name}
                </span>
              </div>
              <span className="font-display font-bold text-base roomy:text-xl text-ink shrink-0">
                {summary.totalPoints}
                <span className="text-xs font-extrabold text-slate-600 ml-1">
                  pts
                </span>
              </span>
            </div>
          );
        })}
      </div>

      {!revealed ? (
        <div className="flex-1 flex items-center justify-center roomy:py-4">
          <div className="arcade-card rounded-3xl p-5 short:p-4 roomy:p-10 max-w-lg w-full text-center space-y-5 short:space-y-3 animate-pop-in">
            <div
              className={`[@media(height<30rem)]:hidden w-20 h-20 short:w-14 short:h-14 short:rounded-2xl mx-auto rounded-3xl border-[3px] border-ink shadow-hard-4 flex items-center justify-center animate-float-slow ${ui.solidBg}`}
            >
              <Hand className="w-10 h-10 short:w-7 short:h-7 text-white" />
            </div>

            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-ink text-xs font-extrabold uppercase tracking-wider text-indigo-950">
                <ShieldCheck className="w-3.5 h-3.5" />
                Pantalla de privacidad
              </div>
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-ink text-xs font-extrabold uppercase tracking-wider ${ui.badge}`}
              >
                <Swords className="w-3.5 h-3.5" />
                {team.name}
              </div>
              <h2 className="font-display text-2xl roomy:text-3xl font-bold text-ink">
                Pasa el dispositivo a {turn.playerName}
              </h2>
              <p className="text-sm short:text-xs font-bold text-slate-600">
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
              className="arcade-btn w-full min-h-[52px] py-3.5 px-5 rounded-2xl bg-sun text-ink font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Eye className="w-5 h-5" />
              Soy {turn.playerName}, ver palabras
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center roomy:py-2">
          <div className="arcade-card rounded-3xl p-4 short:p-2.5 roomy:p-8 max-w-2xl w-full space-y-3 short:space-y-2 roomy:space-y-5 animate-pop-in">
            <div className="text-center space-y-1.5">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border-2 border-ink text-xs font-extrabold uppercase tracking-wider ${ui.badge}`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Turno de {turn.playerName} · {team.name}
              </div>
              <h2 className="font-display text-xl roomy:text-3xl font-bold text-ink">
                Elige una palabra para dibujar
              </h2>
              <p className="hidden roomy:block text-sm font-bold text-slate-600">
                Solo {turn.playerName} debe ver esta pantalla. Al elegir, la
                palabra quedará oculta para que su equipo adivine en voz alta.
              </p>
            </div>

            <div className="word-choices grid grid-cols-1 sm:grid-cols-2 gap-3 short:gap-2 roomy:gap-4">
              {choices.map((entry) => (
                <WordChoiceCard
                  key={entry.normalized}
                  entry={entry}
                  onPick={() => onPick(entry)}
                />
              ))}
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <button
                type="button"
                disabled={rerollUsed}
                onClick={() => {
                  if (!rerollUsed) onReroll();
                }}
                className="arcade-btn min-h-[44px] px-5 py-2.5 rounded-2xl bg-indigo-100 text-ink font-bold text-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-55"
              >
                <RefreshCw className="w-4 h-4" />
                {rerollUsed
                  ? 'Cambio de palabras usado'
                  : 'Cambiar palabras (1 por turno)'}
              </button>
              <p className="hidden roomy:block text-center text-xs font-bold text-slate-500">
                Puedes cambiar las 2 palabras una sola vez antes de elegir en
                este turno.
              </p>
            </div>

            <p className="hidden roomy:block text-center text-xs font-bold text-slate-500">
              Puntuación base: Fácil 100 pts · Difícil 200 pts · Bonus por
              velocidad hasta +100 pts · Bonus por detalle hasta +80 pts
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
