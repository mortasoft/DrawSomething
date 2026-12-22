import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Crown,
  Film,
  Flag,
  RotateCcw,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { soundFX } from '../utils/sound';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleTurnResult,
  TeamId,
  summarizeTeamBattle,
} from '../utils/teamBattle';
import { CelebrationConfetti } from './CelebrationConfetti';
import { TimelapsePlayer } from './TimelapsePlayer';

interface TeamBattleFinalProps {
  config: TeamBattleConfig;
  results: TeamBattleTurnResult[];
  onRematch: () => void;
  onChangeTeams: () => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
  broadcastButton?: React.ReactNode;
}

export const TeamBattleFinal: React.FC<TeamBattleFinalProps> = ({
  config,
  results,
  onRematch,
  onChangeTeams,
  onExit,
  audioControls,
  broadcastButton,
}) => {
  const [selectedResult, setSelectedResult] =
    useState<TeamBattleTurnResult | null>(null);
  const summaries = summarizeTeamBattle(config, results);
  const scoreA = summaries.A.totalPoints;
  const scoreB = summaries.B.totalPoints;
  const winnerId: TeamId | null =
    scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : null;
  const winnerTeam =
    winnerId !== null
      ? config.teams.find((team) => team.id === winnerId)!
      : null;
  const playedRounds = results.reduce(
    (max, result) => Math.max(max, result.round),
    config.totalRounds
  );
  const hadTiebreak = playedRounds > config.totalRounds;

  useEffect(() => {
    if (!selectedResult) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedResult(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedResult]);

  return (
    <div className="min-h-[100dvh] w-full max-w-5xl mx-auto p-3 sm:p-6 flex flex-col gap-3 sm:gap-4 relative">
      <CelebrationConfetti count={56} />
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] text-xs font-extrabold uppercase tracking-wider text-[#1E1B4B]">
          <Trophy className="w-3.5 h-3.5" />
          Resultado final
        </span>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {broadcastButton}
          {audioControls}
          <button
            type="button"
            onClick={() => {
              soundFX.playBack();
              onExit();
            }}
            className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm cursor-pointer"
          >
            Salir
          </button>
        </div>
      </div>

      {/* Winner hero */}
      <div className="arcade-card rounded-3xl p-6 sm:p-8 bg-white text-center space-y-3 animate-pop-in">
        <div className="w-20 h-20 mx-auto rounded-3xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center animate-float-slow">
          {winnerId ? (
            <Trophy className="w-10 h-10 text-[#1E1B4B]" />
          ) : (
            <Sparkles className="w-10 h-10 text-[#1E1B4B]" />
          )}
        </div>
        <div className="space-y-1.5">
          <div className="inline-flex flex-wrap items-center justify-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider text-indigo-950">
              {config.totalRounds} rondas{hadTiebreak ? ' + desempate' : ''} ·{' '}
              {results.length} dibujos
            </span>
            {hadTiebreak && (
              <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#8338EC] text-white border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider">
                ⚡ Definido en muerte súbita
              </span>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#1E1B4B]">
            {winnerTeam ? `¡Ganó ${winnerTeam.name}!` : '¡Empate!'}
          </h1>
          <p className="text-sm sm:text-base font-extrabold text-slate-600">
            {summaries.A.name} <strong>{scoreA}</strong> —{' '}
            <strong>{scoreB}</strong> {summaries.B.name}
          </p>
        </div>
      </div>

      {/* Final team scoreboards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
          const summary = summaries[teamItem.id];
          const teamUi = TEAM_UI[teamItem.id];
          const isWinner = winnerId === teamItem.id;
          return (
            <div
              key={teamItem.id}
              className={`arcade-card rounded-3xl p-4 sm:p-5 space-y-3 ${teamUi.softBg} ${
                isWinner ? 'ring-4 ring-[#FFBE0B] shadow-[0_6px_0_#1E1B4B]' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-10 h-10 shrink-0 rounded-xl border-[3px] border-[#1E1B4B] flex items-center justify-center font-display font-bold text-base shadow-[0_2px_0_#1E1B4B] ${teamUi.badge}`}
                  >
                    {teamItem.id}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-display font-bold text-lg sm:text-xl text-[#1E1B4B] truncate">
                        {teamItem.name}
                      </span>
                      {isWinner && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] text-[10px] font-extrabold uppercase">
                          <Crown className="w-3 h-3" />
                          Ganador
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-extrabold text-slate-500">
                      {summary.correct}/{summary.draws} aciertos
                      {summary.detailBonusTotal > 0
                        ? ` · 🎨 +${summary.detailBonusTotal} por detalle`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-display font-bold text-3xl sm:text-4xl leading-none text-[#1E1B4B]">
                    {summary.totalPoints}
                  </div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    puntos
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {summary.players.map((player) => (
                  <div
                    key={player.index}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border-2 border-[#1E1B4B]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-6 h-6 shrink-0 rounded-md border-2 border-[#1E1B4B] flex items-center justify-center text-[11px] font-extrabold ${teamUi.softBg} ${teamUi.accentText}`}
                      >
                        {player.index + 1}
                      </span>
                      <span className="truncate font-bold text-sm text-[#1E1B4B]">
                        {player.name}
                      </span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-extrabold text-slate-500">
                        {player.correct}/{player.draws}
                      </span>
                      <span className="font-display font-bold text-sm text-[#1E1B4B]">
                        {player.points} pts
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Drawings summary */}
      <div className="arcade-card rounded-3xl p-4 sm:p-5 bg-white space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg sm:text-xl font-bold text-[#1E1B4B]">
            Resumen de dibujos
          </h2>
          <span className="text-xs font-extrabold text-slate-500">
            {results.length} dibujo{results.length === 1 ? '' : 's'}
          </span>
        </div>
        <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
          {results.map((result) => {
            const teamUi = TEAM_UI[result.teamId];
            return (
              <div
                key={result.turnIndex}
                className="flex items-center gap-2 px-2.5 sm:px-3 py-2 rounded-xl border-2 border-[#1E1B4B] bg-slate-50 text-xs sm:text-sm font-bold"
              >
                <span className="w-8 shrink-0 text-[10px] font-extrabold text-slate-500">
                  R{result.round}
                </span>
                <span
                  className={`w-6 h-6 shrink-0 rounded-md border-2 border-[#1E1B4B] flex items-center justify-center font-display font-bold text-[10px] ${teamUi.badge}`}
                >
                  {result.teamId}
                </span>
                <span className="min-w-0 flex-1 truncate text-[#1E1B4B]">
                  <span className="font-display font-bold">
                    {result.word}
                  </span>
                  <span className="hidden sm:inline text-slate-500 font-extrabold">
                    {' '}
                    · {result.playerName}
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1 shrink-0 ${
                    result.guessed
                      ? 'text-emerald-600'
                      : 'text-slate-500'
                  }`}
                >
                  {result.guessed ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : result.gaveUp ? (
                    <Flag className="w-4 h-4" />
                  ) : (
                    <Clock className="w-4 h-4" />
                  )}
                  <span>
                    {result.guessed
                      ? `+${result.points}`
                      : result.gaveUp
                        ? 'Rindió'
                        : 'Tiempo'}
                  </span>
                </span>
                {result.operations.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playButtonClick();
                      setSelectedResult(result);
                    }}
                    aria-label={`Ver timelapse del dibujo de ${result.word}`}
                    title="Ver timelapse"
                    className="arcade-btn shrink-0 min-h-[44px] px-2.5 py-1.5 rounded-xl bg-[#FFBE0B] text-[#1E1B4B] font-extrabold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Timelapse</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => {
            soundFX.playConfirm();
            onRematch();
          }}
          className="arcade-btn min-h-[52px] py-3.5 px-4 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-5 h-5" />
          Revancha
        </button>
        <button
          type="button"
          onClick={() => {
            soundFX.playOptionSelect();
            onChangeTeams();
          }}
          className="arcade-btn min-h-[52px] py-3.5 px-4 rounded-2xl bg-white text-[#1E1B4B] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
        >
          <Users className="w-5 h-5" />
          Cambiar equipos
        </button>
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onExit();
          }}
          className="arcade-btn min-h-[52px] py-3.5 px-4 rounded-2xl bg-indigo-100 text-[#1E1B4B] font-display font-bold text-base flex items-center justify-center gap-2 cursor-pointer"
        >
          Salir al inicio
        </button>
      </div>

      {/* Timelapse modal */}
      {selectedResult && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Timelapse de ${selectedResult.word}`}
          className="fixed inset-0 z-50 bg-[#1E1B4B]/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSelectedResult(null)}
        >
          <div
            className="arcade-card rounded-3xl p-5 sm:p-6 max-w-2xl w-full space-y-4 animate-pop-in bg-white relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="Cerrar timelapse"
              onClick={() => {
                soundFX.playBack();
                setSelectedResult(null);
              }}
              className="absolute top-4 right-4 w-11 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-[#1E1B4B] text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="flex flex-wrap items-center gap-2 pr-12">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] font-display font-bold text-xs uppercase">
                <Film className="w-3.5 h-3.5" />
                Timelapse · R{selectedResult.round}
              </span>
              <span className="font-display font-bold text-xl text-[#1E1B4B]">
                {selectedResult.word}
              </span>
              <span className="text-xs font-extrabold text-slate-500">
                ({selectedResult.category}) ·{' '}
                {
                  config.teams.find((team) => team.id === selectedResult.teamId)
                    ?.name
                }{' '}
                · Dibujó: {selectedResult.playerName}
              </span>
            </div>

            <TimelapsePlayer
              operations={selectedResult.operations}
              autoPlay
              loop={false}
              downloadFilename={`dibujaya-equipos-${selectedResult.word.toLowerCase()}.png`}
            />
          </div>
        </div>
      )}
    </div>
  );
};
