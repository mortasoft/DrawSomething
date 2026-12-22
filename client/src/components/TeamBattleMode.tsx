import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Tv, X } from 'lucide-react';
import {
  DrawOperation,
  StrokeOperation,
  ToolType,
  WordEntry,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { musicEngine } from '../utils/music';
import { vibrate } from '../utils/haptics';
import { trackEvent, trackPageView } from '../utils/analytics';
import { emitWithAck, socket } from '../socket';
import type {
  TeamBattleBroadcastSnapshot,
  TeamBattleDrawingBroadcastState,
} from '../utils/teamBattleBroadcast';
import { stripResultForBroadcast } from '../utils/teamBattleBroadcast';
import {
  TeamBattleConfig,
  TeamBattleOutcome,
  TeamBattleTurn,
  TeamBattleTurnResult,
  buildExtraRoundTurns,
  buildTurnSchedule,
  clearTeamBattleMatch,
  computeTeamTurnResult,
  loadTeamBattleMatch,
  sanitizeTeamBattleConfig,
  saveTeamBattleMatch,
  summarizeTeamBattle,
} from '../utils/teamBattle';
import { pickTeamWordChoices } from '../utils/teamBattleWords';
import { AudioControls } from './AudioControls';
import { ShareQrCode } from './ShareQrCode';
import { TeamBattleSetup } from './TeamBattleSetup';
import { TeamBattleWordPick } from './TeamBattleWordPick';
import { TeamBattleDrawStage } from './TeamBattleDrawStage';
import { TeamBattleScoreboard } from './TeamBattleScoreboard';
import { TeamBattleFinal } from './TeamBattleFinal';
import { Presence } from './Presence';

type TeamBattlePhase =
  | 'setup'
  | 'word_pick'
  | 'drawing'
  | 'result'
  | 'game_over';

interface TeamBattleModeProps {
  onExit: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const TeamBattleMode: React.FC<TeamBattleModeProps> = ({
  onExit,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const [initialSaved] = useState(() => loadTeamBattleMatch());
  const [phase, setPhase] = useState<TeamBattlePhase>(
    () => initialSaved?.phase ?? 'setup'
  );
  const [config, setConfig] = useState<TeamBattleConfig | null>(
    () => initialSaved?.config ?? null
  );
  const [turns, setTurns] = useState<TeamBattleTurn[]>(
    () => initialSaved?.turns ?? []
  );
  const [turnIndex, setTurnIndex] = useState<number>(
    () => initialSaved?.turnIndex ?? 0
  );
  const [wordChoices, setWordChoices] = useState<[WordEntry, WordEntry] | null>(
    () => initialSaved?.wordChoices ?? null
  );
  const [wordRerollUsed, setWordRerollUsed] = useState<boolean>(
    () => initialSaved?.wordRerollUsed ?? false
  );
  const [chosenWord, setChosenWord] = useState<WordEntry | null>(
    () => initialSaved?.chosenWord ?? null
  );
  const [results, setResults] = useState<TeamBattleTurnResult[]>(
    () => initialSaved?.results ?? []
  );
  const [lastResult, setLastResult] = useState<TeamBattleTurnResult | null>(
    () => initialSaved?.lastResult ?? null
  );
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const usedWordsRef = useRef<Set<string>>(
    new Set(initialSaved?.usedWords ?? [])
  );

  // Live spectator / TV broadcast state
  const [broadcastCode, setBroadcastCode] = useState<string | null>(null);
  const [broadcastModalOpen, setBroadcastModalOpen] = useState(false);
  const [broadcastLoading, setBroadcastLoading] = useState(false);
  const [broadcastError, setBroadcastError] = useState<string | null>(null);
  const [broadcastViewers, setBroadcastViewers] = useState(0);
  const [copiedBroadcastLink, setCopiedBroadcastLink] = useState<
    'watch' | 'tv' | null
  >(null);
  const [hostDrawState, setHostDrawState] =
    useState<TeamBattleDrawingBroadcastState | null>(null);
  const broadcastCodeRef = useRef<string | null>(null);
  const latestSnapshotRef = useRef<TeamBattleBroadcastSnapshot | null>(null);
  const creatingBroadcastRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingLiveStrokeRef = useRef<StrokeOperation | null>(null);
  const hasPendingLiveStrokeRef = useRef(false);
  const liveStrokeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drawing tools persist across turns
  const [tool, setTool] = useState<ToolType>('pencil');
  const [color, setColor] = useState('#111827');
  const [size, setSize] = useState(8);
  const [stylusOnly, setStylusOnly] = useState(
    () => localStorage.getItem('drawsomething_stylus_only') === '1'
  );
  const [stylusDetected, setStylusDetected] = useState(false);

  const summaries = useMemo(
    () => (config ? summarizeTeamBattle(config, results) : null),
    [config, results]
  );

  // Auto-save active match so an accidental refresh keeps the battle
  useEffect(() => {
    if (phase === 'setup') {
      clearTeamBattleMatch();
      return;
    }
    if (!config) return;
    saveTeamBattleMatch({
      version: 1,
      phase,
      config,
      turns,
      turnIndex,
      wordChoices,
      wordRerollUsed,
      chosenWord,
      results,
      lastResult: phase === 'result' ? lastResult : null,
      usedWords: Array.from(usedWordsRef.current),
      savedAt: Date.now(),
    });
  }, [
    phase,
    config,
    turns,
    turnIndex,
    wordChoices,
    wordRerollUsed,
    chosenWord,
    results,
    lastResult,
  ]);

  // Music reacts to the local mode phases
  useEffect(() => {
    if (phase === 'setup' || phase === 'game_over') {
      musicEngine.setUrgent(false);
      musicEngine.setTrack('menu');
    } else {
      musicEngine.setTrack('game');
    }
  }, [phase]);

  // Track virtual pageviews for Team Battle sub-screens
  useEffect(() => {
    if (phase === 'setup') {
      trackPageView('/team-battle/setup', 'DibujaYa! · Batalla por Equipos');
    } else if (phase === 'game_over') {
      trackPageView(
        '/team-battle/final',
        'DibujaYa! · Batalla por Equipos (Resultados)'
      );
    } else {
      trackPageView(
        '/team-battle/play',
        'DibujaYa! · Batalla por Equipos (En juego)'
      );
    }
  }, [phase]);

  useEffect(() => {
    return () => {
      musicEngine.setUrgent(false);
      musicEngine.setTrack('menu');
    };
  }, []);

  // Escape closes the custom exit confirmation modal
  useEffect(() => {
    if (!exitModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setExitModalOpen(false);
        soundFX.playBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [exitModalOpen]);

  // Broadcast: viewers count + host connection loss
  useEffect(() => {
    const onWatchers = (payload: { code?: string; count?: number }) => {
      if (
        payload?.code &&
        payload.code.toUpperCase() === broadcastCodeRef.current
      ) {
        setBroadcastViewers(Math.max(0, Number(payload.count) || 0));
      }
    };
    const onDisconnect = () => {
      if (!broadcastCodeRef.current) return;
      broadcastCodeRef.current = null;
      setBroadcastCode(null);
      setBroadcastViewers(0);
      setBroadcastError(
        'Se perdió la conexión con el servidor; la transmisión se detuvo.'
      );
      setBroadcastModalOpen(true);
      pendingLiveStrokeRef.current = null;
      hasPendingLiveStrokeRef.current = false;
      if (liveStrokeTimerRef.current) {
        clearTimeout(liveStrokeTimerRef.current);
        liveStrokeTimerRef.current = null;
      }
    };
    socket.on('teambattle:watchers', onWatchers);
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('teambattle:watchers', onWatchers);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  // Broadcast: clean up timers and close session on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (liveStrokeTimerRef.current) clearTimeout(liveStrokeTimerRef.current);
      const code = broadcastCodeRef.current;
      if (code) {
        socket.emit('teambattle:host_live', { code, stroke: null });
        socket.emit('teambattle:host_close', { code });
        broadcastCodeRef.current = null;
      }
    };
  }, []);

  // Broadcast: reset drawing state / live stroke when leaving the drawing phase
  useEffect(() => {
    if (phase === 'drawing') return;
    setHostDrawState(null);
    if (liveStrokeTimerRef.current) {
      clearTimeout(liveStrokeTimerRef.current);
      liveStrokeTimerRef.current = null;
    }
    pendingLiveStrokeRef.current = null;
    hasPendingLiveStrokeRef.current = false;
    const code = broadcastCodeRef.current;
    if (code) {
      socket.emit('teambattle:host_live', { code, stroke: null });
    }
  }, [phase]);

  const audioControls = (
    <AudioControls
      musicEnabled={musicEnabled}
      musicVolume={musicVolume}
      sfxMuted={sfxMuted}
      onToggleMusic={onToggleMusic}
      onChangeMusicVolume={onChangeMusicVolume}
      onToggleSfx={onToggleSfx}
      compact
    />
  );

  // Broadcast: publish a sanitized state snapshot whenever the battle changes.
  // Secret words / word choices are never included while choosing or drawing.
  useEffect(() => {
    if (!broadcastCode) {
      latestSnapshotRef.current = null;
      return;
    }
    const turnNow = turns[turnIndex] ?? null;
    const nextNow = turns[turnIndex + 1] ?? null;
    const snapshot: TeamBattleBroadcastSnapshot = {
      phase,
      config,
      turn: phase === 'setup' ? null : turnNow,
      nextTurn: phase === 'result' ? nextNow : null,
      turnNumber: turnIndex + 1,
      totalTurns: turns.length,
      results: results.map(stripResultForBroadcast),
      lastResult: lastResult ? stripResultForBroadcast(lastResult) : null,
      drawing:
        phase === 'drawing' && hostDrawState
          ? {
              operations: hostDrawState.operations,
              paused: hostDrawState.paused,
              endsAt: hostDrawState.paused ? null : hostDrawState.endsAt,
              remainingMs: hostDrawState.remainingMs,
              durationMs: hostDrawState.durationMs,
            }
          : null,
      wordInfo:
        phase === 'drawing' && chosenWord
          ? {
              category: chosenWord.category,
              length: chosenWord.normalized.length,
            }
          : null,
    };
    latestSnapshotRef.current = snapshot;
    socket.emit('teambattle:host_state', { code: broadcastCode, snapshot });
  }, [
    broadcastCode,
    phase,
    config,
    turns,
    turnIndex,
    results,
    lastResult,
    hostDrawState,
    chosenWord,
  ]);

  const sendLiveStrokeNow = () => {
    const code = broadcastCodeRef.current;
    if (!code || !hasPendingLiveStrokeRef.current) return;
    hasPendingLiveStrokeRef.current = false;
    socket.emit('teambattle:host_live', {
      code,
      stroke: pendingLiveStrokeRef.current,
    });
  };

  const handleLiveStrokeChange = (stroke: StrokeOperation | null) => {
    if (!broadcastCodeRef.current) return;
    pendingLiveStrokeRef.current = stroke;
    hasPendingLiveStrokeRef.current = true;
    if (stroke === null) {
      if (liveStrokeTimerRef.current) {
        clearTimeout(liveStrokeTimerRef.current);
        liveStrokeTimerRef.current = null;
      }
      sendLiveStrokeNow();
      return;
    }
    if (liveStrokeTimerRef.current) return;
    sendLiveStrokeNow();
    liveStrokeTimerRef.current = setTimeout(() => {
      liveStrokeTimerRef.current = null;
      sendLiveStrokeNow();
    }, 40);
  };

  const createBroadcast = async () => {
    if (creatingBroadcastRef.current || broadcastCodeRef.current) return;
    creatingBroadcastRef.current = true;
    setBroadcastLoading(true);
    setBroadcastError(null);
    try {
      if (!socket.connected) {
        await new Promise<void>((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.off('connect', finish);
            resolve();
          };
          const timer = setTimeout(finish, 4000);
          socket.once('connect', finish);
          socket.connect();
        });
      }
      if (!socket.connected) {
        setBroadcastError(
          'No hay conexión con el servidor para crear la transmisión.'
        );
        return;
      }
      const res = await emitWithAck<{ code: string }>('teambattle:create');
      if (!res.ok || !res.data?.code) {
        setBroadcastError(
          res.error ?? 'No se pudo crear la transmisión en vivo.'
        );
        return;
      }
      broadcastCodeRef.current = res.data.code;
      setBroadcastCode(res.data.code);
      setBroadcastViewers(0);
      trackEvent('team_battle_broadcast_start');
    } finally {
      creatingBroadcastRef.current = false;
      setBroadcastLoading(false);
    }
  };

  const handleOpenBroadcast = () => {
    setBroadcastModalOpen(true);
    setCopiedBroadcastLink(null);
    if (!broadcastCodeRef.current) {
      void createBroadcast();
    }
  };

  const stopBroadcast = () => {
    const code = broadcastCodeRef.current;
    if (code) {
      socket.emit('teambattle:host_live', { code, stroke: null });
      socket.emit('teambattle:host_close', { code });
      broadcastCodeRef.current = null;
    }
    pendingLiveStrokeRef.current = null;
    hasPendingLiveStrokeRef.current = false;
    if (liveStrokeTimerRef.current) {
      clearTimeout(liveStrokeTimerRef.current);
      liveStrokeTimerRef.current = null;
    }
    setBroadcastCode(null);
    setBroadcastViewers(0);
    setBroadcastError(null);
    setBroadcastModalOpen(false);
  };

  const copyBroadcastLink = async (kind: 'watch' | 'tv') => {
    if (!broadcastCode) return;
    const url = `${window.location.origin}/?room=${broadcastCode}${
      kind === 'tv' ? '&tv=1' : ''
    }`;
    try {
      await navigator.clipboard.writeText(url);
      soundFX.playCopy();
      trackEvent('room_share', { method: kind, context: 'team_battle' });
      setCopiedBroadcastLink(kind);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(
        () => setCopiedBroadcastLink(null),
        2000
      );
    } catch {
      setBroadcastError(
        'No se pudo copiar el enlace. Comparte el código manualmente.'
      );
    }
  };

  const handleStart = (rawConfig: TeamBattleConfig) => {
    const cleanConfig = sanitizeTeamBattleConfig(rawConfig);
    const schedule = buildTurnSchedule(cleanConfig);
    const freshUsedWords = new Set<string>();
    usedWordsRef.current = freshUsedWords;

    setConfig(cleanConfig);
    setTurns(schedule);
    setResults([]);
    setLastResult(null);
    setChosenWord(null);
    setWordRerollUsed(false);
    setTurnIndex(0);
    setWordChoices(
      pickTeamWordChoices(
        cleanConfig.language,
        cleanConfig.selectedCategories,
        freshUsedWords
      )
    );
    setPhase('word_pick');
    trackEvent('team_battle_start', {
      players_per_team: Math.max(
        cleanConfig.teams[0].players.length,
        cleanConfig.teams[1].players.length
      ),
      total_players:
        cleanConfig.teams[0].players.length +
        cleanConfig.teams[1].players.length,
      total_rounds: cleanConfig.totalRounds,
      turn_duration_sec: cleanConfig.turnDurationSec,
      language: cleanConfig.language,
    });
  };

  const handleRerollWordChoices = () => {
    if (!config || wordRerollUsed) return;
    const excluded = new Set(usedWordsRef.current);
    for (const choice of wordChoices ?? []) {
      excluded.add(choice.normalized);
    }
    setWordChoices(
      pickTeamWordChoices(
        config.language,
        config.selectedCategories,
        excluded
      )
    );
    setWordRerollUsed(true);
    soundFX.playReroll();
  };

  const handlePickWord = (word: WordEntry) => {
    usedWordsRef.current.add(word.normalized);
    setChosenWord(word);
    setWordRerollUsed(false);
    setPhase('drawing');
    soundFX.playTurnStart();
  };

  const handleTurnComplete = ({
    outcome,
    elapsedMs,
    operations,
  }: {
    outcome: TeamBattleOutcome;
    elapsedMs: number;
    operations: DrawOperation[];
  }) => {
    if (!config || !chosenWord) return;
    const turn = turns[turnIndex];
    if (!turn) return;
    const result = computeTeamTurnResult({
      turn,
      word: chosenWord,
      outcome,
      elapsedMs,
      durationSec: config.turnDurationSec,
      operations,
    });
    setResults((prev) => [...prev, result]);
    setLastResult(result);
    setPhase('result');
    if (outcome === 'correct') {
      soundFX.playCorrectGuess();
      vibrate([40, 40, 90]);
    } else {
      soundFX.playGiveUp();
      vibrate(120);
    }
  };

  const handleNext = () => {
    if (!config) return;
    const nextIndex = turnIndex + 1;
    if (nextIndex >= turns.length) {
      const currentSummary = summarizeTeamBattle(config, results);
      const isTied =
        currentSummary.A.totalPoints === currentSummary.B.totalPoints;
      if (isTied) {
        const allTurns = [...turns, ...buildExtraRoundTurns(config, turns)];
        if (allTurns[nextIndex]) {
          soundFX.playTurnStart();
          vibrate(80);
          setTurns(allTurns);
          setTurnIndex(nextIndex);
          setWordChoices(
            pickTeamWordChoices(
              config.language,
              config.selectedCategories,
              usedWordsRef.current
            )
          );
          setChosenWord(null);
          setWordRerollUsed(false);
          setLastResult(null);
          setPhase('word_pick');
          return;
        }
      }
      const baseTurnCount =
        Math.max(
          config.teams[0].players.length,
          config.teams[1].players.length
        ) *
        2 *
        config.totalRounds;
      trackEvent('team_battle_complete', {
        total_turns: turns.length,
        had_tiebreaker: turns.length > baseTurnCount,
      });
      setPhase('game_over');
      soundFX.playVictory();
      vibrate([60, 50, 60, 50, 120]);
      return;
    }
    soundFX.playConfirm();
    setTurnIndex(nextIndex);
    setWordChoices(
      pickTeamWordChoices(
        config.language,
        config.selectedCategories,
        usedWordsRef.current
      )
    );
    setChosenWord(null);
    setWordRerollUsed(false);
    setLastResult(null);
    setPhase('word_pick');
  };

  const handleRematch = () => {
    if (!config) return;
    const schedule = buildTurnSchedule(config);
    const freshUsedWords = new Set<string>();
    usedWordsRef.current = freshUsedWords;
    setTurns(schedule);
    setResults([]);
    setLastResult(null);
    setChosenWord(null);
    setWordRerollUsed(false);
    setTurnIndex(0);
    setWordChoices(
      pickTeamWordChoices(
        config.language,
        config.selectedCategories,
        freshUsedWords
      )
    );
    setPhase('word_pick');
  };

  const handleChangeTeams = () => {
    setResults([]);
    setLastResult(null);
    setTurns([]);
    setTurnIndex(0);
    setWordChoices(null);
    setWordRerollUsed(false);
    setChosenWord(null);
    setPhase('setup');
  };

  const handleRequestExit = () => {
    setExitModalOpen(true);
  };

  const handleCancelExit = () => {
    setExitModalOpen(false);
    soundFX.playBack();
  };

  const handleConfirmExit = () => {
    setExitModalOpen(false);
    musicEngine.setUrgent(false);
    musicEngine.setTrack('menu');
    clearTeamBattleMatch();
    onExit();
  };

  const exitInProgress =
    phase === 'word_pick' || phase === 'drawing' || phase === 'result';

  const broadcastButton = (
    <button
      type="button"
      onClick={() => {
        soundFX.playButtonClick();
        handleOpenBroadcast();
      }}
      title="Ver la batalla en otro dispositivo o en una TV"
      aria-label="Compartir batalla con espectadores o TV"
      className={`arcade-btn min-h-[44px] px-3 py-1.5 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer ${
        broadcastCode
          ? 'bg-mint text-ink'
          : 'bg-sky-100 text-ink'
      }`}
    >
      <Tv className="w-4 h-4" />
      <span className="hidden sm:inline">
        TV / Espectador{broadcastViewers > 0 ? ` (${broadcastViewers})` : ''}
      </span>
      <span className="sm:hidden">
        TV{broadcastViewers > 0 ? ` (${broadcastViewers})` : ''}
      </span>
    </button>
  );

  const broadcastModal = broadcastModalOpen && (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="team-battle-broadcast-title"
      className="fixed inset-0 z-[75] bg-ink/80 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => setBroadcastModalOpen(false)}
    >
      <div
        className="arcade-card rounded-3xl p-5 sm:p-6 max-w-md w-full space-y-4 animate-pop-in bg-white my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-sky-100 border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
              <Tv className="w-6 h-6 text-ink" />
            </div>
            <div>
              <h2
                id="team-battle-broadcast-title"
                className="font-display text-2xl font-bold text-ink"
              >
                TV / Espectador
              </h2>
              <p className="text-xs font-bold text-slate-600">
                Comparte la batalla en vivo
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={() => setBroadcastModalOpen(false)}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-ink text-slate-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {broadcastLoading && (
          <div className="p-4 rounded-2xl bg-indigo-50 border-2 border-ink text-center text-sm font-extrabold text-indigo-950">
            Creando transmisión en vivo...
          </div>
        )}

        {!broadcastLoading && broadcastError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border-2 border-rose-500 text-sm font-extrabold text-rose-800 space-y-2 text-center">
            <div>{broadcastError}</div>
            {!broadcastCode && (
              <button
                type="button"
                onClick={() => void createBroadcast()}
                className="arcade-btn min-h-[44px] px-4 py-2 rounded-xl bg-white text-ink font-display font-bold text-sm cursor-pointer"
              >
                Reintentar
              </button>
            )}
          </div>
        )}

        {!broadcastLoading && broadcastCode && (
          <>
            <div className="rounded-2xl border-2 border-ink bg-indigo-50 p-4 text-center space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Código de transmisión
              </div>
              <div className="font-display text-4xl font-bold tracking-[0.3em] text-ink">
                {broadcastCode}
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-800">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Espectadores conectados: {broadcastViewers}
              </div>
            </div>

            <div className="flex justify-center">
              <ShareQrCode
                value={`${window.location.origin}/?room=${broadcastCode}`}
                label="Escanea para ver la batalla"
              />
            </div>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => void copyBroadcastLink('watch')}
                className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-sky-100 text-ink font-display font-bold text-sm cursor-pointer"
              >
                {copiedBroadcastLink === 'watch'
                  ? '¡Enlace espectador copiado!'
                  : 'Copiar enlace para espectador'}
              </button>
              <button
                type="button"
                onClick={() => void copyBroadcastLink('tv')}
                className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-amber-100 text-ink font-display font-bold text-sm cursor-pointer"
              >
                {copiedBroadcastLink === 'tv'
                  ? '¡Enlace TV copiado!'
                  : 'Copiar enlace para TV'}
              </button>
              <button
                type="button"
                onClick={() =>
                  window.open(
                    `${window.location.origin}/?room=${broadcastCode}&tv=1`,
                    '_blank',
                    'noopener,noreferrer'
                  )
                }
                className="arcade-btn w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-white text-ink font-display font-bold text-sm cursor-pointer"
              >
                Abrir TV en otra pestaña
              </button>
            </div>

            <p className="text-xs font-bold text-slate-600 leading-relaxed">
              Los espectadores ven el dibujo en vivo, el marcador y los
              resultados. La palabra secreta permanece oculta hasta que se
              revela. La batalla se sigue controlando desde este dispositivo.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={stopBroadcast}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-rose-100 text-rose-800 font-display font-bold text-sm cursor-pointer"
              >
                Detener transmisión
              </button>
              <button
                type="button"
                onClick={() => setBroadcastModalOpen(false)}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-sun text-ink font-display font-bold text-sm cursor-pointer"
              >
                Seguir jugando
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );

  const withExitModal = (content: React.ReactNode) => (
    <>
      {content}
      <Presence>{broadcastModal}</Presence>
      <Presence>
      {exitModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-battle-exit-title"
          className="fixed inset-0 z-[70] bg-ink/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={handleCancelExit}
        >
          <div
            className="arcade-card rounded-3xl p-6 max-w-sm w-full text-center space-y-4 animate-pop-in bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-100 border-[3px] border-ink shadow-hard-4 flex items-center justify-center">
              <LogOut className="w-8 h-8 text-rose-700" />
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-50 border-2 border-ink text-xs font-extrabold uppercase tracking-wider text-rose-900">
                Confirmar salida
              </div>
              <h2
                id="team-battle-exit-title"
                className="font-display text-2xl font-bold text-ink"
              >
                ¿Salir de la Batalla de 2 Equipos?
              </h2>
              <p className="text-sm font-bold text-slate-600">
                {exitInProgress
                  ? `Se perderá el progreso de la partida actual${
                      broadcastCode ? ' y se detendrá la transmisión en vivo' : ''
                    } y volverás a la pantalla de inicio.`
                  : phase === 'setup'
                    ? 'Volverás a la pantalla de inicio. Tu configuración guardada se conservará.'
                    : 'Volverás a la pantalla de inicio y se cerrará el resultado final.'}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                autoFocus
                onClick={handleCancelExit}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-white text-ink font-display font-bold text-sm cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmExit}
                className="arcade-btn min-h-[48px] px-4 py-3 rounded-2xl bg-rose-600 text-white font-display font-bold text-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Salir al inicio
              </button>
            </div>
          </div>
        </div>
      )}
      </Presence>
    </>
  );

  const handleToggleStylusOnly = () => {
    const next = !stylusOnly;
    setStylusOnly(next);
    localStorage.setItem('drawsomething_stylus_only', next ? '1' : '0');
    soundFX.playToggle(next);
  };

  const handleStylusDetected = () => {
    if (!stylusDetected) {
      setStylusDetected(true);
    }
  };

  if (phase === 'setup') {
    return withExitModal(
      <TeamBattleSetup
        initialConfig={config ?? undefined}
        onStart={handleStart}
        onExit={handleRequestExit}
        audioControls={audioControls}
        broadcastButton={broadcastButton}
      />
    );
  }

  const currentTurn = turns[turnIndex] ?? null;
  const turnNumber = turnIndex + 1;
  const totalTurns = turns.length;

  if (
    phase === 'word_pick' &&
    config &&
    summaries &&
    currentTurn &&
    wordChoices
  ) {
    return withExitModal(
      <TeamBattleWordPick
        key={currentTurn.index}
        config={config}
        turn={currentTurn}
        choices={wordChoices}
        turnNumber={turnNumber}
        totalTurns={totalTurns}
        summaries={summaries}
        rerollUsed={wordRerollUsed}
        onReroll={handleRerollWordChoices}
        onPick={handlePickWord}
        onExit={handleRequestExit}
        audioControls={audioControls}
        broadcastButton={broadcastButton}
      />
    );
  }

  if (phase === 'drawing' && config && summaries && currentTurn && chosenWord) {
    return withExitModal(
      <TeamBattleDrawStage
        key={currentTurn.index}
        config={config}
        turn={currentTurn}
        word={chosenWord}
        turnNumber={turnNumber}
        totalTurns={totalTurns}
        summaries={summaries}
        externalPaused={exitModalOpen}
        onSpectatorStateChange={setHostDrawState}
        onLiveStrokeChange={handleLiveStrokeChange}
        onComplete={handleTurnComplete}
        onExit={handleRequestExit}
        audioControls={audioControls}
        broadcastButton={broadcastButton}
        tool={tool}
        color={color}
        size={size}
        stylusOnly={stylusOnly}
        stylusDetected={stylusDetected}
        onSelectTool={setTool}
        onSelectColor={setColor}
        onSelectSize={setSize}
        onToggleStylusOnly={handleToggleStylusOnly}
        onStylusDetected={handleStylusDetected}
      />
    );
  }

  if (phase === 'result' && config && lastResult) {
    const nextTurn = turns[turnIndex + 1] ?? null;
    return withExitModal(
      <TeamBattleScoreboard
        config={config}
        result={lastResult}
        results={results}
        nextTurn={nextTurn}
        turnNumber={turnNumber}
        totalTurns={totalTurns}
        onNext={handleNext}
        onExit={handleRequestExit}
        audioControls={audioControls}
        broadcastButton={broadcastButton}
      />
    );
  }

  if (phase === 'game_over' && config) {
    return withExitModal(
      <TeamBattleFinal
        config={config}
        results={results}
        onRematch={handleRematch}
        onChangeTeams={handleChangeTeams}
        onExit={handleRequestExit}
        audioControls={audioControls}
        broadcastButton={broadcastButton}
      />
    );
  }

  return null;
};
