import React, { lazy, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, Flag, Maximize2, Minimize2, Monitor, Sparkles, WifiOff } from 'lucide-react';
import {
  CHAOS_GIANT_BRUSH_SIZE,
  ChatMessage,
  DrawCommitData,
  DrawOperation,
  FillOperation,
  PlayerAvatar,
  RoomMemberRole,
  QUICK_REACTION_EMOJIS,
  RoomSettings,
  RoomStatePatch,
  RoomStateView,
  StrokeOperation,
  ToolType,
} from '@drawsomething/shared';
import { emitWithAck, getPlayerToken, socket } from './socket';
import { fetchAuthSession, logoutAccount, AuthUser } from './api/authApi';
import {
  DEFAULT_PUBLIC_APP_CONFIG,
  fetchPublicAppConfig,
  PublicAppConfig,
} from './api/configApi';
import { soundFX } from './utils/sound';
import { musicEngine } from './utils/music';
import {
  loadSavedAvatar,
  loadUseGooglePhotoPreference,
  makeGoogleAvatar,
  saveAvatar,
  saveUseGooglePhotoPreference,
} from './utils/avatarStorage';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { GameHeader } from './components/GameHeader';
import { RoomShareModal } from './components/RoomShareModal';
import { PublicMatchmakingScreen } from './components/PublicMatchmakingScreen';
import { PublicMatchAbandonedScreen } from './components/PublicMatchAbandonedScreen';
import { WordPickerOverlay } from './components/WordPickerOverlay';
import { DrawingCanvas, createClearOp } from './components/DrawingCanvas';
import { ToolPalette } from './components/ToolPalette';
import { ScrabbleRack } from './components/ScrabbleRack';
import { RoundResultModal } from './components/RoundResultModal';
import { GameOverGallery } from './components/GameOverGallery';
import { GameQuickInteractions } from './components/GameQuickInteractions';
import { ChaosRouletteBanner } from './components/ChaosRouletteBanner';
import { TelephoneStage } from './components/TelephoneStage';
import { TelephoneAlbumView } from './components/TelephoneAlbumView';
import { LazyPage } from './components/LazyPage';
import { loadTeamBattleMatch } from './utils/teamBattle';
import { CelebrationConfetti } from './components/CelebrationConfetti';
import { vibrate } from './utils/haptics';
import {
  initAnalytics,
  isAdminPath,
  resetLastTrackedPath,
  trackEvent,
  trackPageView,
} from './utils/analytics';
import { Presence } from './components/Presence';
import { TurnSplash, type TurnSplashContent } from './components/TurnSplash';
import { WordRevealTiles } from './components/WordRevealTiles';

// Downloaded only when needed: most visits never open them
const loadTeamBattleMode = () => import('./components/TeamBattleMode');
const TeamBattleMode = lazy(() =>
  loadTeamBattleMode().then((m) => ({ default: m.TeamBattleMode }))
);
const TeamBattleWatchPage = lazy(() =>
  import('./components/TeamBattleWatchPage').then((m) => ({
    default: m.TeamBattleWatchPage,
  }))
);
const AdminPage = lazy(() =>
  import('./components/AdminPage').then((m) => ({ default: m.AdminPage }))
);

function getTurnSplash(state: RoomStateView): TurnSplashContent {
  if (state.meRole === 'spectator') {
    const names = state.drawerIds
      .map((id) => state.players.find((p) => p.id === id)?.nickname)
      .filter(Boolean)
      .join(' & ');
    return { title: '¡Empieza el dibujo!', detail: `Dibuja ${names}` };
  }
  if (state.drawerIds.includes(state.meId)) {
    return { title: '¡A dibujar!', detail: state.currentWord?.word ?? '' };
  }
  return {
    title: '¡A adivinar!',
    detail: [state.wordCategory, `${state.wordLength} letras`]
      .filter(Boolean)
      .join(' · '),
  };
}

interface GameAppProps {
  onOpenAdmin: () => void;
}

