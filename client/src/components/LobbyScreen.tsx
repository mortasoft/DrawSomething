import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Crown,
  Eye,
  Globe,
  Link2,
  LogOut,
  Monitor,
  Palette,
  Pencil,
  PenLine,
  Play,
  RefreshCw,
  Repeat,
  SkipForward,
  Tag,
  Tv,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import {
  CHAOS_MODIFIERS,
  CollaborativeStyle,
  GameMode,
  LimitedInkBudget,
  MAX_PLAYERS,
  MIN_PLAYERS,
  MIN_PLAYERS_COLLABORATIVE,
  OneLineMaxStrokes,
  PlayerAvatar,
  RoomMemberRole,
  RoomSettings,
  RoomStateView,
  THEME_PACKS,
} from '@drawsomething/shared';
import { AudioControls } from './AudioControls';
import { AvatarEditorModal } from './AvatarEditorModal';
import { LobbyChat } from './LobbyChat';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { ShareQrCode } from './ShareQrCode';
import { Presence } from './Presence';
import { soundFX } from '../utils/sound';
import { trackEvent } from '../utils/analytics';

interface LobbyScreenProps {
  state: RoomStateView;
  tvMode: boolean;
  onToggleTvMode: () => void;
  onUpdateSettings: (settings: Partial<RoomSettings>) => void;
  onUpdateAvatar: (payload: { avatarColor?: string; avatar?: PlayerAvatar }) => void;
  onSwitchRole: (targetRole: RoomMemberRole) => void;
  onStartGame: () => void;
  onSendQuickMessage: (messageId: string) => void;
  onLeave: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  state,
  tvMode,
  onToggleTvMode,
  onUpdateSettings,
  onUpdateAvatar,
  onSwitchRole,
  onStartGame,
  onSendQuickMessage,
  onLeave,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const [copiedType, setCopiedType] = useState<'code' | 'link' | 'tv' | null>(null);
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);
  const [showAllCategories, setShowAllCategories] = useState(false);
  /** Only on phones: larger screens always show the packs */
  const [showPacks, setShowPacks] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showGuestDetails, setShowGuestDetails] = useState(false);
  const [customDraft, setCustomDraft] = useState<string | null>(null);
  const isSpectator = state.meRole === 'spectator';
  const mePlayer = state.players.find((p) => p.id === state.meId);
  const meSpectator = state.spectators.find((s) => s.id === state.meId);
  const meMember = mePlayer ?? meSpectator;
  const isHost = Boolean(mePlayer?.isHost);
  const minPlayersRequired =
    state.settings.gameMode === 'collaborative'
      ? MIN_PLAYERS_COLLABORATIVE
      : MIN_PLAYERS;
  const readyToStart = state.players.length >= minPlayersRequired;

  const GAME_MODES: Array<{
    id: GameMode;
    emoji: string;
    label: string;
    desc: string;
  }> = [
    {
      id: 'classic',
      emoji: '🎯',
      label: 'Clásico',
      desc: '1 dibujante por turno · Scrabble',
    },
    {
      id: 'collaborative',
      emoji: '🤝',
      label: 'Colaborativo',
      desc: '2 dibujantes en 1 lienzo (mín. 3 jug.)',
    },
    {
      id: 'telephone',
      emoji: '📞',
      label: 'Teléfono Descompuesto',
      desc: 'Frase → Dibujo → Adivina + Álbum',
    },
    {
      id: 'one_line',
      emoji: '✏️',
      label: 'Trazo Único',
      desc: 'Sin levantar el lápiz (1 o 3 trazos)',
    },
    {
      id: 'limited_ink',
      emoji: '🖋️',
      label: 'Tinta Limitada',
      desc: 'Barra de tinta por píxeles recorridos',
    },
    {
      id: 'chaos',
      emoji: '🎲',
      label: 'Modo Caos',
      desc: 'Modificador sorpresa cada ronda',
    },
  ];

  const activeMode = GAME_MODES.find((m) => m.id === state.settings.gameMode);

  const copyText = async (text: string, type: 'code' | 'link' | 'tv') => {
    soundFX.playCopy();
    try {
      await navigator.clipboard.writeText(text);
      trackEvent('room_share', { method: type, context: 'lobby' });
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const inviteUrl = `${window.location.origin}/?room=${state.roomCode}`;
  const tvUrl = `${window.location.origin}/?room=${state.roomCode}&tv=1`;

  const availableCategoryNames = new Set(
    state.availableCategories.map((c) => c.name)
  );
  const selectedSet = new Set(state.settings.selectedCategories);
  const isAllCategories = selectedSet.size === 0;
  const totalAvailableWords = state.availableCategories.reduce(
    (sum, c) => sum + c.total,
    0
  );
  const selectedWordsCount = isAllCategories
    ? totalAvailableWords
    : state.availableCategories
        .filter((c) => selectedSet.has(c.name))
        .reduce((sum, c) => sum + c.total, 0);

  const settingsSummary = [
    `${activeMode?.emoji ?? ''} ${activeMode?.label ?? ''}`,
    state.settings.gameMode === 'telephone'
      ? `${state.players.length >= 4 ? 5 : 3} pasos`
      : `${state.settings.totalRounds} rondas`,
    `${state.settings.turnDurationSec}s por turno`,
    state.settings.language === 'es' ? 'Español' : 'English',
    state.settings.customWordsCount >= 2
      ? `${state.settings.customWordsCount} palabras propias`
      : isAllCategories
        ? 'Todas las categorías'
        : `${selectedSet.size} categorías`,
  ];

  const visiblePacks = THEME_PACKS[state.settings.language].filter(
    (pack) =>
      pack.categories.length === 0 ||
      pack.categories.some((cat) => availableCategoryNames.has(cat))
  );

  const isPackActive = (packCategories: readonly string[]) => {
    if (packCategories.length === 0) return isAllCategories;
    const valid = packCategories.filter((c) => availableCategoryNames.has(c));
    return (
      valid.length > 0 &&
      selectedSet.size === valid.length &&
      valid.every((c) => selectedSet.has(c))
    );
  };

  const handleSelectPack = (packCategories: readonly string[]) => {
    if (!isHost) return;
    soundFX.playOptionSelect();
    if (packCategories.length === 0) {
      onUpdateSettings({ selectedCategories: [] });
      return;
    }
    const valid = packCategories.filter((c) => availableCategoryNames.has(c));
    onUpdateSettings({ selectedCategories: valid });
  };

  const handleToggleCategory = (catName: string) => {
    if (!isHost) return;
    soundFX.playOptionSelect();
    if (isAllCategories) {
      // Clicking a single category from "All" selects just that category
      onUpdateSettings({ selectedCategories: [catName] });
      return;
    }
    const next = new Set(selectedSet);
    if (next.has(catName)) {
      next.delete(catName);
    } else {
      next.add(catName);
    }
    onUpdateSettings({ selectedCategories: Array.from(next) });
  };

  return (
    <div className="wide-short-page min-h-screen flex items-center justify-center p-4 py-8 compact:py-4">
      <div className="w-full min-w-0 max-w-2xl space-y-5 compact:space-y-3">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="font-display text-3xl max-[22rem]:text-xl font-bold text-white drop-shadow-[0_3px_0_var(--color-ink)]">
            Dibuja<span className="text-sun">Ya!</span>
          </div>
          <div className="flex items-center gap-2">
            <AudioControls
              compact
              musicEnabled={musicEnabled}
              musicVolume={musicVolume}
              sfxMuted={sfxMuted}
              onToggleMusic={onToggleMusic}
              onChangeMusicVolume={onChangeMusicVolume}
              onToggleSfx={onToggleSfx}
            />
            <button
              type="button"
              onClick={() => {
                soundFX.playBack();
                onLeave();
              }}
              aria-label="Salir de la sala"
              className="arcade-btn min-w-[44px] min-h-[44px] justify-center px-2.5 sm:px-4 py-2 rounded-xl bg-white text-sm font-extrabold flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>

        <div className="lobby-top space-y-5 compact:space-y-3">
        {/* Invite Code Banner */}
        <div className="lobby-code arcade-card rounded-3xl p-6 text-center space-y-4 bg-gradient-to-b from-amber-50 to-white">
          <div className="text-xs font-extrabold uppercase tracking-widest text-indigo-900">
            Código de Sala Privada
          </div>
          <div className="lobby-code-text font-display text-5xl sm:text-6xl font-bold tracking-[0.2em] text-ink">
            {state.roomCode}
          </div>
          <div className="lobby-qr flex justify-center">
            <ShareQrCode
              value={inviteUrl}
              label="Escanea para entrar a la sala"
            />
          </div>
          <div className="lobby-share flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => copyText(state.roomCode, 'code')}
              className="arcade-btn px-4 py-2.5 rounded-xl bg-sun font-bold text-sm flex items-center gap-2 cursor-pointer"
            >
              {copiedType === 'code' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              {copiedType === 'code' ? '¡Código copiado!' : 'Copiar código'}
            </button>
            <button
              type="button"
              onClick={() => copyText(inviteUrl, 'link')}
              className="arcade-btn px-4 py-2.5 rounded-xl bg-brand text-ink font-bold text-sm flex items-center gap-2 cursor-pointer"
            >
              {copiedType === 'link' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              {copiedType === 'link'
                ? '¡Enlace copiado!'
                : 'Enlace de jugador'}
            </button>
            <button
              type="button"
              onClick={() => copyText(tvUrl, 'tv')}
              className="arcade-btn px-4 py-2.5 rounded-xl bg-indigo-100 text-ink font-bold text-sm flex items-center gap-2 cursor-pointer"
            >
              {copiedType === 'tv' ? (
                <Check className="w-4 h-4" />
              ) : (
                <Tv className="w-4 h-4" />
              )}
              {copiedType === 'tv' ? '¡Enlace TV copiado!' : 'Enlace TV / Espectador'}
            </button>
          </div>
        </div>

                      {/* Players Slots (2 to 4) */}
                      <div className="lobby-players space-y-2">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-white">
                            Jugadores ({state.players.length}/4)
                          </span>
                          <span className="text-xs font-bold text-white">
                            Mínimo 2 · Máximo 4
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          {[0, 1, 2, 3].map((slotIdx) => {
                            const p = state.players[slotIdx];
                            const isOptional = slotIdx >= 2;
                            if (!p) {
                              return (
                                <div
                                  key={slotIdx}
                                  className={`arcade-card-sm rounded-3xl p-5 border-dashed flex items-center gap-4 ${isOptional ? 'bg-slate-100' : 'bg-white'
                                    }`}
                                >
                                  <div
                                    className={`w-14 h-14 rounded-2xl border-[3px] border-dashed flex items-center justify-center font-display text-2xl ${isOptional
                                        ? 'border-slate-300 bg-slate-50 text-slate-500'
                                        : 'border-amber-400 bg-amber-50 text-amber-500 animate-pulse'
                                      }`}
                                  >
                                    {isOptional ? '+' : '?'}
                                  </div>
                                    <div>
                                      <div className="font-display font-bold text-lg text-slate-600">
                                        {isOptional
                                          ? `Jugador ${slotIdx + 1} (opcional)`
                                          : 'Esperando jugador...'}
                                      </div>
                                      <div className="text-xs font-bold text-slate-600">
                                        {isOptional
                                          ? 'Pueden unirse hasta 4 personas'
                                          : 'Comparte el código o enlace'}
                                      </div>
                                    </div>
                                  </div>
                );
              }

                            return (
                            <div
                              key={p.id}
                              className="arcade-card-sm rounded-3xl p-5 flex items-center gap-4 animate-pop-in"
                            >
                                <PlayerAvatarBadge
                                  nickname={p.nickname}
                                  avatarColor={p.avatarColor}
                                  avatar={p.avatar}
                                  size="xl"
                                />
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2">
                                          <span className="font-display font-bold text-xl truncate">
                                            {p.nickname}
                                          </span>
                                          {p.id === state.meId && (
                                            <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-900 text-xs font-extrabold">
                                              Tú
                                            </span>
                                          )}
                                        </div>
                                        <div className="flex items-center gap-2 text-xs font-extrabold mt-1">
                                          {p.isHost ? (
                                            <span className="inline-flex items-center gap-1 text-amber-700">
                                              <Crown className="w-3.5 h-3.5" /> Anfitrión
                                            </span>
                                          ) : (
                                            <span className="inline-flex items-center gap-1 text-emerald-700">
                                              <UserCheck className="w-3.5 h-3.5" /> Listo para jugar
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      {p.id === state.meId && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            soundFX.playButtonClick();
                                            setShowAvatarEditor(true);
                                          }}
                                          title="Editar avatar"
                                          className="arcade-btn p-2 rounded-xl bg-amber-50 text-ink cursor-pointer shrink-0"
                                        >
                                          <Pencil className="w-4 h-4" />
                                        </button>
                                      )}
                                    </div>
                                );
            })}
                              </div>
                            </div>

                            </div>

                            {/* Spectators & Role Switch */}
                            <div className="arcade-card-sm rounded-3xl p-4 sm:p-5 compact:px-3 compact:py-2 flex flex-wrap items-center justify-between gap-3 compact:gap-2 bg-white/95">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase text-indigo-950">
                                  <Eye className="w-4 h-4 text-brand" />
                                  Espectadores ({state.spectators.length})
                                </span>
                                {state.spectators.length === 0 ? (
                                  <span className="text-xs font-bold text-slate-600 compact:hidden">
                                    Nadie observando aún
                                  </span>
                                ) : (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {state.spectators.map((s) => (
                                      <span
                                        key={s.id}
                                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-50 border-2 border-ink text-xs font-extrabold"
                                      >
                                        <PlayerAvatarBadge
                                          nickname={s.nickname}
                                          avatarColor={s.avatarColor}
                                          avatar={s.avatar}
                                          size="xs"
                                        />
                                        <span className="max-w-[110px] truncate">{s.nickname}</span>
                                        {s.id === state.meId && (
                                          <span className="text-xs text-indigo-700">(Tú)</span>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {isSpectator ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundFX.playButtonClick();
                                        setShowAvatarEditor(true);
                                      }}
                                      className="arcade-btn px-3 py-1.5 rounded-xl bg-amber-50 text-ink text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" /> Avatar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundFX.playToggle(!tvMode);
                                        onToggleTvMode();
                                      }}
                                      className={`arcade-btn px-3 py-1.5 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer ${
                                        tvMode
                                          ? 'bg-sun text-ink'
                                          : 'bg-slate-100 text-slate-700'
                                      }`}
                                    >
                                      <Monitor className="w-3.5 h-3.5" />
                                      {tvMode ? 'Modo TV: ON' : 'Modo TV'}
                                    </button>
                                    {state.players.length < MAX_PLAYERS && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          soundFX.playConfirm();
                                          onSwitchRole('player');
                                        }}
                                        className="arcade-btn px-3 py-1.5 rounded-xl bg-mint text-ink text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                                      >
                                        <UserPlus className="w-3.5 h-3.5" />
                                        Unirme como jugador
                                      </button>
                                    )}
                                  </>
                                ) : (
                                  state.players.length >= 2 && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundFX.playOptionSelect();
                                        onSwitchRole('spectator');
                                      }}
                                      className="arcade-btn px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Eye className="w-3.5 h-3.5" />
                                      Pasar a espectador
                                    </button>
                                  )
                                )}
                              </div>
                            </div>

                            <LobbyChat
                              messages={state.messages}
                              meId={state.meId}
                              onSendMessage={onSendQuickMessage}
                            />

                            {/* Match Settings */}
                            <div className="arcade-card rounded-3xl p-6 compact:p-4 space-y-5 compact:space-y-4">
                              <div className="flex items-center justify-between">
                                <h2 className="font-display text-xl font-bold">
                                  Configuración de la partida
                                </h2>
                                {!isHost && (
                                  <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-slate-100 border-2 border-ink">
                                    Solo el anfitrión edita
                                  </span>
                                )}
                              </div>

                              {!isHost && (
                                <div className="space-y-3">
                                  <div className="flex flex-wrap gap-1.5">
                                    {settingsSummary.map((item) => (
                                      <span
                                        key={item}
                                        className="px-3 py-1.5 rounded-xl bg-indigo-50 border-2 border-ink text-xs font-extrabold text-indigo-950"
                                      >
                                        {item}
                                      </span>
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    aria-expanded={showGuestDetails}
                                    onClick={() => {
                                      soundFX.playButtonClick();
                                      setShowGuestDetails((v) => !v);
                                    }}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-900 cursor-pointer"
                                  >
                                    <ChevronDown
                                      className={`w-4 h-4 transition-transform ${showGuestDetails ? 'rotate-180' : ''}`}
                                    />
                                    {showGuestDetails ? 'Ocultar detalles' : 'Ver todos los ajustes'}
                                  </button>
                                </div>
                              )}

                              {(isHost || showGuestDetails) && (
                              <>
                              {/* Game Mode Selector */}
                              <div className="space-y-2.5">
                                <div className="text-xs font-extrabold uppercase text-slate-600">
                                  Modo de Juego
                                </div>
                                <div className="grid grid-cols-2 lg:grid-cols-3 compact:gap-1.5 gap-2">
                                  {GAME_MODES.map((m) => {
                                    const active = state.settings.gameMode === m.id;
                                    return (
                                      <button
                                        key={m.id}
                                        type="button"
                                        disabled={!isHost}
                                        onClick={() => {
                                          soundFX.playOptionSelect();
                                          onUpdateSettings({ gameMode: m.id });
                                        }}
                                        aria-pressed={active}
                                        className={`p-3 compact:px-2.5 compact:py-1.5 compact:min-h-11 rounded-2xl border-[2.5px] border-ink text-left transition-colors cursor-pointer ${
                                          active
                                            ? 'bg-sun text-ink'
                                            : 'bg-slate-50 text-slate-800 hover:bg-slate-100'
                                        }`}
                                      >
                                        <div className="font-display font-bold text-sm flex items-center gap-1.5">
                                          <span>{m.emoji}</span>
                                          <span>{m.label}</span>
                                        </div>
                                        <div className="text-xs font-bold text-slate-700 mt-0.5 compact:hidden">
                                          {m.desc}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>

                                <p className="hidden compact:block text-xs font-bold text-slate-700">
                                  {activeMode?.desc}
                                </p>

                                {state.settings.gameMode === 'collaborative' && (
                                  <div className="p-3 rounded-2xl bg-indigo-50 border-2 border-ink flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-indigo-950">
                                      Estilo colaborativo:
                                    </span>
                                    <div className="flex gap-1.5">
                                      {(
                                        [
                                          { id: 'simultaneous', label: 'Simultáneo (2 colores)' },
                                          { id: 'relay', label: 'Relevos (cada 5s)' },
                                        ] as { id: CollaborativeStyle; label: string }[]
                                      ).map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({ collaborativeStyle: opt.id });
                                          }}
                                          className={`px-3 py-1.5 rounded-xl border-2 border-ink text-xs font-extrabold cursor-pointer ${
                                            state.settings.collaborativeStyle === opt.id
                                              ? 'bg-sun text-ink'
                                              : 'bg-white text-slate-700'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {state.settings.gameMode === 'one_line' && (
                                  <div className="p-3 rounded-2xl bg-indigo-50 border-2 border-ink flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-indigo-950">
                                      Trazos permitidos:
                                    </span>
                                    <div className="flex gap-1.5">
                                      {([1, 3] as OneLineMaxStrokes[]).map((n) => (
                                        <button
                                          key={n}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({ oneLineMaxStrokes: n });
                                          }}
                                          className={`px-3 py-1.5 rounded-xl border-2 border-ink text-xs font-extrabold cursor-pointer ${
                                            state.settings.oneLineMaxStrokes === n
                                              ? 'bg-sun text-ink'
                                              : 'bg-white text-slate-700'
                                          }`}
                                        >
                                          {n === 1 ? '1 trazo único' : '3 trazos máx.'}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {state.settings.gameMode === 'limited_ink' && (
                                  <div className="p-3 rounded-2xl bg-indigo-50 border-2 border-ink flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-extrabold text-indigo-950">
                                      Presupuesto de tinta:
                                    </span>
                                    <div className="flex gap-1.5">
                                      {(
                                        [
                                          { val: 1200, label: '1200 px (Difícil)' },
                                          { val: 2000, label: '2000 px (Normal)' },
                                          { val: 3200, label: '3200 px (Amplia)' },
                                        ] as { val: LimitedInkBudget; label: string }[]
                                      ).map((opt) => (
                                        <button
                                          key={opt.val}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({ limitedInkBudget: opt.val });
                                          }}
                                          className={`px-3 py-1.5 rounded-xl border-2 border-ink text-xs font-extrabold cursor-pointer ${
                                            state.settings.limitedInkBudget === opt.val
                                              ? 'bg-sun text-ink'
                                              : 'bg-white text-slate-700'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {state.settings.gameMode === 'chaos' && (
                                  <div className="p-3 rounded-2xl bg-gradient-to-r from-fuchsia-50 via-amber-50 to-sky-50 border-2 border-ink space-y-2">
                                    <div className="text-xs font-extrabold text-ink">
                                      🎲 En cada ronda gira la ruleta con uno de estos modificadores:
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                      {CHAOS_MODIFIERS.map((m) => (
                                        <span
                                          key={m.id}
                                          className="px-2.5 py-1 rounded-xl bg-white border border-ink text-xs font-extrabold text-slate-800 inline-flex items-center gap-1"
                                        >
                                          <span>{m.emoji}</span>
                                          <span>{m.label}</span>
                                        </span>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 compact:gap-3">
                                {/* Rounds (or Telephone chain info) */}
                                <div className="space-y-2 col-span-2 sm:col-span-1">
                                  <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                    <Repeat className="w-3.5 h-3.5" />{' '}
                                    {state.settings.gameMode === 'telephone'
                                      ? 'Cadena de pasos'
                                      : 'Rondas totales'}
                                  </div>
                                  {state.settings.gameMode === 'telephone' ? (
                                    <div className="py-2 px-3 rounded-xl border-[2.5px] border-ink bg-indigo-50 text-xs font-extrabold text-indigo-950">
                                      {state.players.length >= 4
                                        ? '5 pasos (Frase → Dibujo → Adivina → Dibujo → Adivina)'
                                        : '3 pasos (Frase → Dibujo → Adivina)'}
                                    </div>
                                  ) : (
                                      <div className="grid grid-cols-5 gap-1.5">
                                        {([4, 6, 8, 10, 12] as const).map((r) => (
                                          <button
                                            key={r}
                                            type="button"
                                            disabled={!isHost}
                                            onClick={() => {
                                              soundFX.playOptionSelect();
                                              onUpdateSettings({ totalRounds: r });
                                            }}
                                            className={`py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm transition-colors cursor-pointer ${state.settings.totalRounds === r
                                                ? 'bg-sun text-ink'
                                                : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                              }`}
                                          >
                                            {r}
                                          </button>
                                        ))}
                                      </div>
                                  )}
            </div>

                                  {/* Turn Time */}
                                  <div className="space-y-2">
                                    <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                      <Clock className="w-3.5 h-3.5" /> Tiempo / turno
                                    </div>
                                    <div className="grid grid-cols-3 gap-1.5">
                                      {([60, 90, 120] as const).map((sec) => (
                                        <button
                                          key={sec}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({ turnDurationSec: sec });
                                          }}
                                          className={`py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm transition-colors cursor-pointer ${state.settings.turnDurationSec === sec
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                            }`}
                                        >
                                          {sec}s
                                        </button>
                                      ))}
                                    </div>
                                  </div>

                                  {/* Language */}
                                  <div className="space-y-2">
                                    <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                      <Globe className="w-3.5 h-3.5" /> Idioma palabras
                                    </div>
                                    <div className="grid grid-cols-2 gap-1.5">
                                      {(
                                        [
                                          { id: 'es', label: 'Español' },
                                          { id: 'en', label: 'English' },
                                        ] as const
                                      ).map((lang) => (
                                        <button
                                          key={lang.id}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({ language: lang.id });
                                          }}
                                          className={`py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm transition-colors cursor-pointer ${state.settings.language === lang.id
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                            }`}
                                        >
                                          {lang.label}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                </div>

                                {showAdvanced && state.settings.gameMode !== 'telephone' && (
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t-2 border-slate-100">
                                    <div className="space-y-2">
                                      <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                        <SkipForward className="w-3.5 h-3.5" /> Resultado de ronda
                                      </div>
                                      <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                          type="button"
                                          disabled={!isHost}
                                          aria-pressed={
                                            state.settings.roundResultAutoAdvance !==
                                            false
                                          }
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({
                                              roundResultAutoAdvance: true,
                                            });
                                          }}
                                          className={`min-h-[44px] px-2 py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-xs transition-colors cursor-pointer ${
                                            state.settings
                                              .roundResultAutoAdvance !== false
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          ⏱️ Automático
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!isHost}
                                          aria-pressed={
                                            state.settings.roundResultAutoAdvance ===
                                            false
                                          }
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({
                                              roundResultAutoAdvance: false,
                                            });
                                          }}
                                          className={`min-h-[44px] px-2 py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-xs transition-colors cursor-pointer ${
                                            state.settings
                                              .roundResultAutoAdvance === false
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          ✋ Manual
                                        </button>
                                      </div>
                                      <p className="text-xs font-bold text-slate-600 leading-snug">
                                        En modo manual nadie avanza hasta que un
                                        jugador pulse el botón de siguiente turno.
                                      </p>
                                    </div>

                                    <div className="space-y-2">
                                      <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                        <RefreshCw className="w-3.5 h-3.5" /> Cambios de palabra extra
                                      </div>
                                      <div className="grid grid-cols-4 gap-1.5">
                                        {([0, 1, 2, 3] as const).map((n) => {
                                          const active =
                                            (state.settings
                                              .extraWordRerollsPerPlayer ??
                                              0) === n;
                                          return (
                                            <button
                                              key={n}
                                              type="button"
                                              disabled={!isHost}
                                              aria-pressed={active}
                                              onClick={() => {
                                                soundFX.playOptionSelect();
                                                onUpdateSettings({
                                                  extraWordRerollsPerPlayer: n,
                                                });
                                              }}
                                              className={`min-h-[44px] py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm transition-colors cursor-pointer ${
                                                active
                                                  ? 'bg-sun text-ink'
                                                  : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                              }`}
                                            >
                                              {n}
                                            </button>
                                          );
                                        })}
                                      </div>
                                      <p className="text-xs font-bold text-slate-600 leading-snug">
                                        Además del cambio gratuito por turno,
                                        cada jugador tendrá esta cantidad de
                                        cambios extra durante toda la partida.
                                      </p>
                                    </div>

                                    <div className="space-y-2">
                                      <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                        <Palette className="w-3.5 h-3.5" /> Bonus por detalle
                                      </div>
                                      <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                          type="button"
                                          disabled={!isHost}
                                          aria-pressed={
                                            state.settings
                                              .detailBonusEnabled !== false
                                          }
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({
                                              detailBonusEnabled: true,
                                            });
                                          }}
                                          className={`min-h-[44px] px-2 py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-xs transition-colors cursor-pointer ${
                                            state.settings
                                              .detailBonusEnabled !== false
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          Activado
                                        </button>
                                        <button
                                          type="button"
                                          disabled={!isHost}
                                          aria-pressed={
                                            state.settings
                                              .detailBonusEnabled === false
                                          }
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            onUpdateSettings({
                                              detailBonusEnabled: false,
                                            });
                                          }}
                                          className={`min-h-[44px] px-2 py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-xs transition-colors cursor-pointer ${
                                            state.settings
                                              .detailBonusEnabled === false
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          Desactivado
                                        </button>
                                      </div>
                                      <p className="text-xs font-bold text-slate-600 leading-snug">
                                        El dibujante gana hasta +80 pts extra
                                        por colores distintos, trazos y
                                        rellenos cuando su palabra es adivinada.
                                      </p>
                                    </div>
                                  </div>
                                )}

                                {/* Theme Packs & Categories */}
                                <div className="space-y-2.5 pt-2 border-t-2 border-slate-100">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                      <Tag className="w-3.5 h-3.5" /> Categorías y Paquetes
                                    </div>
                                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 border border-ink text-xs font-extrabold text-indigo-950">
                                      {isAllCategories
                                        ? `Todas (${totalAvailableWords} palabras)`
                                        : `${state.settings.selectedCategories.length} cat. · ${selectedWordsCount} palabras`}
                                    </span>
                                    <button
                                      type="button"
                                      aria-expanded={showPacks}
                                      onClick={() => {
                                        soundFX.playButtonClick();
                                        setShowPacks((v) => !v);
                                      }}
                                      className="hidden compact:inline-flex min-h-11 px-3 items-center gap-1.5 rounded-xl border-2 border-ink bg-slate-50 text-xs font-extrabold cursor-pointer"
                                    >
                                      {showPacks ? 'Ocultar' : 'Elegir'}
                                      <ChevronDown
                                        className={`w-4 h-4 transition-transform ${showPacks ? 'rotate-180' : ''}`}
                                      />
                                    </button>
                                  </div>

                                  <div
                                    className={`flex-wrap gap-1.5 ${showPacks ? 'flex' : 'flex compact:hidden'}`}
                                  >
                                    {visiblePacks.map((pack) => {
                                      const active = isPackActive(pack.categories);
                                      return (
                                        <button
                                          key={pack.id}
                                          type="button"
                                          disabled={!isHost}
                                          onClick={() => handleSelectPack(pack.categories)}
                                          className={`px-3 py-1.5 rounded-xl border-2 border-ink font-extrabold text-xs flex items-center gap-1.5 transition-colors cursor-pointer ${
                                            active
                                              ? 'bg-sun text-ink'
                                              : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                          }`}
                                        >
                                          <span>{pack.emoji}</span>
                                          <span>{pack.label}</span>
                                        </button>
                                      );
                                    })}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        soundFX.playButtonClick();
                                        setShowAllCategories((v) => !v);
                                      }}
                                      className="px-3 py-1.5 rounded-xl border-2 border-dashed border-ink bg-white text-xs font-extrabold text-indigo-900 cursor-pointer hover:bg-indigo-50"
                                    >
                                      {showAllCategories
                                        ? 'Ocultar categorías'
                                        : `Personalizar (${state.availableCategories.length})`}
                                    </button>
                                  </div>

                                  {showAllCategories && (
                                    <div className="p-3 rounded-2xl bg-indigo-50/70 border-2 border-ink flex flex-wrap gap-1.5">
                                      {state.availableCategories.map((cat) => {
                                        const selected =
                                          !isAllCategories && selectedSet.has(cat.name);
                                        return (
                                          <button
                                            key={cat.name}
                                            type="button"
                                            disabled={!isHost}
                                            onClick={() => handleToggleCategory(cat.name)}
                                            className={`px-2.5 py-1 rounded-xl border-2 border-ink text-xs font-extrabold transition-colors cursor-pointer ${
                                              selected
                                                ? 'bg-sun text-ink'
                                                : 'bg-white text-slate-700 hover:bg-amber-50'
                                            }`}
                                          >
                                            {cat.name}{' '}
                                            <span className="opacity-65">({cat.total})</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {!isAllCategories &&
                                    selectedWordsCount < state.settings.totalRounds * 2 && (
                                      <p className="text-xs font-bold text-amber-700 bg-amber-50 px-3 py-1.5 rounded-xl border border-amber-300">
                                        Esta selección tiene pocas palabras ({selectedWordsCount}) para {state.settings.totalRounds} rondas; podrían repetirse o mezclarse si es necesario.
                                      </p>
                                    )}
                                </div>

                                <button
                                  type="button"
                                  aria-expanded={showAdvanced}
                                  onClick={() => {
                                    soundFX.playButtonClick();
                                    setShowAdvanced((v) => !v);
                                  }}
                                  className="w-full min-h-[44px] px-4 py-2 rounded-2xl border-2 border-ink bg-slate-50 hover:bg-slate-100 text-left flex items-center justify-between gap-3 cursor-pointer"
                                >
                                  <span>
                                    <span className="block font-display font-bold text-sm">
                                      Más ajustes
                                    </span>
                                    <span className="block text-xs font-bold text-slate-600">
                                      {state.settings.gameMode === 'telephone'
                                        ? 'Palabras personalizadas'
                                        : 'Avance de ronda, cambios extra, bonus y palabras propias'}
                                    </span>
                                  </span>
                                  <ChevronDown
                                    className={`w-5 h-5 shrink-0 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                                  />
                                </button>

                                {/* Custom words */}
                                {showAdvanced && (
                                <div className="space-y-2 pt-2 border-t-2 border-slate-100">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="text-xs font-extrabold uppercase text-slate-600 flex items-center gap-1.5">
                                      <PenLine className="w-3.5 h-3.5" /> Palabras personalizadas
                                    </div>
                                    <span className="px-2.5 py-0.5 rounded-full bg-indigo-100 border border-ink text-xs font-extrabold text-indigo-950">
                                      {state.settings.customWordsCount >= 2
                                        ? `${state.settings.customWordsCount} palabras activas`
                                        : 'Desactivado'}
                                    </span>
                                  </div>
                                  {isHost ? (
                                    <>
                                      <textarea
                                        value={
                                          customDraft ??
                                          state.settings.customWords.join('\n')
                                        }
                                        onChange={(e) => setCustomDraft(e.target.value)}
                                        rows={4}
                                        placeholder={'Una palabra por línea o separadas por comas.\nEj: Jefe, Café, Reunión, Impresora'}
                                        className="w-full p-2.5 rounded-xl border-2 border-ink bg-white text-sm font-bold text-slate-800 resize-y"
                                      />
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            soundFX.playOptionSelect();
                                            const words = (customDraft ?? state.settings.customWords.join('\n'))
                                              .split(/[\n,;]+/)
                                              .map((w) => w.trim())
                                              .filter(Boolean);
                                            onUpdateSettings({ customWords: words });
                                            setCustomDraft(null);
                                          }}
                                          className="px-3 py-1.5 rounded-xl border-2 border-ink bg-mint text-xs font-extrabold text-ink cursor-pointer"
                                        >
                                          Guardar lista
                                        </button>
                                        {state.settings.customWordsCount > 0 && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              soundFX.playOptionSelect();
                                              onUpdateSettings({ customWords: [] });
                                              setCustomDraft(null);
                                            }}
                                            className="px-3 py-1.5 rounded-xl border-2 border-ink bg-white text-xs font-extrabold text-slate-700 cursor-pointer"
                                          >
                                            Borrar lista
                                          </button>
                                        )}
                                      </div>
                                      <p className="text-xs font-bold text-slate-600">
                                        Mínimo 2 palabras (2–12 letras, máx. 100). Si hay lista, se usa solo esa y se ignoran las categorías. Solo tú ves la lista.
                                      </p>
                                    </>
                                  ) : (
                                    state.settings.customWordsCount >= 2 && (
                                      <p className="text-xs font-bold text-slate-600">
                                        El anfitrión definió una lista propia para esta sala.
                                      </p>
                                    )
                                  )}
                                </div>
                                )}
                              </>
                              )}
                              </div>

                              {/* Start action: always reachable at the bottom of the screen */}
                                <div className="lobby-start sticky bottom-3 z-30 arcade-card-sm rounded-3xl p-2">
                                  {isHost ? (
                                    <button
                                      type="button"
                                      disabled={!readyToStart}
                                      onClick={() => {
                                        soundFX.playConfirm();
                                        onStartGame();
                                      }}
                                      className="arcade-btn w-full min-h-[52px] px-3 py-3 rounded-2xl bg-mint text-ink font-display font-bold text-lg sm:text-xl flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                      <Play className="w-6 h-6 fill-current" />
                                      {readyToStart
                                      ? `¡Empezar Partida! (${state.players.length} jugadores)`
                  : state.settings.gameMode === 'collaborative'
                    ? 'Modo Colaborativo necesita al menos 3 jugadores...'
                    : 'Esperando al menos 2 jugadores...'}
                                    </button>
                                  ) : (
                                    <div className="w-full px-3 py-3 rounded-2xl bg-indigo-50 text-center text-sm sm:text-base font-extrabold text-indigo-950">
                                      Esperando a que {state.players[0]?.nickname} inicie la partida...
                                    </div>
                                  )}
                                </div>
                            </div>
                            <Presence>
                            {showAvatarEditor && meMember && (
                              <AvatarEditorModal
                                nickname={meMember.nickname}
                                initialColor={meMember.avatarColor}
                                initialAvatar={meMember.avatar}
                                onSave={onUpdateAvatar}
                                onClose={() => setShowAvatarEditor(false)}
                              />
                            )}
                            </Presence>
                          </div>
                          );
};
