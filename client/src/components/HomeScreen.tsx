import React, { useEffect, useRef, useState } from 'react';
import { Brush, Download, Eye, LogIn, Pencil, Search, ShieldCheck, Sparkles, Swords, Trophy, Tv, Users, X, Zap } from 'lucide-react';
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
import { colorName } from '../utils/colorNames';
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
  publicMatchmakingEnabled?: boolean;
  maintenanceMessage?: string;
  activeSeasonLabel?: string;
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
  publicMatchmakingEnabled = true,
  maintenanceMessage = '',
  activeSeasonLabel = '',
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
  const [localError, setLocalError] = useState<{
    field: 'nickname' | 'code';
    message: string;
  } | null>(null);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const inviteNicknameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);
  const serverErrorRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (error) serverErrorRef.current?.scrollIntoView({ block: 'center' });
  }, [error]);

  /** Shows the message next to its field and leaves the field ready to type in. */
  const showFieldError = (
    field: 'nickname' | 'code',
    message: string,
    input: HTMLInputElement | null
  ) => {
    soundFX.playError();
    setLocalError({ field, message });
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: 'center' });
  };

  const handleToggleGooglePhoto = (enabled: boolean) => {
    soundFX.playToggle(enabled);
    setUseGooglePhoto(enabled);
    saveUseGooglePhotoPreference(enabled);
  };

  const validateNickname = (): string | null => {
    const clean = nickname.trim();
    if (clean.length < 2) {
      showFieldError(
        'nickname',
        'Escribe un apodo de al menos 2 letras.',
        inviteRoomCode ? inviteNicknameRef.current : nicknameRef.current
      );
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
    if (!onFindPublicMatch || !publicMatchmakingEnabled) return;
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
      showFieldError('code', 'Escribe un código de sala válido.', codeRef.current);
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

  const nicknameError =
    localError?.field === 'nickname' ? localError.message : null;
  const codeError = localError?.field === 'code' ? localError.message : null;

  const changeNickname = (value: string) => {
    setNickname(value);
    if (nicknameError) setLocalError(null);
  };

  return (
    <div className="wide-short-page min-h-screen flex flex-col items-center justify-center p-4 py-6">
      <div className="w-full max-w-xl wide:max-w-5xl space-y-5 flat:space-y-2">
        {(maintenanceMessage || activeSeasonLabel) && (
          <div className="space-y-2">
            {activeSeasonLabel && (
              <div className="arcade-card-sm rounded-2xl px-4 py-2.5 bg-sun text-ink font-display font-bold text-sm text-center">
                🎉 {activeSeasonLabel}
              </div>
            )}
            {maintenanceMessage && (
              <div
                role="status"
                className="arcade-card-sm rounded-2xl px-4 py-3 bg-amber-100 text-amber-950 font-extrabold text-sm text-center"
              >
                {maintenanceMessage}
              </div>
            )}
          </div>
        )}
        {/* Account and audio */}
        <div className="flex flex-wrap items-center gap-2">
          {authUser ? (
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                setShowAccountModal(true);
              }}
              aria-label={`Mi perfil: ${authUser.name}`}
              className="arcade-btn min-h-[44px] pl-1.5 pr-3 py-1 rounded-xl bg-white text-ink font-display font-bold text-xs flex items-center gap-2 cursor-pointer"
            >
              <PlayerAvatarBadge
                nickname={authUser.name}
                avatarColor={avatarColor}
                avatar={effectiveAvatar}
                size="sm"
              />
              <span className="max-w-20 truncate">{authUser.name.split(' ')[0]}</span>
            </button>
          ) : (
            authGoogleConfigured &&
            onGoogleLogin && (
              <button
                type="button"
                onClick={() => {
                  soundFX.playConfirm();
                  onGoogleLogin();
                }}
                aria-label="Entrar con Google"
                title="Entra con Google para guardar tus estadísticas"
                className="arcade-btn min-h-[44px] px-3 py-2 rounded-xl bg-white text-ink font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Entrar
                <span className="hidden roomy:inline">con Google</span>
              </button>
            )
          )}
          {/* On phones lying on their side the title goes in this row */}
          <h1 className="hidden flat:block flex-1 text-center text-3xl font-bold text-white drop-shadow-[0_3px_0_var(--color-ink)] tracking-tight">
            Dibuja<span className="text-sun">Ya!</span>
          </h1>
          <div className="ml-auto flat:ml-0 flex items-center gap-2">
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
              Instalar
              <span className="hidden roomy:inline">app</span>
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
        </div>

        {/* Hero Title */}
        <div className="text-center space-y-2 animate-pop-in flat:hidden">
          <h1 className="text-5xl sm:text-6xl font-bold text-white drop-shadow-[0_5px_0_var(--color-ink)] tracking-tight">
            Dibuja<span className="text-sun">Ya!</span>
          </h1>
          <p className="text-white font-bold text-base sm:text-lg max-w-md mx-auto">
            Elige una de 2 palabras, dibújala en vivo y reta a tus amigos a
            descifrar las letras tipo Scrabble.
          </p>
        </div>

        {/* One column on phones; two where there is width for them. The columns
            dissolve on phones so that the cards can be put in their own order. */}
        <div className="flex flex-col gap-5 wide:grid wide:grid-cols-2 wide:items-start flat:gap-2">
        <div className="contents wide:flex wide:flex-col wide:gap-5 wide:min-w-0 flat:gap-2">
        {/* Player profile */}
        <div className="arcade-card rounded-3xl p-4 space-y-2 flat:p-2.5">
          <label
            htmlFor="home-nickname"
            className="block text-xs font-extrabold uppercase tracking-wide text-indigo-950 flat:sr-only"
          >
            Tu apodo y avatar
          </label>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                soundFX.playButtonClick();
                setShowAvatarEditor(true);
              }}
              aria-label="Cambiar avatar y color"
              title="Cambiar avatar y color"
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
              id="home-nickname"
              ref={nicknameRef}
              type="text"
              maxLength={18}
              value={nickname}
              onChange={(e) => changeNickname(e.target.value)}
              placeholder="Ej. Picasso99"
              aria-invalid={Boolean(nicknameError)}
              aria-describedby={nicknameError ? 'home-nickname-error' : undefined}
              className={`w-full min-w-0 px-4 py-2.5 rounded-2xl border-[3px] font-bold text-lg focus:outline-none focus:ring-4 ${
                nicknameError
                  ? 'border-rose-600 bg-rose-50 focus:ring-rose-300'
                  : 'border-ink bg-indigo-50/70 focus:bg-white focus:ring-sun/60'
              }`}
            />
          </div>
          {nicknameError && (
            <p
              id="home-nickname-error"
              role="alert"
              className="text-sm font-extrabold text-rose-800"
            >
              {nicknameError}
            </p>
          )}
          {error && (
            <div
              ref={serverErrorRef}
              role="alert"
              className="p-3 rounded-2xl bg-rose-100 border-[2.5px] border-rose-600 text-rose-800 font-extrabold text-sm text-center space-y-2"
            >
              <div>{error}</div>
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
          <div className="arcade-card rounded-3xl p-5 ring-4 ring-sun bg-gradient-to-br from-sun-soft via-white to-sky-50 space-y-4 animate-pop-in flat:p-3 flat:space-y-2">
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-brand border-[3px] border-ink shadow-hard-3 flex items-center justify-center">
                <Search className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-mint text-ink border-2 border-ink text-xs font-extrabold uppercase tracking-wider flat:hidden">
                  Juega ya · Online 1v1
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-ink">
                  Partida Pública
                </h2>
                <p className="text-xs sm:text-sm font-bold text-slate-600">
                  Te emparejamos al azar con otro jugador. Sin códigos ni
                  invitaciones.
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
              disabled={loading || !publicMatchmakingEnabled}
              onClick={handleFindPublicMatch}
              className={`arcade-btn w-full min-h-[60px] flat:min-h-[48px] py-3 flat:py-2 px-4 rounded-2xl font-display font-bold text-xl flex items-center justify-center gap-2 ${
                publicMatchmakingEnabled
                  ? 'bg-sun text-ink cursor-pointer'
                  : 'bg-slate-200 text-slate-500 cursor-not-allowed'
              }`}
            >
              <Search className="w-6 h-6" />
              {!publicMatchmakingEnabled
                ? 'Partidas públicas pausadas'
                : loading
                  ? 'Conectando...'
                  : 'Buscar partida'}
            </button>
          </div>
        )}

        {/* How to play pills */}
        <div className="order-1 wide:order-none grid grid-cols-1 sm:grid-cols-3 gap-3 flat:gap-2 text-center">
          <div className="arcade-card-sm rounded-2xl px-3 py-3 bg-white/95">
            <div className="font-display font-bold text-coral-dark text-sm">
              1. Elige 1 de 2
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              Fácil (+100 pts) o Difícil (+200 pts)
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-3 py-3 bg-white/95">
            <div className="font-display font-bold text-brand-dark text-sm">
              2. Dibuja en vivo
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              4 lápices, relleno, borrador y colores
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-3 py-3 bg-white/95">
            <div className="font-display font-bold text-mint-dark text-sm flex items-center justify-center gap-1">
              <Zap className="w-3.5 h-3.5 wide:hidden" />
              3. Adivina Scrabble
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              12 fichas revueltas + bomba de ayuda
            </p>
          </div>
        </div>
        </div>

        <div className="contents wide:flex wide:flex-col wide:gap-5 wide:min-w-0 flat:gap-2">
        {/* Custom / private rooms */}
        <div className="arcade-card rounded-3xl p-5 space-y-4 flat:p-2.5 flat:space-y-0">
          <div className="flex items-start gap-3 flat:hidden">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 flat:grid-cols-1 gap-4 flat:gap-2">
            <form onSubmit={handleCreate} className="flex flex-col flat:flex-row flat:items-center justify-between flat:gap-3 flat:space-y-0 p-4 flat:p-2.5 rounded-2xl bg-amber-50 border-[3px] border-ink space-y-3">
              <div className="flat:flex-1 flat:min-w-0">
                <h3 className="font-display text-xl flat:text-sm font-bold flex items-center gap-2">
                  <Brush className="w-5 h-5 text-coral flat:hidden" />
                  Nueva Sala
                </h3>
                <p className="text-xs font-bold text-slate-600 mt-1 flat:hidden">
                  Crea una partida privada y comparte el código o enlace.
                </p>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="arcade-btn w-full flat:flex-1 flat:min-w-0 min-h-[44px] py-3 flat:py-1.5 px-4 flat:px-2 rounded-2xl bg-amber-100 text-ink font-display font-bold text-lg flat:text-sm cursor-pointer"
              >
                {loading ? 'Conectando...' : 'Crear Sala'}
              </button>
            </form>

            <form onSubmit={handleJoin} className="flex flex-col flat:flex-row flat:items-center justify-between flat:gap-3 flat:space-y-0 p-4 flat:p-2.5 rounded-2xl bg-sky-50 border-[3px] border-ink space-y-3">
              <div className="flat:flex-1 flat:min-w-0">
                <h3 className="font-display text-xl flat:text-sm font-bold flex items-center gap-2">
                  <Users className="w-5 h-5 text-brand flat:hidden" />
                  Unirse a Sala
                </h3>
                <input
                  type="text"
                  maxLength={8}
                  value={roomCode}
                  ref={codeRef}
                  onChange={(e) => {
                    setRoomCode(e.target.value.toUpperCase());
                    if (codeError) setLocalError(null);
                  }}
                  placeholder="Ej. K7M2PX"
                  aria-label="Código de sala"
                  aria-invalid={Boolean(codeError)}
                  aria-describedby={codeError ? 'home-code-error' : undefined}
                  className="mt-2 w-full px-3 flat:px-1 py-2 rounded-xl border-[2.5px] border-ink bg-white font-display font-bold text-center tracking-widest flat:tracking-normal uppercase focus:outline-none focus:ring-3 focus:ring-brand/40"
                />
                {codeError && (
                  <p
                    id="home-code-error"
                    role="alert"
                    className="mt-1.5 text-xs font-extrabold text-rose-800"
                  >
                    {codeError}
                  </p>
                )}
              </div>
              <div className="space-y-2 flat:flex-1 flat:min-w-0">
                <button
                  type="submit"
                  disabled={loading}
                  className="arcade-btn w-full min-h-[44px] py-3 flat:py-1.5 px-4 flat:px-2 rounded-2xl bg-sky-100 text-ink font-display font-bold text-lg flat:text-sm cursor-pointer"
                >
                  {loading ? 'Entrando...' : 'Entrar a Jugar'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={(e) => handleJoin(e, true)}
                  className="arcade-btn w-full min-h-[40px] py-2 px-3 wide:px-1 rounded-xl bg-white text-indigo-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Tv className="w-3.5 h-3.5 text-brand flat:hidden" />
                  <span className="flat:hidden">Ver como Espectador / TV</span>
                  <span className="hidden flat:inline">Ver partida / TV</span>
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
              className="arcade-btn w-full min-h-[52px] py-3 px-4 rounded-2xl bg-rose-100 text-ink font-display font-bold text-lg flat:text-base flex items-center justify-center gap-2 cursor-pointer"
            >
              <Swords className="w-5 h-5" />
              Jugar Batalla de 2 Equipos
            </button>
          </div>
        )}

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
                  ref={inviteNicknameRef}
                  autoFocus
                  aria-label="Tu apodo"
                  aria-invalid={Boolean(nicknameError)}
                  maxLength={18}
                  value={nickname}
                  onChange={(e) => changeNickname(e.target.value)}
                  placeholder="Tu apodo (ej. Sofi)"
                  className="w-full px-3.5 py-2.5 rounded-2xl border-[3px] border-ink bg-indigo-50/70 font-bold text-base focus:outline-none focus:bg-white focus:ring-4 focus:ring-sun/60"
                />
              </div>

              <div className="flex items-center justify-center gap-2">
                {AVATAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Color ${colorName(c)}`}
                    aria-pressed={avatarColor === c}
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

            {(nicknameError || error) && (
              <div role="alert" className="p-2.5 rounded-xl bg-rose-100 border-2 border-rose-600 text-rose-800 font-extrabold text-xs text-center">
                {nicknameError || error}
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

      <Presence>
      {showAvatarEditor && (
        <AvatarEditorModal
          nickname={nickname}
          initialColor={avatarColor}
          initialAvatar={editorInitialAvatar}
          onSave={({ avatarColor: nextColor, avatar: nextAvatar }) => {
            setAvatarColor(nextColor);
            setCustomAvatar(nextAvatar);
            saveAvatar(nextAvatar);
            // Changing only the color keeps the Google photo
            const onlyColor =
              nextColor !== avatarColor &&
              JSON.stringify(nextAvatar) === JSON.stringify(editorInitialAvatar);
            if (onlyColor) return;
            setUseGooglePhoto(false);
            saveUseGooglePhotoPreference(false);
          }}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}
      </Presence>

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