function GameApp({ onOpenAdmin }: GameAppProps) {
  const [roomState, setRoomState] = useState<RoomStateView | null>(null);
  const [teamBattleActive, setTeamBattleActive] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const hasRoomInvite = Boolean((params.get('room') ?? '').trim());
    if (hasRoomInvite) return false;
    return loadTeamBattleMatch() !== null;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authGoogleConfigured, setAuthGoogleConfigured] = useState(false);
  const authUserRef = useRef<AuthUser | null>(null);
  const [publicConfig, setPublicConfig] = useState<PublicAppConfig>(
    DEFAULT_PUBLIC_APP_CONFIG
  );
  const [muted, setMuted] = useState(() => soundFX.isMuted());
  const [musicEnabled, setMusicEnabled] = useState(() =>
    musicEngine.isEnabled()
  );
  const [musicVolume, setMusicVolume] = useState(() =>
    musicEngine.getVolume()
  );

  // Drawer local tool state
  const [tool, setTool] = useState<ToolType>('pencil');
  const [color, setColor] = useState('#111827');
  const [size, setSize] = useState(8);
  const [stylusOnly, setStylusOnly] = useState(
    () => localStorage.getItem('drawsomething_stylus_only') === '1'
  );
  const [stylusDetected, setStylusDetected] = useState(false);

  // Toast for wrong guess or disconnect info
  const [toast, setToast] = useState<string | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [matchmaking, setMatchmaking] = useState<{
    startedAt: number;
    nickname: string;
    avatarColor: string;
    avatar?: PlayerAvatar;
  } | null>(null);
  const matchmakingRef = useRef(false);
  const matchmakingStartedAtRef = useRef<number | null>(null);
  const [publicWins, setPublicWins] = useState(() => {
    const raw = Number(sessionStorage.getItem('drawsomething_public_wins') ?? '0');
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  });
  const [liveStrokeInk, setLiveStrokeInk] = useState(0);
  const [relaySecLeft, setRelaySecLeft] = useState<number | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [turnSplash, setTurnSplash] = useState<TurnSplashContent | null>(null);
  const [isDisconnected, setIsDisconnected] = useState(!socket.connected);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confettiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevPhaseRef = useRef<string | null>(null);
  const prevMeGuessedRef = useRef(false);
  const activeRoomRef = useRef<{ roomCode: string; nickname: string } | null>(
    null
  );
  const pendingDrawerOpsRef = useRef<
    Array<{
      event: 'draw:stroke_commit' | 'draw:fill' | 'draw:clear';
      op: DrawOperation;
    }>
  >([]);
  const syncingRef = useRef(false);

  const initialUrlParams = (() => {
    const params = new URLSearchParams(window.location.search);
    const room = (params.get('room') ?? '').trim().toUpperCase();
    const tvParam = params.get('tv');
    const specParam = params.get('spectator');
    const isTv = tvParam === '1' || tvParam === 'true';
    const isSpectator = isTv || specParam === '1' || specParam === 'true';
    return { room, isTv, isSpectator };
  })();
  const [inviteRoomCode, setInviteRoomCode] = useState(initialUrlParams.room);
  const [inviteAsSpectator] = useState(initialUrlParams.isSpectator);
  const [tvMode, setTvMode] = useState(initialUrlParams.isTv);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canSpectateRoomCode, setCanSpectateRoomCode] = useState<string | null>(
    null
  );
  const autoInviteAttemptedRef = useRef(false);

  const getSavedNickname = () =>
    (
      sessionStorage.getItem('drawsomething_nick') ||
      localStorage.getItem('drawsomething_nick') ||
      ''
    ).trim();

  const getSavedAvatarColor = () =>
    sessionStorage.getItem('drawsomething_color') ||
    localStorage.getItem('drawsomething_color') ||
    '#FF4D6D';

  const refreshAuthSession = async () => {
    const session = await fetchAuthSession();
    setAuthUser(session.user);
    setAuthGoogleConfigured(session.googleConfigured);
  };

  const getActiveAvatar = () => {
    const customAvatar = loadSavedAvatar();
    const user = authUserRef.current;
    if (user?.picture && loadUseGooglePhotoPreference()) {
      return makeGoogleAvatar(user.picture);
    }
    return customAvatar;
  };

  useEffect(() => {
    authUserRef.current = authUser;
  }, [authUser]);

  useEffect(() => {
    let active = true;
    const refreshConfig = async () => {
      const config = await fetchPublicAppConfig();
      if (active) setPublicConfig(config);
    };
    void refreshConfig();
    const timer = setInterval(() => void refreshConfig(), 15000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get('auth_error');
    if (authError) {
      params.delete('auth_error');
      const query = params.toString();
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}`
      );
      setError('No se pudo iniciar sesión con Google. Inténtalo de nuevo.');
    }
    void refreshAuthSession();
  }, []);

  const handleGoogleLogin = () => {
    trackEvent('login_click', { method: 'google' });
    window.location.href = '/api/auth/google';
  };

  const handleGoogleLogout = async () => {
    trackEvent('logout');
    await logoutAccount();
    setAuthUser(null);
    setError(null);
    socket.disconnect();
    socket.connect();
  };

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
  };

  const triggerCelebration = () => {
    setConfettiKey((prev) => prev + 1);
    if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
    confettiTimerRef.current = setTimeout(() => setConfettiKey(0), 4200);
  };

  const appendLocalOperation = (op: DrawOperation) => {
    setRoomState((prev) => {
      if (!prev) return prev;
      if (prev.operations.some((existing) => existing.id === op.id)) {
        return prev;
      }
      return {
        ...prev,
        operations: [...prev.operations, op],
        canRedo: false,
      };
    });
  };

  const applyAuthoritativeDrawCommit = (data?: DrawCommitData) => {
    if (!data?.operation) return;
    const authoritative = data.operation;
    setRoomState((prev) => {
      if (!prev) return prev;
      const idx = prev.operations.findIndex((op) => op.id === authoritative.id);
      let operations = prev.operations;
      if (idx === -1) {
        operations = [...prev.operations, authoritative];
      } else if (operations[idx] !== authoritative) {
        operations = operations.slice();
        operations[idx] = authoritative;
      }
      return {
        ...prev,
        operations,
        inkUsed:
          typeof data.inkUsed === 'number' ? data.inkUsed : prev.inkUsed,
        strokesUsed:
          typeof data.strokesUsed === 'number'
            ? data.strokesUsed
            : prev.strokesUsed,
      };
    });
  };

  const flushPendingDrawerOps = async () => {
    while (pendingDrawerOpsRef.current.length > 0 && socket.connected) {
      const next = pendingDrawerOpsRef.current[0];
      const res = await emitWithAck<DrawCommitData>(next.event, {
        operation: next.op,
      });
      if (!res.ok) break;
      applyAuthoritativeDrawCommit(res.data);
      pendingDrawerOpsRef.current.shift();
    }
  };

  const syncOrRejoinRoom = async () => {
    if (syncingRef.current || !socket.connected) return;

    // If user opened an invite link (?room=XXXX), prioritize it over any old session room
    if (inviteRoomCode && !activeRoomRef.current) {
      if (initialUrlParams.isTv && !autoInviteAttemptedRef.current) {
        autoInviteAttemptedRef.current = true;
        await handleJoinRoom(
          inviteRoomCode,
          '📺 Pantalla TV',
          getSavedAvatarColor(),
          true,
          getActiveAvatar()
        );
        return;
      }
      const savedNick = getSavedNickname();
      if (savedNick.length >= 2 && !autoInviteAttemptedRef.current) {
        autoInviteAttemptedRef.current = true;
        await handleJoinRoom(
          inviteRoomCode,
          savedNick,
          getSavedAvatarColor(),
          initialUrlParams.isSpectator,
          getActiveAvatar()
        );
      }
      return;
    }

    const savedRoom =
      activeRoomRef.current?.roomCode ??
      sessionStorage.getItem('drawsomething_room');
    const savedNick =
      activeRoomRef.current?.nickname ||
      getSavedNickname() ||
      'Jugador';
    if (!savedRoom) return;

    syncingRef.current = true;
    try {
      const res = await emitWithAck('room:sync', {
        roomCode: savedRoom,
        playerToken: getPlayerToken(),
        nickname: savedNick,
      });
      if (!res.ok) {
        if (!activeRoomRef.current) {
          sessionStorage.removeItem('drawsomething_room');
        }
        return;
      }
      await flushPendingDrawerOps();
    } finally {
      syncingRef.current = false;
    }
  };

  const commitDrawOp = async (
    event: 'draw:stroke_commit' | 'draw:fill' | 'draw:clear',
    op: DrawOperation
  ) => {
    appendLocalOperation(op);
    const res = await emitWithAck<DrawCommitData>(event, { operation: op });
    if (res.ok) {
      applyAuthoritativeDrawCommit(res.data);
      return;
    }
    if (!pendingDrawerOpsRef.current.some((item) => item.op.id === op.id)) {
      pendingDrawerOpsRef.current.push({ event, op });
    }
    if (!socket.connected) {
      socket.connect();
    } else {
      void syncOrRejoinRoom();
    }
  };

  useEffect(() => {
    matchmakingRef.current = matchmaking !== null;
  }, [matchmaking]);

  useEffect(() => {
    const onState = (next: RoomStateView) => {
      const prevPhase = prevPhaseRef.current;
      const prevMeGuessed = prevMeGuessedRef.current;
      prevPhaseRef.current = next.phase;
      prevMeGuessedRef.current = next.meGuessed;

      if (next.isPublicMatch) {
        if (matchmakingRef.current) {
          const waitSeconds = matchmakingStartedAtRef.current
            ? Math.max(
                0,
                Math.round((Date.now() - matchmakingStartedAtRef.current) / 1000)
              )
            : 0;
          trackEvent('matchmaking_matched', { wait_seconds: waitSeconds });
          matchmakingStartedAtRef.current = null;
          matchmakingRef.current = false;
        }
        sessionStorage.setItem('drawsomething_room', next.roomCode);
        setMatchmaking(null);
        if (next.phase === 'game_over') {
          const sorted = [...next.players].sort((a, b) => b.score - a.score);
          const winner = sorted[0];
          const uniqueWinner =
            Boolean(winner) &&
            winner.id === next.meId &&
            (sorted.length < 2 || winner.score > sorted[1].score);
          if (uniqueWinner) {
            const key = `${next.roomCode}:${next.phaseEndsAt ?? 0}`;
            if (sessionStorage.getItem('drawsomething_public_win_key') !== key) {
              sessionStorage.setItem('drawsomething_public_win_key', key);
              const nextWins =
                Number(sessionStorage.getItem('drawsomething_public_wins') ?? '0') + 1;
              sessionStorage.setItem('drawsomething_public_wins', String(nextWins));
              setPublicWins(nextWins);
            }
          }
        }
      }

      if (next.phase === 'game_over' && prevPhase !== 'game_over') {
        window.setTimeout(() => {
          void fetchAuthSession().then((session) => {
            setAuthUser(session.user);
            setAuthGoogleConfigured(session.googleConfigured);
          });
        }, 300);
      }

      const me =
        next.players.find((p) => p.id === next.meId) ??
        next.spectators.find((s) => s.id === next.meId);
      activeRoomRef.current = {
        roomCode: next.roomCode,
        nickname: me?.nickname ?? sessionStorage.getItem('drawsomething_nick') ?? 'Jugador',
      };

      if (next.phase !== 'drawing') {
        pendingDrawerOpsRef.current = [];
      }

      if (next.phase === 'drawing' && !prevMeGuessed && next.meGuessed) {
        soundFX.playCorrectGuess();
        vibrate([40, 40, 90]);
        triggerCelebration();
      }

      if (prevPhase !== next.phase) {
        setTurnSplash(null);
        if (next.phase === 'drawing') {
          soundFX.playTurnStart();
          // Not when rejoining a round that was already under way
          if (prevPhase === 'choosing_word') {
            setTurnSplash(getTurnSplash(next));
          }
        } else if (next.phase === 'round_end') {
          if (next.lastRoundResult?.guessed) {
            if (!prevMeGuessed) {
              soundFX.playCorrectGuess();
              triggerCelebration();
            }
          } else {
            soundFX.playGiveUp();
            vibrate(120);
          }
        } else if (next.phase === 'game_over') {
          soundFX.playVictory();
          vibrate([60, 50, 60, 50, 120]);
        }
      }

      const isPlayingPhase = (phase: string | null) =>
        phase !== null && phase !== 'lobby' && phase !== 'game_over';
      // Remembered per tab so that reloading mid-game does not count twice
      const trackedGame = sessionStorage.getItem('drawsomething_tracked_game');
      if (next.phase === 'lobby') {
        sessionStorage.removeItem('drawsomething_tracked_game');
      }
      if (
        isPlayingPhase(next.phase) &&
        !isPlayingPhase(prevPhase) &&
        trackedGame !== next.roomCode
      ) {
        sessionStorage.setItem('drawsomething_tracked_game', next.roomCode);
        trackEvent('game_start', {
          game_mode: next.settings.gameMode,
          is_public_match: next.isPublicMatch,
          player_count: next.players.length,
          spectator_count: next.spectators.length,
          language: next.settings.language,
          total_rounds: next.settings.totalRounds,
        });
      }
      if (next.phase === 'game_over' && trackedGame === next.roomCode) {
        sessionStorage.removeItem('drawsomething_tracked_game');
        trackEvent('game_complete', {
          game_mode: next.settings.gameMode,
          is_public_match: next.isPublicMatch,
          player_count: next.players.length,
          spectator_count: next.spectators.length,
          total_rounds: next.settings.totalRounds,
        });
      }

      setRoomState(next);
    };

    const onWrongGuess = (payload: { guess: string; nickname?: string }) => {
      vibrate(50);
      showToast(
        payload.nickname
          ? `${payload.nickname} intentó: ${payload.guess}`
          : `Intentó: ${payload.guess}`
      );
    };

    const onRemoteOpCommitted = (op: DrawOperation) => {
      appendLocalOperation(op);
    };

    const onStatePatch = (patch: RoomStatePatch) => {
      if (!patch) return;
      setRoomState((prev) => {
        if (!prev) return prev;
        const next = { ...prev };
        if (typeof patch.inkUsed === 'number') next.inkUsed = patch.inkUsed;
        if (typeof patch.strokesUsed === 'number') {
          next.strokesUsed = patch.strokesUsed;
        }
        return next;
      });
    };

    const onChatReceived = (message: ChatMessage) => {
      if (!message?.id) return;
      setRoomState((prev) => {
        if (!prev) return prev;
        if (prev.messages.some((m) => m.id === message.id)) return prev;
        return {
          ...prev,
          messages: [...prev.messages, message].slice(-30),
        };
      });
    };

    const onMatchmakingMatched = (payload: { roomCode?: string }) => {
      if (payload?.roomCode) {
        sessionStorage.setItem('drawsomething_room', payload.roomCode);
      }
    };

    const onConnect = () => {
      setIsDisconnected(false);
      void syncOrRejoinRoom();
    };

    const onDisconnect = () => {
      setIsDisconnected(true);
      if (matchmakingRef.current) {
        matchmakingRef.current = false;
        setMatchmaking(null);
        setError('Se perdió la conexión mientras buscabas partida.');
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (!socket.connected) {
        socket.connect();
      } else {
        void syncOrRejoinRoom();
      }
    };

    const onOnline = () => {
      if (!socket.connected) {
        socket.connect();
      } else {
        void syncOrRejoinRoom();
      }
    };

    socket.on('room:state', onState);
    socket.on('room:state_patch', onStatePatch);
    socket.on('chat:received', onChatReceived);
    socket.on('guess:wrong', onWrongGuess);
    socket.on('draw:op_committed', onRemoteOpCommitted);
    socket.on('matchmaking:matched', onMatchmakingMatched);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('online', onOnline);

    if (socket.connected) {
      setIsDisconnected(false);
      void syncOrRejoinRoom();
    }

    return () => {
      socket.off('room:state', onState);
      socket.off('room:state_patch', onStatePatch);
      socket.off('chat:received', onChatReceived);
      socket.off('guess:wrong', onWrongGuess);
      socket.off('draw:op_committed', onRemoteOpCommitted);
      socket.off('matchmaking:matched', onMatchmakingMatched);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const handleToggleFullscreen = async () => {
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

  const handleCreateRoom = async (
    nickname: string,
    avatarColor: string,
    avatar?: PlayerAvatar
  ) => {
    setLoading(true);
    setError(null);
    setCanSpectateRoomCode(null);
    sessionStorage.setItem('drawsomething_nick', nickname);
    localStorage.setItem('drawsomething_nick', nickname);
    sessionStorage.setItem('drawsomething_color', avatarColor);
    localStorage.setItem('drawsomething_color', avatarColor);
    if (avatar) saveAvatar(avatar);
    const res = await emitWithAck<{ roomCode: string }>('room:create', {
      playerToken: getPlayerToken(),
      nickname,
      avatarColor,
      avatar,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'No se pudo crear la sala.');
      return;
    }
    if (res.data?.roomCode) {
      trackEvent('room_create', { role: 'player' });
      setInviteRoomCode('');
      sessionStorage.setItem('drawsomething_room', res.data.roomCode);
      window.history.replaceState(null, '', `/?room=${res.data.roomCode}`);
    }
  };

  const startPublicMatchmaking = async (
    nickname: string,
    avatarColor: string,
    avatar?: PlayerAvatar
  ) => {
    setLoading(true);
    setError(null);
    setCanSpectateRoomCode(null);
    sessionStorage.setItem('drawsomething_nick', nickname);
    localStorage.setItem('drawsomething_nick', nickname);
    sessionStorage.setItem('drawsomething_color', avatarColor);
    localStorage.setItem('drawsomething_color', avatarColor);
    if (avatar) saveAvatar(avatar);
    const res = await emitWithAck<{
      status: 'waiting' | 'matched';
      roomCode?: string;
      waitingCount?: number;
    }>('matchmaking:join', {
      playerToken: getPlayerToken(),
      nickname,
      avatarColor,
      avatar,
    });
    if (!res.ok) {
      setLoading(false);
      setError(res.error ?? 'No se pudo iniciar la búsqueda de partida.');
      return;
    }
    trackEvent('matchmaking_start');
    if (res.data?.status === 'matched' && res.data.roomCode) {
      matchmakingStartedAtRef.current = null;
      trackEvent('matchmaking_matched', { wait_seconds: 0 });
      sessionStorage.setItem('drawsomething_room', res.data.roomCode);
      setLoading(false);
      return;
    }
    const startedAt = Date.now();
    matchmakingStartedAtRef.current = startedAt;
    setLoading(false);
    setMatchmaking({ startedAt, nickname, avatarColor, avatar });
  };

  const handleFindPublicMatch = async (
    nickname: string,
    avatarColor: string,
    avatar?: PlayerAvatar
  ) => {
    await startPublicMatchmaking(nickname, avatarColor, avatar);
  };

  const handleUpdateMatchmakingProfile = async (update: {
    nickname?: string;
    avatarColor?: string;
    avatar?: PlayerAvatar;
  }) => {
    setMatchmaking((prev) => (prev ? { ...prev, ...update } : prev));
    const nextNickname = update.nickname?.trim();
    if (nextNickname && nextNickname.length >= 2) {
      sessionStorage.setItem('drawsomething_nick', nextNickname);
      localStorage.setItem('drawsomething_nick', nextNickname);
    }
    if (update.avatarColor) {
      sessionStorage.setItem('drawsomething_color', update.avatarColor);
      localStorage.setItem('drawsomething_color', update.avatarColor);
    }
    if (update.avatar) {
      saveAvatar(update.avatar);
      if (update.avatar.mode !== 'google') {
        saveUseGooglePhotoPreference(false);
      }
    }
    await emitWithAck('matchmaking:update', {
      ...(nextNickname && nextNickname.length >= 2
        ? { nickname: nextNickname }
        : {}),
      ...(update.avatarColor ? { avatarColor: update.avatarColor } : {}),
      ...(update.avatar ? { avatar: update.avatar } : {}),
    });
  };

  const handleCancelMatchmaking = async () => {
    const waitSeconds = matchmaking
      ? Math.max(0, Math.round((Date.now() - matchmaking.startedAt) / 1000))
      : 0;
    matchmakingStartedAtRef.current = null;
    trackEvent('matchmaking_cancel', { wait_seconds: waitSeconds });
    await emitWithAck('matchmaking:cancel');
    setMatchmaking(null);
    setLoading(false);
    setError(null);
  };

  const handleJoinRoom = async (
    roomCode: string,
    nickname: string,
    avatarColor: string,
    asSpectator = false,
    avatar?: PlayerAvatar
  ) => {
    setLoading(true);
    setError(null);
    setCanSpectateRoomCode(null);
    sessionStorage.setItem('drawsomething_nick', nickname);
    localStorage.setItem('drawsomething_nick', nickname);
    sessionStorage.setItem('drawsomething_color', avatarColor);
    localStorage.setItem('drawsomething_color', avatarColor);
    if (avatar) saveAvatar(avatar);
    const res = await emitWithAck<{
      roomCode: string;
      reconnected: boolean;
      role: RoomMemberRole;
    }>('room:join', {
      roomCode,
      playerToken: getPlayerToken(),
      nickname,
      avatarColor,
      asSpectator,
      avatar,
    });
    const viaInvite = Boolean(inviteRoomCode);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'No se pudo entrar a la sala.');
      if (res.canSpectate) {
        setCanSpectateRoomCode(roomCode.trim().toUpperCase());
      }
      return;
    }
    if (res.data?.roomCode) {
      trackEvent('room_join', {
        role: res.data.role,
        tv_mode: asSpectator && tvMode,
        via_invite: viaInvite,
        reconnected: res.data.reconnected,
      });
      setInviteRoomCode('');
      sessionStorage.setItem('drawsomething_room', res.data.roomCode);
      const suffix =
        asSpectator && tvMode ? '&tv=1' : asSpectator ? '&spectator=1' : '';
      window.history.replaceState(
        null,
        '',
        `/?room=${res.data.roomCode}${suffix}`
      );
    }
  };

  const handleDismissInvite = () => {
    setInviteRoomCode('');
    setError(null);
    setCanSpectateRoomCode(null);
    window.history.replaceState(null, '', '/');
  };

  const handleLeaveRoom = async () => {
    await emitWithAck('room:leave');
    activeRoomRef.current = null;
    pendingDrawerOpsRef.current = [];
    setInviteRoomCode('');
    setCanSpectateRoomCode(null);
    setTvMode(false);
    setShareModalOpen(false);
    setMatchmaking(null);
    sessionStorage.removeItem('drawsomething_room');
    window.history.replaceState(null, '', '/');
    prevPhaseRef.current = null;
    prevMeGuessedRef.current = false;
    setRoomState(null);
  };

  const handleSearchAnotherPublicMatch = async () => {
    const me = roomState?.players.find((p) => p.id === roomState.meId);
    const nickname = me?.nickname ?? getSavedNickname() ?? 'Jugador';
    const avatarColor = me?.avatarColor ?? getSavedAvatarColor();
    const avatar = me?.avatar ?? getActiveAvatar();
    await handleLeaveRoom();
    await startPublicMatchmaking(nickname, avatarColor, avatar);
  };

  const handleUpdateAvatar = (payload: {
    avatarColor?: string;
    avatar?: PlayerAvatar;
  }) => {
    if (payload.avatarColor) {
      sessionStorage.setItem('drawsomething_color', payload.avatarColor);
      localStorage.setItem('drawsomething_color', payload.avatarColor);
    }
    if (payload.avatar) {
      saveAvatar(payload.avatar);
      if (payload.avatar.mode !== 'google') {
        saveUseGooglePhotoPreference(false);
      }
    }
    void emitWithAck('player:update_avatar', payload);
  };

  const handleSwitchRole = (targetRole: RoomMemberRole) => {
    void emitWithAck('room:switch_role', { targetRole });
  };

  useEffect(() => {
    setLiveStrokeInk(0);
  }, [roomState?.inkUsed, roomState?.currentRound, roomState?.phase]);

  useEffect(() => {
    if (
      roomState?.settings.gameMode === 'one_line' &&
      (tool === 'eraser' || tool === 'fill')
    ) {
      setTool('pencil');
    }
    if (roomState?.settings.gameMode === 'chaos') {
      if (roomState.chaosModifier === 'no_eraser' && tool === 'eraser') {
        setTool('pencil');
      }
      if (roomState.chaosModifier === 'giant_brush' && tool === 'fill') {
        setTool('pencil');
      }
    }
  }, [roomState?.settings.gameMode, roomState?.chaosModifier, tool]);

  useEffect(() => {
    if (
      roomState?.settings.gameMode === 'chaos' &&
      roomState.chaosModifier === 'two_colors' &&
      roomState.chaosColors.length > 0 &&
      !roomState.chaosColors.some(
        (c) => c.toUpperCase() === color.toUpperCase()
      )
    ) {
      setColor(roomState.chaosColors[0]);
    }
  }, [
    roomState?.settings.gameMode,
    roomState?.chaosModifier,
    roomState?.chaosColors,
    color,
  ]);

  useEffect(() => {
    const endsAt = roomState?.relayTurnEndsAt;
    if (!endsAt) {
      setRelaySecLeft(null);
      return;
    }
    const update = () => {
      setRelaySecLeft(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    };
    update();
    const t = setInterval(update, 150);
    return () => clearInterval(t);
  }, [roomState?.relayTurnEndsAt]);

  useEffect(() => {
    const phase = roomState?.phase;
    if (!phase || phase === 'lobby' || phase === 'game_over') {
      musicEngine.setUrgent(false);
      musicEngine.setTrack('menu');
    } else {
      if (phase !== 'drawing') {
        musicEngine.setUrgent(false);
      }
      musicEngine.setTrack('game');
    }
  }, [roomState?.phase]);

  useEffect(() => {
    // Unlock Web Audio on the first user gesture (required on iOS Safari)
    const unlockAll = () => {
      soundFX.unlock();
      musicEngine.unlock();
    };
    const events = [
      'pointerdown',
      'touchstart',
      'touchend',
      'click',
      'keydown',
    ] as const;
    for (const ev of events) {
      window.addEventListener(ev, unlockAll, { capture: true, passive: true });
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') unlockAll();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('pageshow', onVisible);
    return () => {
      for (const ev of events) {
        window.removeEventListener(ev, unlockAll, { capture: true });
      }
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pageshow', onVisible);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (confettiTimerRef.current) clearTimeout(confettiTimerRef.current);
      musicEngine.stop();
    };
  }, []);

  useEffect(() => {
    musicEngine.setSuspended(muted);
  }, [muted]);

  const handleToggleMute = () => {
    const next = !muted;
    soundFX.setMuted(next);
    musicEngine.setSuspended(next);
    setMuted(next);
    if (!next) {
      soundFX.playToggle(true);
    }
  };

  const handleToggleMusic = () => {
    const next = !musicEnabled;
    musicEngine.setEnabled(next);
    if (next) {
      musicEngine.unlock();
    }
    setMusicEnabled(next);
  };

  const handleChangeMusicVolume = (volume: number) => {
    musicEngine.setVolume(volume);
    setMusicVolume(volume);
  };

  const handleToggleStylusOnly = () => {
    const next = !stylusOnly;
    setStylusOnly(next);
    localStorage.setItem('drawsomething_stylus_only', next ? '1' : '0');
    showToast(
      next
        ? 'Modo Solo lápiz activo (rechazo de palma)'
        : 'Modo Táctil + Lápiz activo'
    );
  };

  const handleStylusDetected = () => {
    if (!stylusDetected) {
      setStylusDetected(true);
      showToast('Lápiz detectado · Presión activa');
    }
  };

  const handleToggleTvMode = (context: 'lobby' | 'game') => {
    trackEvent('tv_mode_toggle', { enabled: !tvMode, context });
    setTvMode(!tvMode);
  };

  const handleRematch = () => {
    if (roomState) {
      trackEvent('rematch_start', {
        game_mode: roomState.settings.gameMode,
        is_public_match: roomState.isPublicMatch,
      });
    }
    void emitWithAck('game:rematch');
  };

  const handleRequestRematch = () => {
    if (roomState) {
      trackEvent('rematch_start', {
        game_mode: roomState.settings.gameMode,
        is_public_match: roomState.isPublicMatch,
      });
    }
    void emitWithAck('rematch:request');
  };

  // Team battle runs on one device and must open without a connection, so it
  // is fetched in the background once the page has settled.
  useEffect(() => {
    const timer = setTimeout(() => void loadTeamBattleMode().catch(() => {}), 4000);
    return () => clearTimeout(timer);
  }, []);

  const isMatchmakingActive = matchmaking !== null;
  const roomPhase = roomState?.phase ?? null;
  const roomGameMode = roomState?.settings.gameMode ?? null;
  const isPublicAbandoned = Boolean(
    roomState?.isPublicMatch && roomState?.publicMatchAbandoned
  );

  useEffect(() => {
    if (teamBattleActive) return;
    let virtualPath = '/';
    let virtualTitle = 'DibujaYa! · Inicio';
    if (!roomPhase) {
      if (isMatchmakingActive) {
        virtualPath = '/matchmaking';
        virtualTitle = 'DibujaYa! · Buscando partida';
      }
    } else if (isPublicAbandoned) {
      virtualPath = '/public-abandoned';
      virtualTitle = 'DibujaYa! · Partida abandonada';
    } else if (roomPhase === 'lobby') {
      virtualPath = '/lobby';
      virtualTitle = 'DibujaYa! · Lobby';
    } else if (roomPhase === 'game_over') {
      virtualPath = '/game-over';
      virtualTitle = 'DibujaYa! · Galería final';
    } else if (roomGameMode) {
      virtualPath = `/game/${roomGameMode}`;
      virtualTitle = `DibujaYa! · Partida (${roomGameMode})`;
    }
    trackPageView(virtualPath, virtualTitle);
  }, [
    teamBattleActive,
    isMatchmakingActive,
    roomPhase,
    roomGameMode,
    isPublicAbandoned,
  ]);

  const audioProps = {
    musicEnabled,
    musicVolume,
    sfxMuted: muted,
    onToggleMusic: handleToggleMusic,
    onChangeMusicVolume: handleChangeMusicVolume,
    onToggleSfx: handleToggleMute,
  };

  if (teamBattleActive) {
    return (
      <LazyPage>
        <TeamBattleMode
          onExit={() => setTeamBattleActive(false)}
          {...audioProps}
        />
      </LazyPage>
    );
  }

  if (!roomState) {
    if (matchmaking) {
      return (
        <PublicMatchmakingScreen
          startedAt={matchmaking.startedAt}
          nickname={matchmaking.nickname}
          avatarColor={matchmaking.avatarColor}
          avatar={matchmaking.avatar}
          publicWins={publicWins}
          onUpdateProfile={(update) => void handleUpdateMatchmakingProfile(update)}
          onCancel={() => void handleCancelMatchmaking()}
        />
      );
    }
    return (
      <HomeScreen
        initialRoomCode={inviteRoomCode}
        inviteRoomCode={inviteRoomCode}
        inviteAsSpectator={inviteAsSpectator}
        canSpectateRoomCode={canSpectateRoomCode}
        loading={loading}
        error={error}
        onCreateRoom={handleCreateRoom}
        onFindPublicMatch={handleFindPublicMatch}
        publicMatchmakingEnabled={publicConfig.publicMatchmakingEnabled}
        maintenanceMessage={publicConfig.maintenanceMessage}
        activeSeasonLabel={publicConfig.activeSeasonLabel}
        publicWins={publicWins}
        onOpenTeamBattle={() => {
          setError(null);
          setCanSpectateRoomCode(null);
          setTeamBattleActive(true);
        }}
        onJoinRoom={handleJoinRoom}
        onDismissInvite={handleDismissInvite}
        onOpenAdmin={authUser?.isAdmin ? onOpenAdmin : undefined}
        authUser={authUser}
        authGoogleConfigured={authGoogleConfigured}
        onGoogleLogin={handleGoogleLogin}
        onLogout={() => void handleGoogleLogout()}
        {...audioProps}
      />
    );
  }

  if (roomState.isPublicMatch && roomState.publicMatchAbandoned) {
    return (
      <PublicMatchAbandonedScreen
        nickname={roomState.publicMatchAbandoned.nickname}
        onSearchAnother={() => void handleSearchAnotherPublicMatch()}
        onLeave={() => void handleLeaveRoom()}
      />
    );
  }

  if (roomState.phase === 'lobby') {
    return (
      <LobbyScreen
        state={roomState}
        tvMode={tvMode}
        onToggleTvMode={() => handleToggleTvMode('lobby')}
        onUpdateSettings={(s: Partial<RoomSettings>) =>
          void emitWithAck('room:update_settings', s)
        }
        onUpdateAvatar={handleUpdateAvatar}
        onSwitchRole={handleSwitchRole}
        onStartGame={() => void emitWithAck('game:start')}
        onSendQuickMessage={(messageId) =>
          void emitWithAck('chat:send', { messageId })
        }
        onLeave={handleLeaveRoom}
        {...audioProps}
      />
    );
  }

  if (roomState.phase === 'game_over') {
    if (roomState.settings.gameMode === 'telephone') {
      return (
        <TelephoneAlbumView
          state={roomState}
          onNavigateAlbum={(chainIndex, visibleSteps) =>
            void emitWithAck('telephone:album_navigate', {
              chainIndex,
              visibleSteps,
            })
          }
          onRematch={handleRematch}
          onSwitchToPlayer={() => handleSwitchRole('player')}
          onLeave={handleLeaveRoom}
          {...audioProps}
        />
      );
    }
    return (
      <GameOverGallery
        state={roomState}
        publicWins={publicWins}
        onRematch={handleRematch}
        onRequestRematch={handleRequestRematch}
        onRespondRematch={(accept) =>
          void emitWithAck('rematch:respond', { accept })
        }
        onSearchAnotherPublicMatch={() => void handleSearchAnotherPublicMatch()}
        onSwitchToPlayer={() => handleSwitchRole('player')}
        onLeave={handleLeaveRoom}
        {...audioProps}
      />
    );
  }

  const isSpectator = roomState.meRole === 'spectator';
  const gameMode = roomState.settings.gameMode;
  const isTelephonePhase =
    roomState.phase === 'telephone_prompt' ||
    roomState.phase === 'telephone_draw' ||
    roomState.phase === 'telephone_guess';
  const isDrawer = !isSpectator && roomState.drawerIds.includes(roomState.meId);
  const canDrawNow =
    !isSpectator && roomState.activeDrawerIds.includes(roomState.meId);
  const forcedColor =
    gameMode === 'collaborative' &&
    roomState.settings.collaborativeStyle === 'simultaneous'
      ? roomState.drawerAssignedColors[roomState.meId] ?? null
      : null;

  const isOneLine = gameMode === 'one_line';
  const strokesLimit = roomState.strokesLimit ?? roomState.settings.oneLineMaxStrokes;
  const strokesRemaining = Math.max(0, strokesLimit - roomState.strokesUsed);

  const chaosMod = gameMode === 'chaos' ? roomState.chaosModifier : null;
  const isChaosMirror = chaosMod === 'mirror_x';
  const isChaosUpsideDown = chaosMod === 'upside_down';
  const isChaosGiantBrush = chaosMod === 'giant_brush';
  const isChaosTwoColors = chaosMod === 'two_colors';
  const isChaosNoEraser = chaosMod === 'no_eraser';
  const isChaosBlindInk = chaosMod === 'blind_ink';

  const isLimitedInk = gameMode === 'limited_ink';
  const inkBudget = roomState.inkBudget ?? roomState.settings.limitedInkBudget;
  const inkRemaining = Math.max(
    0,
    Math.min(inkBudget, inkBudget - roomState.inkUsed - liveStrokeInk)
  );
  const inkPct = Math.round((inkRemaining / Math.max(1, inkBudget)) * 100);

  const isRelayWaiting =
    gameMode === 'collaborative' &&
    roomState.settings.collaborativeStyle === 'relay' &&
    isDrawer &&
    !canDrawNow;

  const canvasLocked =
    (isOneLine && strokesRemaining <= 0) ||
    (isLimitedInk && inkRemaining <= 0 && tool !== 'eraser') ||
    isRelayWaiting;

  const canvasLockMessage =
    isOneLine && strokesRemaining <= 0
      ? '🔒 Lienzo bloqueado · Trazos agotados'
      : isLimitedInk && inkRemaining <= 0
        ? '🖋️ ¡Sin tinta! Usa el borrador para recuperar tinta'
        : isRelayWaiting
          ? '⏳ Turno de tu pareja...'
          : undefined;

  const roundKey = `${roomState.roomCode}-${roomState.currentRound}`;
  const totalGuessers = Math.max(1, roomState.players.length - roomState.drawerIds.length);
  const drawerPlayer = roomState.players.find(
    (p) => p.id === roomState.drawerId
  );
  const coDrawerPlayer = roomState.drawerIds[1]
    ? roomState.players.find((p) => p.id === roomState.drawerIds[1])
    : null;

  // Phases with a drawing canvas are sized to the viewport on wide screens
  const fitsViewport = isTelephonePhase
    ? !isSpectator &&
      roomState.telephoneTask != null &&
      roomState.telephoneTask.kind !== 'prompt' &&
      !roomState.telephoneTask.submitted
    : roomState.phase !== 'choosing_word';

  return (
    <div
      className={`game-screen h-[100dvh] sm:h-auto sm:min-h-[100dvh] p-1.5 sm:p-4 flex flex-col gap-2 sm:gap-3 mx-auto max-w-7xl ${
        fitsViewport ? 'lg:h-[100dvh]' : ''
      }`}
    >
      {confettiKey > 0 && (
        <CelebrationConfetti key={confettiKey} count={36} />
      )}
      {turnSplash && (
        <TurnSplash {...turnSplash} onDone={() => setTurnSplash(null)} />
      )}
      {isDisconnected && (
        <div className="w-full max-w-6xl mx-auto px-4 py-2.5 rounded-2xl bg-rose-600 text-white border-[3px] border-ink shadow-hard-3 flex items-center justify-center gap-2 font-display font-bold text-sm animate-pulse">
          <WifiOff className="w-4 h-4 shrink-0" />
          Conexión perdida · Reconectando y sincronizando partida...
        </div>
      )}

      <GameHeader
        state={roomState}
        tvMode={tvMode}
        publicWins={publicWins}
        onToggleTvMode={() => handleToggleTvMode('game')}
        onOpenShare={
          roomState.isPublicMatch
            ? undefined
            : () => setShareModalOpen(true)
        }
        onLeave={handleLeaveRoom}
        {...audioProps}
      />

      <Presence>
      {shareModalOpen && (
        <RoomShareModal
          roomCode={roomState.roomCode}
          onClose={() => setShareModalOpen(false)}
        />
      )}
      </Presence>

      {isTelephonePhase ? (
        <TelephoneStage
          state={roomState}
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
          onRequestRandomPrompt={async () => {
            const res = await emitWithAck<{ prompt: string }>(
              'telephone:random_prompt'
            );
            return res.ok && res.data?.prompt ? res.data.prompt : null;
          }}
          onSubmitText={async (text) => {
            const res = await emitWithAck('telephone:submit_text', { text });
            return res.ok;
          }}
          onSaveDraft={(operations) => {
            void emitWithAck('telephone:save_draft', { operations });
          }}
          onSubmitDrawing={async (operations) => {
            const res = await emitWithAck('telephone:submit_drawing', {
              operations,
            });
            return res.ok;
          }}
        />
      ) : roomState.phase === 'choosing_word' ? (
        <div className="flex-1 flex items-center justify-center sm:py-4">
          <WordPickerOverlay
            state={roomState}
            onPickWord={(normalized) =>
              void emitWithAck('word:pick', { normalized })
            }
            onReroll={() => void emitWithAck('word:reroll')}
          />
        </div>
      ) : (
        <div className="phase-enter-0 side-layout flex-1 min-h-0 flex flex-col gap-2 sm:gap-3">
          {/* Role Info Banner */}
          <div
            className={`${toast ? 'flex' : isDrawer ? 'flex short:hidden' : 'hidden roomy:flex'
              } flex-wrap items-center justify-between gap-2 px-0.5 sm:px-1 shrink-0`}
          >
            {isDrawer ? (
              <div className="inline-flex short:hidden items-center gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl bg-sun border-[3px] border-ink shadow-hard-3">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span className="text-xs sm:text-sm font-extrabold uppercase">
                  Dibuja:
                </span>
                <span className="font-display text-base sm:text-2xl font-bold tracking-wider">
                  {roomState.currentWord?.word}
                </span>
              </div>
            ) : (
              <div className="hidden roomy:inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white border-[3px] border-ink shadow-hard-3">
                <Eye className="w-4 h-4 text-brand" />
                <span className="font-display font-bold text-sm sm:text-base">
                  Observando dibujo en tiempo real...
                </span>
              </div>
            )}

            {toast && (
              <div className="px-3 py-1.5 rounded-xl bg-rose-600 text-white border-2 border-ink font-display font-bold text-xs sm:text-sm animate-pop-in">
                {toast}
              </div>
            )}
          </div>

          {/* Mode HUD Bar (One-Line / Limited Ink / Collaborative / Chaos) */}
          {chaosMod && (
            <ChaosRouletteBanner
              roundKey={roundKey}
              modifierId={chaosMod}
              chaosColors={roomState.chaosColors}
              compact
            />
          )}

          {isOneLine && (
            <div className="w-full max-w-[880px] mx-auto px-3 py-1.5 rounded-2xl bg-amber-50 border-2 border-ink flex items-center justify-between gap-2 text-xs font-extrabold shrink-0">
              <span>✏️ Modo Trazo Único</span>
              <span
                className={`px-2.5 py-0.5 rounded-full border border-ink font-display ${
                  strokesRemaining > 0 ? 'bg-mint' : 'bg-rose-600 text-white'
                }`}
              >
                {strokesRemaining} / {strokesLimit} trazos restantes
              </span>
            </div>
          )}

          {isLimitedInk && (
            <div className="w-full max-w-[880px] mx-auto px-3 py-2 rounded-2xl bg-white border-2 border-ink flex items-center gap-3 shrink-0">
              <span className="text-xs font-extrabold whitespace-nowrap">
                🖋️ Tinta: {inkPct}%
              </span>
              <div className="flex-1 h-3 rounded-full bg-slate-200 border-2 border-ink overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${
                    inkPct > 45
                      ? 'bg-mint'
                      : inkPct > 15
                        ? 'bg-sun'
                        : 'bg-coral'
                  }`}
                  style={{ width: `${inkPct}%` }}
                />
              </div>
              <span className="text-xs font-bold text-slate-600 whitespace-nowrap">
                {inkRemaining} / {inkBudget} px
              </span>
            </div>
          )}

          {gameMode === 'collaborative' && (
            <div className="w-full max-w-[880px] mx-auto px-3 py-1.5 rounded-2xl bg-indigo-50 border-2 border-ink flex flex-wrap items-center justify-between gap-2 text-xs font-extrabold shrink-0">
              <span>
                🤝 Dibujo Colaborativo:{' '}
                <strong className="text-ink">
                  {drawerPlayer?.nickname}
                </strong>{' '}
                &amp;{' '}
                <strong className="text-ink">
                  {coDrawerPlayer?.nickname}
                </strong>
              </span>
              {roomState.settings.collaborativeStyle === 'relay' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-sun border border-ink font-display">
                  Relevo:{' '}
                  {roomState.players.find(
                    (p) => p.id === roomState.activeDrawerIds[0]
                  )?.nickname ?? ''}{' '}
                  ({relaySecLeft ?? 0}s)
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-mint border border-ink">
                  Simultáneo · 2 colores
                </span>
              )}
            </div>
          )}

          {/* Canvas fits the remaining vertical space on mobile, always at 3:2 */}
          <div className={`play-area ${isSpectator ? '' : 'play-area--side'}`}>
          <div
            className={`canvas-stage flex-1 min-h-[135px] sm:flex-none lg:flex-1 w-full mx-auto lg:max-w-none ${
              isSpectator && tvMode ? 'max-w-[1160px]' : 'max-w-[880px]'
            }`}
          >
            <div className="canvas-fit">
              <DrawingCanvas
                roundKey={roundKey}
                isDrawer={canDrawNow}
                tool={tool}
                color={forcedColor ?? color}
                size={size}
                stylusOnly={stylusOnly}
                locked={canvasLocked}
                lockMessage={canvasLockMessage}
                forcedColor={forcedColor}
                forcedSize={isChaosGiantBrush ? CHAOS_GIANT_BRUSH_SIZE : null}
                mirrorHorizontal={isDrawer && isChaosMirror}
                rotateView180={!isDrawer && isChaosUpsideDown}
                hideCommitted={isDrawer && isChaosBlindInk}
                maxInkRemaining={isLimitedInk ? Math.max(0, inkBudget - roomState.inkUsed) : null}
                maxInkRefund={isLimitedInk ? roomState.inkUsed : null}
                onLiveInkChange={isLimitedInk ? setLiveStrokeInk : undefined}
                onStylusDetected={handleStylusDetected}
                operations={roomState.operations}
                onStrokeCommit={(op: StrokeOperation) => {
                  void commitDrawOp('draw:stroke_commit', op);
                }}
                onFill={(op: FillOperation) => {
                  void commitDrawOp('draw:fill', op);
                }}
              />
              <GameQuickInteractions
                onSendReaction={(emoji) =>
                  void emitWithAck('reaction:send', { emoji })
                }
                onSendMessage={(messageId) =>
                  void emitWithAck('chat:send', { messageId })
                }
              />
            </div>
            <div className="quick-reactions">
              {QUICK_REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-label={`Enviar reacción ${emoji}`}
                  onClick={() => void emitWithAck('reaction:send', { emoji })}
                  onContextMenu={(e) => e.preventDefault()}
                  className="arcade-btn h-11 rounded-xl bg-white text-xl leading-none flex items-center justify-center cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Bottom Controls: ToolPalette (Drawer), Spectator/TV Bar, or ScrabbleRack (Guesser) */}
          <div
            className={`side-controls w-full mx-auto shrink-0 ${
              isSpectator && tvMode ? 'max-w-[1160px]' : 'max-w-[880px]'
            }`}
          >
            {isDrawer ? (
              <ToolPalette
                tool={tool}
                color={forcedColor ?? color}
                size={size}
                canUndo={
                  gameMode === 'collaborative'
                    ? roomState.operations.some((op) => op.authorId === roomState.meId)
                    : roomState.operations.length > 0
                }
                canRedo={roomState.canRedo}
                stylusOnly={stylusOnly}
                stylusDetected={stylusDetected}
                disableEraser={isOneLine || isChaosNoEraser}
                disableFill={isOneLine || isChaosGiantBrush}
                disableUndo={isOneLine || isChaosNoEraser}
                disableRedo={isOneLine || gameMode === 'collaborative' || isChaosNoEraser}
                disableClear={isOneLine || gameMode === 'collaborative' || isChaosNoEraser}
                lockedColor={forcedColor}
                allowedColors={isChaosTwoColors ? roomState.chaosColors : null}
                lockedSize={isChaosGiantBrush ? CHAOS_GIANT_BRUSH_SIZE : null}
                onSelectTool={setTool}
                onSelectColor={setColor}
                onSelectSize={setSize}
                onToggleStylusOnly={handleToggleStylusOnly}
                onUndo={() => void emitWithAck('draw:undo')}
                onRedo={() => void emitWithAck('draw:redo')}
                onClear={() => {
                  const op = createClearOp();
                  void commitDrawOp('draw:clear', op);
                }}
              />
            ) : isSpectator ? (
              <div className="arcade-card-sm rounded-2xl sm:rounded-3xl p-3 sm:p-4 flex flex-wrap items-center justify-between gap-3 bg-white/95">
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                  <span className="px-3 py-1 rounded-full bg-brand text-ink border-2 border-ink font-display font-bold text-xs uppercase flex items-center gap-1.5">
                    <Eye className="w-3.5 h-3.5" />
                    Espectador
                  </span>
                  {roomState.wordCategory && (
                    <span className="px-2.5 py-1 rounded-full bg-indigo-100 border-2 border-ink font-extrabold text-xs text-indigo-950">
                      {roomState.wordCategory}
                    </span>
                  )}
                  {roomState.wordLength > 0 && (
                    <div className="flex items-center gap-1" aria-label="Palabra oculta">
                      {Array.from({ length: roomState.wordLength }).map((_, idx) => (
                        <span
                          key={idx}
                          className="w-5 h-6 sm:w-6 sm:h-7 rounded-md bg-indigo-50 border-2 border-ink flex items-center justify-center font-display font-bold text-xs text-indigo-900"
                        >
                          _
                        </span>
                      ))}
                    </div>
                  )}
                  <span className="text-xs sm:text-sm font-extrabold text-slate-600">
                    Dibujando:{' '}
                    <strong className="text-ink">
                      {drawerPlayer?.nickname ?? 'Jugador'}
                    </strong>{' '}
                    · {roomState.guessedPlayerIds.length}/{totalGuessers} adivinaron
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playToggle(!tvMode);
                      handleToggleTvMode('game');
                    }}
                    className={`arcade-btn px-3 py-1.5 rounded-xl font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer ${
                      tvMode
                        ? 'bg-sun text-ink'
                        : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    <Monitor className="w-4 h-4" />
                    {tvMode ? 'Modo TV: ON' : 'Modo TV'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                    className="arcade-btn px-3 py-1.5 rounded-xl bg-indigo-100 text-ink font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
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
                </div>
              </div>
            ) : roomState.meGuessed ? (
              <div className="arcade-card-sm rounded-3xl p-3 roomy:p-5 bg-emerald-50 border-[3px] border-ink text-center space-y-2 animate-pop-in">
                <div className="inline-flex items-center gap-2 font-display font-bold text-xl text-emerald-800">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                  ¡Adivinaste!
                </div>
                {roomState.currentWord && (
                  <WordRevealTiles word={roomState.currentWord.word} />
                )}
                <p className="text-sm font-bold text-emerald-700">
                  Esperando a que los demás jugadores terminen la ronda...
                </p>
              </div>
            ) : roomState.meGaveUp ? (
              <div className="arcade-card-sm rounded-3xl p-5 bg-amber-50 border-[3px] border-ink text-center space-y-1.5 animate-pop-in">
                <div className="inline-flex items-center gap-2 font-display font-bold text-xl text-amber-900">
                  <Flag className="w-5 h-5 text-amber-600" />
                  Te rendiste en este turno
                </div>
                <p className="text-sm font-bold text-amber-800">
                  Esperando a que los demás jugadores terminen la ronda...
                </p>
              </div>
            ) : (
              <ScrabbleRack
                roundKey={roundKey}
                wordLength={roomState.wordLength}
                wordCategory={roomState.wordCategory}
                tiles={roomState.tiles}
                bombUsed={roomState.bombUsed}
                onSubmitGuess={async (guess) => {
                  const res = await emitWithAck<{
                    correct: boolean;
                    guess: string;
                  }>('guess:submit', { guess });
                  return Boolean(res.ok && res.data?.correct);
                }}
                onUseBomb={() => void emitWithAck('guess:use_bomb')}
                onGiveUp={() => void emitWithAck('guess:give_up')}
              />
            )}
          </div>
          </div>
        </div>
      )}

      <Presence>
      {roomState.phase === 'round_end' && (
        <RoundResultModal
          state={roomState}
          onNextRound={() => void emitWithAck('round:next')}
        />
      )}
      </Presence>
    </div>
  );
}

export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  const [initialTeamWatch] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const team = (params.get('team') ?? '').trim().toUpperCase();
    const room = (params.get('room') ?? '').trim().toUpperCase();
    if (team) return { code: team, needsLookup: false };
    if (room) return { code: room, needsLookup: true };
    return { code: '', needsLookup: false };
  });
  const [teamWatchCode, setTeamWatchCode] = useState(initialTeamWatch.code);
  const [teamWatchLookupDone, setTeamWatchLookupDone] = useState(
    !initialTeamWatch.needsLookup
  );
  const [teamWatchTv] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const tv = params.get('tv');
    return tv === '1' || tv === 'true';
  });

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Shared links use the same ?room=CODE format for normal rooms and team
  // battles. Ask the server whether that code is a team broadcast so the
  // right view is opened.
  useEffect(() => {
    if (teamWatchLookupDone || !teamWatchCode) return;
    let active = true;
    const lookup = async () => {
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
          const timer = setTimeout(finish, 2500);
          socket.once('connect', finish);
          socket.connect();
        });
      }
      if (!active) return;
      if (!socket.connected) {
        setTeamWatchCode('');
        setTeamWatchLookupDone(true);
        return;
      }
      const res = await emitWithAck<{ exists: boolean }>(
        'teambattle:lookup',
        { code: teamWatchCode },
        4000
      );
      if (!active) return;
      if (!res.ok || !res.data?.exists) {
        setTeamWatchCode('');
      }
      setTeamWatchLookupDone(true);
    };
    void lookup();
    return () => {
      active = false;
    };
  }, [teamWatchCode, teamWatchLookupDone]);

  useEffect(() => {
    if (!isAdminPath(pathname)) {
      void initAnalytics();
    } else {
      resetLastTrackedPath();
    }
  }, [pathname]);

  useEffect(() => {
    if (!isAdminPath(pathname) && teamWatchLookupDone && teamWatchCode) {
      trackPageView(
        '/team-battle/watch',
        'DibujaYa! · Espectador Batalla por Equipos'
      );
    }
  }, [pathname, teamWatchLookupDone, teamWatchCode]);

  useEffect(() => {
    const handleGlobalClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      const btn = target?.closest('button');
      if (!btn || btn.disabled) return;
      soundFX.playFallbackClick();
    };
    document.addEventListener('click', handleGlobalClick);
    return () => document.removeEventListener('click', handleGlobalClick);
  }, []);

  const navigate = (to: string) => {
    if (window.location.pathname !== to) {
      window.history.pushState(null, '', to);
    }
    setPathname(to);
  };

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return (
      <LazyPage key="admin">
        <AdminPage onBackToGame={() => navigate('/')} />
      </LazyPage>
    );
  }

  if (!teamWatchLookupDone) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="arcade-card rounded-2xl px-6 py-4 bg-white border-[3px] border-ink font-display font-bold text-sm text-ink">
          Conectando...
        </div>
      </div>
    );
  }

  if (teamWatchCode) {
    return (
      <LazyPage key="watch">
        <TeamBattleWatchPage
          code={teamWatchCode}
          tvMode={teamWatchTv}
          onExit={() => {
            window.history.replaceState(null, '', '/');
            setTeamWatchCode('');
            setTeamWatchLookupDone(true);
            setPathname('/');
          }}
        />
      </LazyPage>
    );
  }

  return <GameApp onOpenAdmin={() => navigate('/admin')} />;
}

export default App;
