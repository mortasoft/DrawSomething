import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, Flag, Sparkles, WifiOff } from 'lucide-react';
import {
  DrawOperation,
  FillOperation,
  RoomSettings,
  RoomStateView,
  StrokeOperation,
  ToolType,
} from '@drawsomething/shared';
import { emitWithAck, getPlayerToken, socket } from './socket';
import { soundFX } from './utils/sound';
import { musicEngine } from './utils/music';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { GameHeader } from './components/GameHeader';
import { WordPickerOverlay } from './components/WordPickerOverlay';
import { DrawingCanvas, createClearOp } from './components/DrawingCanvas';
import { ToolPalette } from './components/ToolPalette';
import { ScrabbleRack } from './components/ScrabbleRack';
import { RoundResultModal } from './components/RoundResultModal';
import { GameOverGallery } from './components/GameOverGallery';
import { AdminPage } from './components/AdminPage';

interface GameAppProps {
  onOpenAdmin: () => void;
}

function GameApp({ onOpenAdmin }: GameAppProps) {
  const [roomState, setRoomState] = useState<RoomStateView | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
  const [isDisconnected, setIsDisconnected] = useState(!socket.connected);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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

  const initialUrlRoom = (() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').trim().toUpperCase();
  })();
  const [inviteRoomCode, setInviteRoomCode] = useState(initialUrlRoom);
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

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2600);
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

  const flushPendingDrawerOps = async () => {
    while (pendingDrawerOpsRef.current.length > 0 && socket.connected) {
      const next = pendingDrawerOpsRef.current[0];
      const res = await emitWithAck(next.event, { operation: next.op });
      if (!res.ok) break;
      pendingDrawerOpsRef.current.shift();
    }
  };

  const syncOrRejoinRoom = async () => {
    if (syncingRef.current || !socket.connected) return;

    // If user opened an invite link (?room=XXXX), prioritize it over any old session room
    if (inviteRoomCode && !activeRoomRef.current) {
      const savedNick = getSavedNickname();
      if (savedNick.length >= 2 && !autoInviteAttemptedRef.current) {
        autoInviteAttemptedRef.current = true;
        await handleJoinRoom(inviteRoomCode, savedNick, getSavedAvatarColor());
      }
      return;
    }

    const savedRoom =
      activeRoomRef.current?.roomCode ??
      sessionStorage.getItem('drawsomething_room');
    const savedNick =
      activeRoomRef.current?.nickname ??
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
    const res = await emitWithAck(event, { operation: op });
    if (!res.ok) {
      if (!pendingDrawerOpsRef.current.some((item) => item.op.id === op.id)) {
        pendingDrawerOpsRef.current.push({ event, op });
      }
      if (!socket.connected) {
        socket.connect();
      } else {
        void syncOrRejoinRoom();
      }
    }
  };

  useEffect(() => {
    const onState = (next: RoomStateView) => {
      const prevPhase = prevPhaseRef.current;
      const prevMeGuessed = prevMeGuessedRef.current;
      prevPhaseRef.current = next.phase;
      prevMeGuessedRef.current = next.meGuessed;

      const me = next.players.find((p) => p.id === next.meId);
      activeRoomRef.current = {
        roomCode: next.roomCode,
        nickname: me?.nickname ?? sessionStorage.getItem('drawsomething_nick') ?? 'Jugador',
      };

      if (next.phase !== 'drawing') {
        pendingDrawerOpsRef.current = [];
      }

      if (next.phase === 'drawing' && !prevMeGuessed && next.meGuessed) {
        soundFX.playCorrectGuess();
      }

      if (prevPhase !== next.phase) {
        if (next.phase === 'drawing') {
          soundFX.playTurnStart();
        } else if (next.phase === 'round_end') {
          if (next.lastRoundResult?.guessed) {
            if (!prevMeGuessed) {
              soundFX.playCorrectGuess();
            }
          } else {
            soundFX.playGiveUp();
          }
        } else if (next.phase === 'game_over') {
          soundFX.playVictory();
        }
      }

      setRoomState(next);
    };

    const onWrongGuess = (payload: { guess: string; nickname?: string }) => {
      showToast(
        payload.nickname
          ? `${payload.nickname} intentó: ${payload.guess}`
          : `Intentó: ${payload.guess}`
      );
    };

    const onRemoteOpCommitted = (op: DrawOperation) => {
      appendLocalOperation(op);
    };

    const onConnect = () => {
      setIsDisconnected(false);
      void syncOrRejoinRoom();
    };

    const onDisconnect = () => {
      setIsDisconnected(true);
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
    socket.on('guess:wrong', onWrongGuess);
    socket.on('draw:op_committed', onRemoteOpCommitted);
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
      socket.off('guess:wrong', onWrongGuess);
      socket.off('draw:op_committed', onRemoteOpCommitted);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const handleCreateRoom = async (nickname: string, avatarColor: string) => {
    setLoading(true);
    setError(null);
    sessionStorage.setItem('drawsomething_nick', nickname);
    localStorage.setItem('drawsomething_nick', nickname);
    sessionStorage.setItem('drawsomething_color', avatarColor);
    localStorage.setItem('drawsomething_color', avatarColor);
    const res = await emitWithAck<{ roomCode: string }>('room:create', {
      playerToken: getPlayerToken(),
      nickname,
      avatarColor,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'No se pudo crear la sala.');
      return;
    }
    if (res.data?.roomCode) {
      setInviteRoomCode('');
      sessionStorage.setItem('drawsomething_room', res.data.roomCode);
      window.history.replaceState(null, '', `/?room=${res.data.roomCode}`);
    }
  };

  const handleJoinRoom = async (
    roomCode: string,
    nickname: string,
    avatarColor: string
  ) => {
    setLoading(true);
    setError(null);
    sessionStorage.setItem('drawsomething_nick', nickname);
    localStorage.setItem('drawsomething_nick', nickname);
    sessionStorage.setItem('drawsomething_color', avatarColor);
    localStorage.setItem('drawsomething_color', avatarColor);
    const res = await emitWithAck<{ roomCode: string }>('room:join', {
      roomCode,
      playerToken: getPlayerToken(),
      nickname,
      avatarColor,
    });
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'No se pudo entrar a la sala.');
      return;
    }
    if (res.data?.roomCode) {
      setInviteRoomCode('');
      sessionStorage.setItem('drawsomething_room', res.data.roomCode);
      window.history.replaceState(null, '', `/?room=${res.data.roomCode}`);
    }
  };

  const handleDismissInvite = () => {
    setInviteRoomCode('');
    setError(null);
    window.history.replaceState(null, '', '/');
  };

  const handleLeaveRoom = async () => {
    await emitWithAck('room:leave');
    activeRoomRef.current = null;
    pendingDrawerOpsRef.current = [];
    setInviteRoomCode('');
    sessionStorage.removeItem('drawsomething_room');
    window.history.replaceState(null, '', '/');
    prevPhaseRef.current = null;
    prevMeGuessedRef.current = false;
    setRoomState(null);
  };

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
    return () => {
      musicEngine.stop();
    };
  }, []);

  const handleToggleMute = () => {
    const next = !muted;
    soundFX.setMuted(next);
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

  const audioProps = {
    musicEnabled,
    musicVolume,
    sfxMuted: muted,
    onToggleMusic: handleToggleMusic,
    onChangeMusicVolume: handleChangeMusicVolume,
    onToggleSfx: handleToggleMute,
  };

  if (!roomState) {
    return (
      <HomeScreen
        initialRoomCode={inviteRoomCode}
        inviteRoomCode={inviteRoomCode}
        loading={loading}
        error={error}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onDismissInvite={handleDismissInvite}
        onOpenAdmin={onOpenAdmin}
        {...audioProps}
      />
    );
  }

  if (roomState.phase === 'lobby') {
    return (
      <LobbyScreen
        state={roomState}
        onUpdateSettings={(s: Partial<RoomSettings>) =>
          void emitWithAck('room:update_settings', s)
        }
        onStartGame={() => void emitWithAck('game:start')}
        onLeave={handleLeaveRoom}
        {...audioProps}
      />
    );
  }

  if (roomState.phase === 'game_over') {
    return (
      <GameOverGallery
        state={roomState}
        onRematch={() => void emitWithAck('game:rematch')}
        onLeave={handleLeaveRoom}
        {...audioProps}
      />
    );
  }

  const isDrawer = roomState.meId === roomState.drawerId;
  const roundKey = `${roomState.roomCode}-${roomState.currentRound}`;

  return (
      <div className="min-h-[100dvh] p-1.5 sm:p-4 flex flex-col gap-2 sm:gap-3 max-w-6xl mx-auto">
        {isDisconnected && (
          <div className="w-full max-w-6xl mx-auto px-4 py-2.5 rounded-2xl bg-rose-600 text-white border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center gap-2 font-display font-bold text-sm animate-pulse">
            <WifiOff className="w-4 h-4 shrink-0" />
            Conexión perdida · Reconectando y sincronizando partida...
          </div>
        )}

        <GameHeader
          state={roomState}
          onLeave={handleLeaveRoom}
          {...audioProps}
        />

        {roomState.phase === 'choosing_word' ? (
          <div className="flex-1 flex items-center justify-center py-4">
            <WordPickerOverlay
              state={roomState}
              onPickWord={(normalized) =>
                void emitWithAck('word:pick', { normalized })
              }
              onReroll={() => void emitWithAck('word:reroll')}
            />
          </div>
        ) : (
            <div className="flex-1 flex flex-col justify-between gap-2 sm:gap-3">
              {/* Role Info Banner */}
                <div
                  className={`${isDrawer || toast ? 'flex' : 'hidden sm:flex'
                    } flex-wrap items-center justify-between gap-2 px-0.5 sm:px-1`}
                >
                  {isDrawer ? (
                      <div className="inline-flex items-center gap-2 px-3 sm:px-4 py-1.5 sm:py-2 rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B]">
                        <Sparkles className="w-4 h-4 shrink-0" />
                        <span className="text-xs sm:text-sm font-extrabold uppercase">
                          Dibuja:
                        </span>
                          <span className="font-display text-base sm:text-2xl font-bold tracking-wider">
                            {roomState.currentWord?.word}
                          </span>
                      </div>
                      ) : (
                        <div className="hidden sm:inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B]">
                          <Eye className="w-4 h-4 text-[#3A86FF]" />
                          <span className="font-display font-bold text-sm sm:text-base">
                            Observando dibujo en tiempo real...
                          </span>
                        </div>
          )}

                        {toast && (
                            <div className="px-3 py-1.5 rounded-xl bg-rose-500 text-white border-2 border-[#1E1B4B] font-display font-bold text-xs sm:text-sm animate-pop-in">
                              {toast}
                            </div>
          )}
                          </div>

                          {/* Canvas centered in available vertical space */}
                          <div className="flex-1 flex items-center justify-center w-full max-w-[880px] mx-auto">
                            <div className="w-full">
                              <DrawingCanvas
                                roundKey={roundKey}
                                isDrawer={isDrawer}
                                tool={tool}
                                color={color}
                                size={size}
                                stylusOnly={stylusOnly}
                                onStylusDetected={handleStylusDetected}
                                operations={roomState.operations}
                                onStrokeCommit={(op: StrokeOperation) => {
                                  void commitDrawOp('draw:stroke_commit', op);
                                }}
                                onFill={(op: FillOperation) => {
                                  void commitDrawOp('draw:fill', op);
                                }}
                              />
                            </div>
                          </div>

                          {/* Bottom Controls: ToolPalette (Drawer) or ScrabbleRack (Guesser) */}
                          <div className="w-full max-w-[880px] mx-auto">
                            {isDrawer ? (
                              <ToolPalette
                                tool={tool}
                                color={color}
                                size={size}
                                canUndo={roomState.operations.length > 0}
                                canRedo={roomState.canRedo}
                                stylusOnly={stylusOnly}
                                stylusDetected={stylusDetected}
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
                            ) : roomState.meGuessed ? (
                              <div className="arcade-card-sm rounded-3xl p-5 bg-emerald-50 border-[3px] border-[#1E1B4B] text-center space-y-1.5 animate-pop-in">
                                <div className="inline-flex items-center gap-2 font-display font-bold text-xl text-emerald-800">
                                  <CheckCircle2 className="w-6 h-6 text-emerald-600" />
                                  ¡Adivinaste! La palabra es {roomState.currentWord?.word}
                                </div>
                                <p className="text-sm font-bold text-emerald-700">
                                  Esperando a que los demás jugadores terminen la ronda...
                                </p>
                              </div>
                            ) : roomState.meGaveUp ? (
                              <div className="arcade-card-sm rounded-3xl p-5 bg-amber-50 border-[3px] border-[#1E1B4B] text-center space-y-1.5 animate-pop-in">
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
    )}

                        {roomState.phase === 'round_end' && (
                          <RoundResultModal
                            state={roomState}
                            onNextRound={() => void emitWithAck('round:next')}
                          />
                        )}
                      </div>
                      );
}

                      export function App() {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
                      window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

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
    return <AdminPage onBackToGame={() => navigate('/')} />;
  }

                      return <GameApp onOpenAdmin={() => navigate('/admin')} />;
}

                      export default App;
