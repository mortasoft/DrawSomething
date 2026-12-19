import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  Hand,
  Maximize2,
  Minimize2,
  PartyPopper,
  Pause,
  Sparkles,
  Star,
  Swords,
  Trophy,
  Tv,
  WifiOff,
} from 'lucide-react';
import { StrokeOperation } from '@drawsomething/shared';
import { emitWithAck, socket } from '../socket';
import {
  TEAM_UI,
  TeamBattleConfig,
  TeamBattleTurn,
  summarizeTeamBattle,
} from '../utils/teamBattle';
import type { TeamBattleBroadcastSnapshot } from '../utils/teamBattleBroadcast';
import { DrawingCanvas } from './DrawingCanvas';
import { WordRevealTiles } from './WordRevealTiles';
import { CelebrationConfetti } from './CelebrationConfetti';

interface TeamBattleWatchPageProps {
  code: string;
  tvMode?: boolean;
  onExit: () => void;
}

type WatchStatus = 'connecting' | 'watching' | 'error' | 'ended';

function roundLabelFor(turn: TeamBattleTurn, config: TeamBattleConfig) {
  return turn.round > config.totalRounds
    ? `Muerte súbita · Desempate ${turn.round - config.totalRounds}`
    : `Ronda ${turn.round}/${config.totalRounds}`;
}

