import React, { useEffect, useState } from 'react';
import { Brush, Download, Eye, LogIn, LogOut, Pencil, Search, ShieldCheck, Sparkles, Swords, Trophy, Tv, Users, X, Zap } from 'lucide-react';
import { AVATAR_COLORS, PlayerAvatar } from '@drawsomething/shared';
import { AuthUser } from '../api/authApi';
import { AudioControls } from './AudioControls';
import { AvatarEditorModal } from './AvatarEditorModal';
import { AccountProfileModal } from './AccountProfileModal';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import {
  loadSavedAvatar,
  loadUseGooglePhotoPreference,
  makeGoogleAvatar,
  saveAvatar,
  saveUseGooglePhotoPreference,
} from '../utils/avatarStorage';
import { CookieNotice } from './CookieNotice';
import { Presence } from './Presence';
import { soundFX } from '../utils/sound';
import { usePwaInstall } from '../utils/pwa';

interface HomeScreenProps {
  initialRoomCode?: string;
  inviteRoomCode?: string;
  inviteAsSpectator?: boolean;
  canSpectateRoomCode?: string | null;
  loading: boolean;
  error: string | null;
  onCreateRoom: (nickname: string, avatarColor: string, avatar: PlayerAvatar) => void;
  onFindPublicMatch?: (nickname: string, avatarColor: string, avatar: PlayerAvatar) => void;
  publicWins?: number;
  onOpenTeamBattle?: () => void;
  onJoinRoom: (
    roomCode: string,
    nickname: string,
    avatarColor: string,
    asSpectator?: boolean,
    avatar?: PlayerAvatar
  ) => void;
  onDismissInvite?: () => void;
  onOpenAdmin?: () => void;
  authUser?: AuthUser | null;
  authGoogleConfigured?: boolean;
  onGoogleLogin?: () => void;
  onLogout?: () => void;
  musicEnabled: boolean;
  musicVolume: number;
  sfxMuted: boolean;
  onToggleMusic: () => void;
  onChangeMusicVolume: (volume: number) => void;
  onToggleSfx: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  initialRoomCode = '',
  inviteRoomCode = '',
  inviteAsSpectator = false,
  canSpectateRoomCode = null,
  loading,
  error,
  onCreateRoom,
  onFindPublicMatch,
  publicWins = 0,
  onOpenTeamBattle,
  onJoinRoom,
  onDismissInvite,
  onOpenAdmin,
  authUser = null,
  authGoogleConfigured = false,
  onGoogleLogin,
  onLogout,
  musicEnabled,
  musicVolume,
  sfxMuted,
  onToggleMusic,
  onChangeMusicVolume,
  onToggleSfx,
}) => {
  const [nickname, setNickname] = useState(
    () =>
      sessionStorage.getItem('drawsomething_nick') ||
      localStorage.getItem('drawsomething_nick') ||
      ''
  );
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [avatarColor, setAvatarColor] = useState<string>(
    () =>
      sessionStorage.getItem('drawsomething_color') ||
      localStorage.getItem('drawsomething_color') ||
      AVATAR_COLORS[0]
  );
  const [customAvatar, setCustomAvatar] = useState<PlayerAvatar>(() =>
    loadSavedAvatar()
  );
  const [useGooglePhoto, setUseGooglePhoto] = useState(() =>
    loadUseGooglePhotoPreference()
  );
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const pwaInstall = usePwaInstall();
  const googlePhotoUrl = authUser?.picture?.trim() || '';
  const effectiveAvatar: PlayerAvatar =
    authUser && googlePhotoUrl && useGooglePhoto
      ? makeGoogleAvatar(googlePhotoUrl)
      : customAvatar;
  const editorInitialAvatar =
    effectiveAvatar.mode === 'google' ? customAvatar : effectiveAvatar;

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode.toUpperCase());
    }
  }, [initialRoomCode]);

  useEffect(() => {
    if (authUser && !nickname.trim()) {
      setNickname(authUser.name.slice(0, 18));
    }
  }, [authUser, nickname]);

  const handleToggleGooglePhoto = (enabled: boolean) => {
    soundFX.playToggle(enabled);
    setUseGooglePhoto(enabled);
    saveUseGooglePhotoPreference(enabled);
  };

  const validateNickname = (): string | null => {
    const clean = nickname.trim();
    if (clean.length < 2) {
      soundFX.playError();
      setLocalError('Escribe un apodo de al menos 2 letras.');
      return null;
    }
    setLocalError(null);
    sessionStorage.setItem('drawsomething_nick', clean);
    return clean;
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = validateNickname();
    if (!clean) return;
    soundFX.playConfirm();
    onCreateRoom(clean, avatarColor, effectiveAvatar);
  };

  const handleFindPublicMatch = () => {
    if (!onFindPublicMatch) return;
    const clean = validateNickname();
    if (!clean) return;
    soundFX.playConfirm();
    onFindPublicMatch(clean, avatarColor, effectiveAvatar);
  };

  const handleJoin = (e: React.FormEvent, asSpectator = false) => {
    e.preventDefault();
    const clean = validateNickname();
    if (!clean) return;
    const code = roomCode.trim().toUpperCase();
    if (code.length < 4) {
      soundFX.playError();
      setLocalError('Ingresa el código de sala válido.');
      return;
    }
    soundFX.playConfirm();
    onJoinRoom(code, clean, avatarColor, asSpectator, effectiveAvatar);
  };

  const handleInviteJoin = (e: React.FormEvent, asSpectator = inviteAsSpectator) => {
    e.preventDefault();
    const clean = validateNickname();
    if (!clean || !inviteRoomCode) return;
    soundFX.playConfirm();
    onJoinRoom(inviteRoomCode, clean, avatarColor, asSpectator, effectiveAvatar);
  };

  const handleSpectateFallback = () => {
    if (!canSpectateRoomCode) return;
    const clean = nickname.trim().length >= 2 ? nickname.trim() : 'Espectador';
    soundFX.playConfirm();
    onJoinRoom(canSpectateRoomCode, clean, avatarColor, true, effectiveAvatar);
  };

  const shownError = localError || error;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 py-8">
      <div className="w-full max-w-xl space-y-6">
        {/* Audio Bar */}
        <div className="flex items-center justify-end gap-2">
          {pwaInstall.canInstall && (
            <button
              type="button"
              onClick={() => {
                soundFX.playConfirm();
                void pwaInstall.install();
              }}
              className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-ink font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Instalar app
            </button>
          )}
          <AudioControls
            musicEnabled={musicEnabled}
            musicVolume={musicVolume}
            sfxMuted={sfxMuted}
            onToggleMusic={onToggleMusic}
            onChangeMusicVolume={onChangeMusicVolume}
            onToggleSfx={onToggleSfx}
          />
        </div>

        {/* Hero Title */}
        <div className="text-center space-y-2 animate-pop-in">

          <h1 className="text-5xl sm:text-6xl font-bold text-white drop-shadow-[0_5px_0_var(--color-ink)] tracking-tight">
            Dibuja<span className="text-sun">Ya!</span>
          </h1>
          <p className="text-white font-bold text-base sm:text-lg max-w-md mx-auto">
            Elige una de 2 palabras, dibújala en vivo y reta a tus amigos a
            descifrar las letras tipo Scrabble.
          </p>
        </div>

        {/* Main Arcade Card: player profile */}
        <div className="arcade-card rounded-3xl p-6 sm:p-8 space-y-6">
          {/* Nickname & Avatar */}
          <div className="space-y-3">
            <label className="block text-sm font-extrabold uppercase tracking-wide text-indigo-950">
              Tu apodo y color
            </label>
            <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
              <div className="flex items-center gap-3 flex-1">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playButtonClick();
                    setShowAvatarEditor(true);
                  }}
                  title="Personalizar avatar"
                  className="relative group cursor-pointer shrink-0"
                >
                  <PlayerAvatarBadge
                    nickname={nickname}
                    avatarColor={avatarColor}
                    avatar={effectiveAvatar}
                    size="lg"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-sun border-2 border-ink flex items-center justify-center">
                    <Pencil className="w-2.5 h-2.5 text-ink" />
                  </span>
                </button>
                <input
                  type="text"
                  maxLength={18}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Ej. Picasso99"
                  className="w-full px-4 py-3 rounded-2xl border-[3px] border-ink bg-indigo-50/70 font-bold text-lg focus:outline-none focus:bg-white focus:ring-4 focus:ring-sun/60"
                />
              </div>
              <div className="flex items-center gap-1.5 justify-center">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setAvatarColor(c);
                    }}
                    className={`w-8 h-8 rounded-full border-[3px] border-ink transition-transform ${avatarColor === c
                      ? 'scale-115 ring-3 ring-sun'
                      : 'opacity-80 hover:scale-105'
                      }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          {(authUser || (authGoogleConfigured && onGoogleLogin)) && (
            <div className="rounded-2xl border-2 border-ink bg-indigo-50/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
              {authUser ? (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    <PlayerAvatarBadge
                      nickname={authUser.name}
                      avatarColor={avatarColor}
                      avatar={effectiveAvatar}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="font-display font-bold text-sm text-ink truncate">
                        {authUser.name}
                      </div>
                      <div className="text-xs font-bold text-slate-600 truncate">
                        {authUser.email}
                      </div>
                      <div className="text-xs font-extrabold text-indigo-950">
                        {authUser.stats.wins} victorias · {authUser.stats.matchesPlayed} partidas · {authUser.stats.totalPoints} pts
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playButtonClick();
                        setShowAccountModal(true);
                      }}
                      className="arcade-btn min-h-[40px] px-3 py-2 rounded-xl bg-white text-ink font-display font-bold text-xs cursor-pointer"
                    >
                      Mi perfil
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        soundFX.playBack();
                        onLogout?.();
                      }}
                      className="arcade-btn min-h-[40px] px-3 py-2 rounded-xl bg-rose-100 text-rose-800 font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Cerrar sesión
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <div className="font-display font-bold text-sm text-ink">
                      Guardar tu progreso
                    </div>
                    <div className="text-xs font-bold text-slate-600">
                      Entra con Google para guardar tus estadísticas y usar tu foto de perfil.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      soundFX.playConfirm();
                      onGoogleLogin?.();
                    }}
                    className="arcade-btn min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-ink font-display font-bold text-sm flex items-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    Iniciar sesión con Google
                  </button>
                </>
              )}
            </div>
          )}

          {shownError && (
            <div className="p-3 rounded-2xl bg-rose-100 border-[2.5px] border-rose-600 text-rose-800 font-extrabold text-sm text-center space-y-2">
              <div>{shownError}</div>
              {canSpectateRoomCode && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSpectateFallback}
                  className="arcade-btn px-4 py-2 rounded-xl bg-sun text-ink font-display font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Eye className="w-4 h-4" />
                  Entrar como Espectador / TV
                </button>
              )}
            </div>
          )}
        </div>

        {/* Public random matchmaking */}
        {onFindPublicMatch && (
          <div className="arcade-card rounded-3xl p-5 bg-gradient-to-br from-sky-50 via-white to-emerald-50 space-y-4 animate-pop-in">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-brand border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
                <Search className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-mint text-ink border-2 border-ink text-xs font-extrabold uppercase tracking-wider">
                  Partidas Online 1v1
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                  Partida Pública
                </h2>
                <p className="text-xs sm:text-sm font-bold text-slate-600">
                  Pulsa buscar partida y te emparejaremos al azar con otro jugador
                  para una partida clásica 1v1. Sin códigos ni invitaciones.
                </p>
              </div>
            </div>
            {publicWins > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border-2 border-ink text-xs font-extrabold text-ink">
                <Trophy className="w-3.5 h-3.5 text-amber-600" />
                Victorias públicas de la sesión: {publicWins}
              </div>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={handleFindPublicMatch}
              className="arcade-btn w-full min-h-[52px] py-3 px-4 rounded-2xl bg-brand text-white font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Search className="w-5 h-5" />
              {loading ? 'Conectando...' : 'Buscar partida'}
            </button>
          </div>
        )}

        {/* Custom / private rooms */}
        <div className="arcade-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-amber-100 border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
              <Brush className="w-6 h-6 text-coral" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                Salas personalizadas
              </h2>
              <p className="text-xs sm:text-sm font-bold text-slate-600">
                Crea una sala privada o únete con un código para jugar con tus
                amigos.
              </p>
            </div>
          </div>

          {/* Create or Join */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <form onSubmit={handleCreate} className="flex flex-col justify-between p-4 rounded-2xl bg-amber-50 border-[3px] border-ink space-y-3">
              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <Brush className="w-5 h-5 text-coral" />
                  Nueva Sala
                </h3>
                <p className="text-xs font-bold text-slate-600 mt-1">
                  Crea una partida privada y comparte el código o enlace.
                </p>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="arcade-btn w-full py-3 px-4 rounded-2xl bg-sun text-ink font-display font-bold text-lg cursor-pointer"
              >
                {loading ? 'Conectando...' : 'Crear Sala'}
              </button>
            </form>

            <form onSubmit={handleJoin} className="flex flex-col justify-between p-4 rounded-2xl bg-sky-50 border-[3px] border-ink space-y-3">
              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <Users className="w-5 h-5 text-brand" />
                  Unirse a Sala
                </h3>
                <input
                  type="text"
                  maxLength={8}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="CÓDIGO (ej. K7M2PX)"
                  className="mt-2 w-full px-3 py-2 rounded-xl border-[2.5px] border-ink bg-white font-display font-bold text-center tracking-widest uppercase focus:outline-none focus:ring-3 focus:ring-brand/40"
                />
              </div>
              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="arcade-btn w-full py-3 px-4 rounded-2xl bg-mint text-ink font-display font-bold text-lg cursor-pointer"
                >
                  {loading ? 'Entrando...' : 'Entrar a Jugar'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={(e) => handleJoin(e, true)}
                  className="arcade-btn w-full py-2 px-3 rounded-xl bg-white text-indigo-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Tv className="w-3.5 h-3.5 text-brand" />
                  Ver como Espectador / TV
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Local 2-team battle mode */}
        {onOpenTeamBattle && (
          <div className="arcade-card rounded-3xl p-5 bg-gradient-to-br from-rose-50 via-white to-sky-50 space-y-4 animate-pop-in">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-sun border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
                <Swords className="w-6 h-6 text-ink" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-coral text-ink border-2 border-ink text-xs font-extrabold uppercase tracking-wider">
                  Nuevo · 1 solo dispositivo
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                  Batalla de 2 Equipos
                </h2>
                <p className="text-xs sm:text-sm font-bold text-slate-600">
                  Dos equipos pasan el dispositivo, alternan turnos entre sus
                  jugadores y suman puntos con bonus por velocidad. Mira el
                  marcador después de cada dibujo, sin avances automáticos.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                soundFX.playConfirm();
                onOpenTeamBattle();
              }}
              className="arcade-btn w-full min-h-[52px] py-3 px-4 rounded-2xl bg-sun text-ink font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Swords className="w-5 h-5" />
              Jugar Batalla de 2 Equipos
            </button>
          </div>
        )}

        {/* How to play pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-coral-dark text-sm">
              1. Elige 1 de 2
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              Fácil (+100 pts) o Difícil (+200 pts)
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-brand-dark text-sm">
              2. Dibuja en vivo
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              5 lápices, relleno, borrador y colores
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-mint-dark text-sm flex items-center justify-center gap-1">
              <Zap className="w-3.5 h-3.5" />
              3. Adivina Scrabble
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              12 fichas revueltas + bomba de ayuda
            </p>
          </div>
        </div>

        {onOpenAdmin && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                onOpenAdmin();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/15 hover:bg-white/25 text-white border-2 border-white/30 font-display font-bold text-xs sm:text-sm transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4 text-sun" />
              Administrar palabras
            </button>
          </div>
        )}

        <CookieNotice />
      </div>

      {/* Mini Modal for Invite Link */}
      {inviteRoomCode && (
        <div className="fixed inset-0 z-50 bg-ink/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleInviteJoin}
            className="arcade-card rounded-3xl p-6 max-w-sm w-full space-y-4 animate-pop-in relative bg-white"
          >
            {onDismissInvite && (
              <button
                type="button"
                aria-label="Cerrar invitación"
                onClick={() => {
                  soundFX.playBack();
                  onDismissInvite();
                }}
                className="absolute top-4 right-4 p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-ink text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            <div className="text-center space-y-1.5 pt-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-sun border-2 border-ink font-display font-bold text-xs uppercase">
                <Users className="w-3.5 h-3.5" />
                Invitación a Sala {inviteRoomCode}
              </div>
              <h2 className="font-display text-2xl font-bold text-ink">
                ¡Pon tu apodo para entrar!
              </h2>
            </div>

            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    soundFX.playButtonClick();
                    setShowAvatarEditor(true);
                  }}
                  title="Personalizar avatar"
                  className="relative cursor-pointer shrink-0"
                >
                  <PlayerAvatarBadge
                    nickname={nickname}
                    avatarColor={avatarColor}
                    avatar={effectiveAvatar}
                    size="lg"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-sun border-2 border-ink flex items-center justify-center">
                    <Pencil className="w-2.5 h-2.5 text-ink" />
                  </span>
                </button>
                <input
                  type="text"
                  autoFocus
                  maxLength={18}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Tu apodo (ej. Sofi)"
                  className="w-full px-3.5 py-2.5 rounded-2xl border-[3px] border-ink bg-indigo-50/70 font-bold text-base focus:outline-none focus:bg-white focus:ring-4 focus:ring-sun/60"
                />
              </div>

              <div className="flex items-center justify-center gap-2">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${c}`}
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setAvatarColor(c);
                    }}
                    className={`w-7 h-7 rounded-full border-[2.5px] border-ink transition-transform cursor-pointer ${avatarColor === c
                      ? 'scale-115 ring-3 ring-sun'
                      : 'opacity-80 hover:scale-105'
                      }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {shownError && (
              <div className="p-2.5 rounded-xl bg-rose-100 border-2 border-rose-600 text-rose-800 font-extrabold text-xs text-center">
                {shownError}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="arcade-btn w-full py-3.5 px-4 rounded-2xl bg-mint text-ink font-display font-bold text-lg cursor-pointer"
            >
              {loading
                ? 'Entrando a la sala...'
                : inviteAsSpectator
                  ? 'Entrar como Espectador'
                  : '¡Entrar a la Sala!'}
            </button>
            {!inviteAsSpectator && (
              <button
                type="button"
                disabled={loading}
                onClick={(e) => handleInviteJoin(e, true)}
                className="arcade-btn w-full py-2.5 px-4 rounded-xl bg-indigo-50 text-indigo-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Tv className="w-4 h-4 text-brand" />
                Entrar como Espectador / TV
              </button>
            )}
          </form>
        </div>
      )}

      {showAvatarEditor && (
        <AvatarEditorModal
          nickname={nickname}
          initialColor={avatarColor}
          initialAvatar={editorInitialAvatar}
          onSave={({ avatarColor: nextColor, avatar: nextAvatar }) => {
            setAvatarColor(nextColor);
            setCustomAvatar(nextAvatar);
            saveAvatar(nextAvatar);
            setUseGooglePhoto(false);
            saveUseGooglePhotoPreference(false);
          }}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}

      <Presence>
      {showAccountModal && authUser && (
        <AccountProfileModal
          user={authUser}
          avatarColor={avatarColor}
          avatar={effectiveAvatar}
          useGooglePhoto={useGooglePhoto && Boolean(googlePhotoUrl)}
          hasGooglePicture={Boolean(googlePhotoUrl)}
          onToggleGooglePhoto={handleToggleGooglePhoto}
          onLogout={() => {
            setShowAccountModal(false);
            onLogout?.();
          }}
          onClose={() => setShowAccountModal(false)}
        />
      )}
      </Presence>
    </div>
  );
};