const TeamScoreStrip: React.FC<{
  config: TeamBattleConfig;
  summaries: ReturnType<typeof summarizeTeamBattle>;
}> = ({ config, summaries }) => (
  <div className="grid grid-cols-2 gap-2 sm:gap-3">
    {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
      const ui = TEAM_UI[teamItem.id];
      const summary = summaries[teamItem.id];
      return (
        <div
          key={teamItem.id}
          className={`arcade-card-sm rounded-2xl px-3 py-2 flex items-center justify-between gap-2 ${ui.softBg}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`w-7 h-7 shrink-0 rounded-lg border-2 border-[#1E1B4B] flex items-center justify-center font-display font-bold text-xs ${ui.badge}`}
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
);

const TeamScoreCards: React.FC<{
  config: TeamBattleConfig;
  summaries: ReturnType<typeof summarizeTeamBattle>;
}> = ({ config, summaries }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 w-full">
    {([config.teams[0], config.teams[1]] as const).map((teamItem) => {
      const ui = TEAM_UI[teamItem.id];
      const summary = summaries[teamItem.id];
      return (
        <div
          key={teamItem.id}
          className={`arcade-card rounded-3xl p-4 sm:p-5 space-y-3 ${ui.softBg}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-9 h-9 shrink-0 rounded-xl border-[3px] border-[#1E1B4B] flex items-center justify-center font-display font-bold text-sm shadow-[0_2px_0_#1E1B4B] ${ui.badge}`}
              >
                {teamItem.id}
              </span>
              <div className="min-w-0">
                <div className="font-display font-bold text-base sm:text-lg text-[#1E1B4B] truncate">
                  {teamItem.name}
                </div>
                <div className="text-[11px] font-extrabold text-slate-500">
                  {summary.correct}/{summary.draws} aciertos
                  {summary.detailBonusTotal > 0
                    ? ` · 🎨 +${summary.detailBonusTotal} detalle`
                    : ''}
                </div>
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="font-display font-bold text-2xl sm:text-3xl leading-none text-[#1E1B4B]">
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
                <span className="truncate font-bold text-sm text-[#1E1B4B]">
                  {player.name}
                </span>
                <span className="font-display font-bold text-sm text-[#1E1B4B] shrink-0">
                  {player.points} pts
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    })}
  </div>
);

export const TeamBattleWatchPage: React.FC<TeamBattleWatchPageProps> = ({
  code,
  tvMode = false,
  onExit,
}) => {
  const [snapshot, setSnapshot] = useState<TeamBattleBroadcastSnapshot | null>(
    null
  );
  const [liveStroke, setLiveStroke] = useState<StrokeOperation | null>(null);
  const [status, setStatus] = useState<WatchStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(
    () => Boolean(document.fullscreenElement)
  );
  const [now, setNow] = useState(() => Date.now());
  const lastTurnRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    setStatus('connecting');
    setErrorMessage(null);

    const watch = async () => {
      if (!socket.connected) return;
      const res = await emitWithAck('teambattle:watch', { code }, 5000);
      if (!active) return;
      if (res.ok) {
        setStatus((prev) => (prev === 'ended' ? prev : 'watching'));
      } else {
        setStatus('error');
        setErrorMessage(
          res.error ?? 'No se pudo conectar a la transmisión.'
        );
      }
    };

    const onState = (next: TeamBattleBroadcastSnapshot) => {
      if (!active || !next) return;
      setSnapshot(next);
      setStatus((prev) => (prev === 'ended' ? prev : 'watching'));
      setErrorMessage(null);
      const nextTurnIndex = next.turn?.index ?? null;
      if (next.phase !== 'drawing' || lastTurnRef.current !== nextTurnIndex) {
        setLiveStroke(null);
      }
      lastTurnRef.current = nextTurnIndex;
    };
    const onLive = (payload: { stroke?: StrokeOperation | null }) => {
      if (!active) return;
      setLiveStroke(payload?.stroke ?? null);
    };
    const onEnded = () => {
      if (!active) return;
      setStatus('ended');
      setLiveStroke(null);
    };
    const onConnect = () => {
      if (!active) return;
      void watch();
    };
    const onDisconnect = () => {
      if (!active) return;
      setStatus('connecting');
    };

    socket.on('teambattle:state', onState);
    socket.on('teambattle:live', onLive);
    socket.on('teambattle:ended', onEnded);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    if (socket.connected) {
      void watch();
    } else {
      socket.connect();
    }

    return () => {
      active = false;
      socket.off('teambattle:state', onState);
      socket.off('teambattle:live', onLive);
      socket.off('teambattle:ended', onEnded);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      if (socket.connected) {
        socket.emit('teambattle:unwatch', { code });
      }
    };
  }, [code, retryTick]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen API restrictions
    }
  };

  const phase = snapshot?.phase;
  useEffect(() => {
    if (phase !== 'drawing') return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [phase]);

  const config = snapshot?.config ?? null;
  const summaries = useMemo(
    () => (config ? summarizeTeamBattle(config, snapshot?.results ?? []) : null),
    [config, snapshot?.results]
  );
  const turn = snapshot?.turn ?? null;

  const renderBody = () => {
    if (status === 'error') {
      return (
        <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-lg w-full mx-auto text-center space-y-4 animate-pop-in">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <WifiOff className="w-8 h-8 text-rose-700" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
            No se pudo ver la transmisión
          </h2>
          <p className="text-sm font-bold text-slate-600">
            {errorMessage ??
              'Verifica que el dispositivo anfitrión siga transmitiendo y que el código sea correcto.'}
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            <button
              type="button"
              onClick={() => setRetryTick((v) => v + 1)}
              className="arcade-btn min-h-[48px] px-5 py-3 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-sm cursor-pointer"
            >
              Reintentar conexión
            </button>
            <button
              type="button"
              onClick={onExit}
              className="arcade-btn min-h-[48px] px-5 py-3 rounded-2xl bg-white text-[#1E1B4B] font-display font-bold text-sm cursor-pointer"
            >
              Volver al inicio
            </button>
          </div>
        </div>
      );
    }

    if (status === 'ended') {
      return (
        <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-lg w-full mx-auto text-center space-y-4 animate-pop-in">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-indigo-100 border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <Tv className="w-8 h-8 text-indigo-700" />
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
            Transmisión finalizada
          </h2>
          <p className="text-sm font-bold text-slate-600">
            El dispositivo anfitrión cerró la batalla o se desconectó.
          </p>
          <button
            type="button"
            onClick={onExit}
            className="arcade-btn min-h-[48px] px-5 py-3 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-sm cursor-pointer"
          >
            Volver al inicio
          </button>
        </div>
      );
    }

    if (status === 'connecting' || !snapshot) {
      return (
        <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-lg w-full mx-auto text-center space-y-4 animate-pop-in">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <Eye className="w-8 h-8 text-[#1E1B4B]" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
              {status === 'connecting'
                ? 'Conectando a la transmisión...'
                : 'Esperando el estado de la batalla...'}
            </h2>
            <p className="text-sm font-bold text-slate-600">
              Código de transmisión: <strong>{code}</strong>
            </p>
          </div>
        </div>
      );
    }

    if (snapshot.phase === 'setup') {
      return (
        <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-lg w-full mx-auto text-center space-y-4 animate-pop-in">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            <Swords className="w-8 h-8 text-[#1E1B4B]" />
          </div>
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider text-indigo-950">
              <Tv className="w-3.5 h-3.5" />
              Conectado
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
              La batalla está por comenzar
            </h2>
            <p className="text-sm font-bold text-slate-600">
              El dispositivo anfitrión está configurando los equipos y ajustes
              de la partida.
            </p>
          </div>
        </div>
      );
    }

    if (!config || !summaries || !turn) {
      return (
        <div className="arcade-card rounded-3xl p-6 max-w-lg w-full mx-auto text-center text-sm font-bold text-slate-600">
          Esperando datos de la batalla...
        </div>
      );
    }

    const team = config.teams.find((t) => t.id === turn.teamId)!;
    const ui = TEAM_UI[turn.teamId];

    if (snapshot.phase === 'word_pick') {
      return (
        <div className="flex flex-col gap-3 sm:gap-4 w-full">
          <TeamScoreStrip config={config} summaries={summaries} />
          <div className="arcade-card rounded-3xl p-6 sm:p-10 max-w-xl w-full mx-auto text-center space-y-4 animate-pop-in">
            <div
              className={`w-16 h-16 mx-auto rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center ${ui.solidBg}`}
            >
              <Hand className="w-8 h-8 text-white" />
            </div>
            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                {roundLabelFor(turn, config)} · Dibujo {snapshot.turnNumber}/
                {snapshot.totalTurns}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
                {team.name}: {turn.playerName} está eligiendo palabra
              </h2>
              <p className="text-sm font-bold text-slate-600">
                Las opciones están ocultas para no dar pistas al equipo
                contrario.
              </p>
            </div>
          </div>
        </div>
      );
    }

    if (snapshot.phase === 'drawing') {
      const drawing = snapshot.drawing;
      const durationMs = drawing?.durationMs || config.turnDurationSec * 1000;
      const remainingMs = drawing
        ? drawing.paused
          ? drawing.remainingMs
          : drawing.endsAt
            ? Math.max(0, drawing.endsAt - now)
            : drawing.remainingMs
        : durationMs;
      const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
      const minutes = Math.floor(remainingSec / 60);
      const seconds = remainingSec % 60;
      const timerLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
      const pct = Math.max(0, Math.min(100, (remainingMs / durationMs) * 100));
      const lowTime = remainingMs <= 10000 && remainingMs > 0;
      const barColor =
        pct > 50
          ? 'bg-[#06D6A0]'
          : pct > 20
            ? 'bg-[#FFBE0B]'
            : 'bg-[#FF4D6D]';

      return (
        <div className="flex flex-col gap-3 sm:gap-4 w-full items-center">
          <TeamScoreStrip config={config} summaries={summaries} />

          <div className="arcade-card rounded-3xl p-3 sm:p-4 bg-white w-full max-w-[920px] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border-2 border-[#1E1B4B] font-display font-bold text-xs sm:text-sm uppercase shrink-0 ${ui.badge}`}
                >
                  <Swords className="w-3.5 h-3.5" />
                  {team.name}
                </span>
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 leading-tight">
                    {roundLabelFor(turn, config)} · Dibujo {snapshot.turnNumber}/
                    {snapshot.totalTurns}
                  </div>
                  <div className="font-display text-lg sm:text-2xl font-bold text-[#1E1B4B] leading-tight truncate">
                    Dibuja: {turn.playerName}
                  </div>
                </div>
              </div>

              <div
                className={`flex items-center gap-2 px-3 py-2 rounded-2xl border-2 border-[#1E1B4B] ${
                  lowTime ? 'bg-rose-50' : 'bg-indigo-50/70'
                }`}
              >
                <Clock className="w-4 h-4" />
                <div className="flex flex-col gap-1 w-24 sm:w-32">
                  <div className="flex items-center justify-between text-xs font-extrabold">
                    <span>Tiempo</span>
                    <span
                      className={
                        lowTime
                          ? 'text-[#FF4D6D] animate-pulse'
                          : 'text-[#1E1B4B]'
                      }
                    >
                      {timerLabel}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white border-2 border-[#1E1B4B] overflow-hidden">
                    <div
                      className={`h-full transition-all duration-150 ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t-2 border-indigo-100">
              {snapshot.wordInfo && (
                <>
                  <span className="px-2.5 py-1 rounded-full bg-indigo-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-indigo-950">
                    Categoría: {snapshot.wordInfo.category}
                  </span>
                  <span className="px-2.5 py-1 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
                    {snapshot.wordInfo.length} letras
                  </span>
                </>
              )}
              <span className="text-[11px] font-bold text-slate-500">
                La palabra está oculta hasta el resultado
              </span>
            </div>
          </div>

          <div className="relative w-full max-w-[880px] mx-auto">
            <DrawingCanvas
              roundKey={`watch-${turn.index}`}
              isDrawer={false}
              localOnly
              tool="pencil"
              color="#111827"
              size={4}
              operations={drawing?.operations ?? []}
              externalLiveOperation={liveStroke}
              onStrokeCommit={() => {}}
              onFill={() => {}}
            />
            {drawing?.paused && (
              <div className="absolute inset-0 z-20 rounded-2xl sm:rounded-3xl bg-[#1E1B4B] flex items-center justify-center p-4 text-center">
                <div className="arcade-card rounded-3xl p-5 max-w-sm w-full bg-white space-y-2">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center">
                    <Pause className="w-6 h-6 text-[#1E1B4B]" />
                  </div>
                  <div className="font-display text-xl font-bold text-[#1E1B4B]">
                    Partida en pausa
                  </div>
                  <p className="text-xs font-bold text-slate-600">
                    El dibujo y el tiempo están ocultos mientras el dispositivo
                    anfitrión está en pausa.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }

    if (snapshot.phase === 'result') {
      const result = snapshot.lastResult;
      if (!result) {
        return (
          <div className="arcade-card rounded-3xl p-6 max-w-lg w-full mx-auto text-center text-sm font-bold text-slate-600">
            Esperando resultado del dibujo...
          </div>
        );
      }
      const resultTeam = config.teams.find((t) => t.id === result.teamId)!;
      const resultUi = TEAM_UI[result.teamId];
      return (
        <div className="flex flex-col gap-3 sm:gap-4 w-full items-center">
          {result.guessed && (
            <CelebrationConfetti key={result.turnIndex} count={44} />
          )}
          <div className="arcade-card rounded-3xl p-5 sm:p-7 bg-white text-center space-y-4 w-full max-w-3xl">
            <div className="space-y-2">
              <div
                className={`w-16 h-16 mx-auto rounded-2xl border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center ${
                  result.guessed
                    ? 'bg-[#06D6A0]'
                    : result.gaveUp
                      ? 'bg-amber-300'
                      : 'bg-[#FF4D6D] text-white'
                }`}
              >
                {result.guessed ? (
                  <PartyPopper className="w-8 h-8 text-[#1E1B4B]" />
                ) : result.gaveUp ? (
                  <Flag className="w-8 h-8 text-[#1E1B4B]" />
                ) : (
                  <Clock className="w-8 h-8" />
                )}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#1E1B4B]">
                {result.guessed
                  ? '¡Palabra Adivinada!'
                  : result.gaveUp
                    ? 'Se Rindieron'
                    : '¡Tiempo Agotado!'}
              </h2>
              <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm font-extrabold text-slate-600">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border-2 border-[#1E1B4B] ${resultUi.badge}`}
                >
                  <Swords className="w-3.5 h-3.5" />
                  {resultTeam.name}
                </span>
                <span>
                  Dibujó{' '}
                  <strong className="text-[#1E1B4B]">{result.playerName}</strong>
                </span>
                <span>
                  · {roundLabelFor(turn, config)}
                </span>
              </div>
            </div>

            <div className="p-3 sm:p-4 rounded-2xl bg-amber-50 border-[3px] border-[#1E1B4B] space-y-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                La palabra era ({result.category})
              </div>
              <WordRevealTiles word={result.word} />
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase">
                <Star className="w-3 h-3 fill-amber-400 text-[#1E1B4B]" />
                {result.difficulty === 'easy' ? 'Fácil' : 'Difícil'}
              </div>
            </div>

            {result.guessed ? (
              <div className="space-y-2 text-sm font-bold bg-indigo-50/80 p-4 rounded-2xl border-2 border-[#1E1B4B] max-w-xl mx-auto">
                <div className="flex justify-between gap-2">
                  <span>Base de la palabra</span>
                  <span className="font-display font-bold">
                    +{result.basePoints}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Bonus por velocidad</span>
                  <span className="font-display font-bold">
                    +{result.speedBonus}
                  </span>
                </div>
                {result.detailMetrics && result.detailBonus > 0 && (
                  <div className="flex justify-between gap-2">
                    <span>
                      🎨 Bonus por detalle ({result.detailMetrics.colorsUsed}{' '}
                      colores · {result.detailMetrics.strokeCount} trazos ·{' '}
                      {result.detailMetrics.fillCount} rellenos)
                    </span>
                    <span className="font-display font-bold text-emerald-700">
                      +{result.detailBonus}
                    </span>
                  </div>
                )}
                <div className="border-t-2 border-indigo-200 pt-2 mt-2 flex justify-between gap-2 items-center text-base">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Total para {resultTeam.name}
                  </span>
                  <span
                    className={`font-display font-bold text-xl ${resultUi.accentText}`}
                  >
                    +{result.points} pts
                  </span>
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-2xl bg-slate-100 border-2 border-[#1E1B4B] text-sm font-extrabold text-slate-600 max-w-xl mx-auto">
                {result.gaveUp
                  ? 'Se rindieron antes de terminar el tiempo.'
                  : 'El tiempo se agotó sin acertar.'}{' '}
                0 puntos para {resultTeam.name}.
              </div>
            )}
          </div>

          <TeamScoreCards config={config} summaries={summaries} />

          <div className="arcade-card rounded-3xl p-4 bg-white w-full max-w-3xl flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                {snapshot.nextTurn ? 'Próximo turno' : 'Esperando al anfitrión'}
              </div>
              {snapshot.nextTurn ? (
                <div className="font-display text-lg sm:text-xl font-bold text-[#1E1B4B]">
                  {
                    config.teams.find((t) => t.id === snapshot.nextTurn!.teamId)
                      ?.name
                  }{' '}
                  · Dibuja {snapshot.nextTurn.playerName}
                </div>
              ) : (
                <div className="font-display text-lg sm:text-xl font-bold text-[#1E1B4B]">
                  Esperando el siguiente paso de la batalla...
                </div>
              )}
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-indigo-50 border-2 border-[#1E1B4B] text-xs font-extrabold text-indigo-950">
              <span className="w-2 h-2 rounded-full bg-[#06D6A0] animate-pulse" />
              El anfitrión controla el avance
            </div>
          </div>
        </div>
      );
    }

    // game_over
    const scoreA = summaries.A.totalPoints;
    const scoreB = summaries.B.totalPoints;
    const winnerId: 'A' | 'B' | null =
      scoreA > scoreB ? 'A' : scoreB > scoreA ? 'B' : null;
    const winnerTeam =
      winnerId !== null ? config.teams.find((t) => t.id === winnerId)! : null;
    return (
      <div className="flex flex-col gap-3 sm:gap-4 w-full items-center">
        <CelebrationConfetti count={56} />
        <div className="arcade-card rounded-3xl p-6 sm:p-8 bg-white text-center space-y-3 w-full max-w-3xl animate-pop-in">
          <div className="w-20 h-20 mx-auto rounded-3xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_4px_0_#1E1B4B] flex items-center justify-center">
            {winnerTeam ? (
              <Trophy className="w-10 h-10 text-[#1E1B4B]" />
            ) : (
              <Sparkles className="w-10 h-10 text-[#1E1B4B]" />
            )}
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase tracking-wider text-indigo-950">
            {config.totalRounds} rondas · {snapshot.results.length} dibujos
          </div>
          <h1 className="font-display text-3xl sm:text-5xl font-bold text-[#1E1B4B]">
            {winnerTeam ? `¡Ganó ${winnerTeam.name}!` : '¡Empate!'}
          </h1>
          <p className="text-sm sm:text-base font-extrabold text-slate-600">
            {summaries.A.name} <strong>{scoreA}</strong> —{' '}
            <strong>{scoreB}</strong> {summaries.B.name}
          </p>
          <div className="text-xs font-extrabold text-slate-500">
            {status === 'watching'
              ? 'La transmisión sigue activa por si inician una revancha.'
              : 'Transmisión finalizada.'}
          </div>
        </div>

        <TeamScoreCards config={config} summaries={summaries} />

        <div className="arcade-card rounded-3xl p-4 sm:p-5 bg-white w-full max-w-3xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#1E1B4B]">
              Resumen de dibujos
            </h2>
            <span className="text-xs font-extrabold text-slate-500">
              {snapshot.results.length} dibujo
              {snapshot.results.length === 1 ? '' : 's'}
            </span>
          </div>
          <div className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
            {snapshot.results.map((result) => {
              const resultUi = TEAM_UI[result.teamId];
              return (
                <div
                  key={result.turnIndex}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-[#1E1B4B] bg-slate-50 text-xs sm:text-sm font-bold"
                >
                  <span className="w-8 shrink-0 text-[10px] font-extrabold text-slate-500">
                    R{result.round}
                  </span>
                  <span
                    className={`w-6 h-6 shrink-0 rounded-md border-2 border-[#1E1B4B] flex items-center justify-center font-display font-bold text-[10px] ${resultUi.badge}`}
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
                      result.guessed ? 'text-emerald-600' : 'text-slate-500'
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
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className={`min-h-[100dvh] w-full mx-auto p-3 sm:p-6 flex flex-col gap-3 sm:gap-4 ${
        tvMode ? 'max-w-[1360px]' : 'max-w-5xl'
      }`}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] text-xs font-extrabold uppercase tracking-wider text-[#1E1B4B]">
            <Tv className="w-3.5 h-3.5" />
            {tvMode ? 'Modo TV' : 'Espectador'}
          </span>
          <span className="px-3 py-1.5 rounded-full bg-white border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
            Código {code}
          </span>
          {status === 'watching' && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-rose-100 border-2 border-[#1E1B4B] text-[11px] font-extrabold uppercase text-rose-800">
              <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
              En vivo
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={
              isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'
            }
            className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
            <span className="hidden sm:inline">
              {isFullscreen ? 'Salir' : 'Pantalla completa'}
            </span>
          </button>
          <button
            type="button"
            onClick={onExit}
            className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Salir
          </button>
        </div>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center gap-3 sm:gap-4">
        {renderBody()}
      </div>
    </div>
  );
};
