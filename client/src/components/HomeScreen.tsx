import React, { useEffect, useState } from 'react';
import { Brush, Eye, Pencil, Search, ShieldCheck, Sparkles, Swords, Trophy, Tv, Users, X, Zap } from 'lucide-react';
import { AVATAR_COLORS, PlayerAvatar } from '@drawsomething/shared';
import { AudioControls } from './AudioControls';
import { AvatarEditorModal } from './AvatarEditorModal';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { loadSavedAvatar, saveAvatar } from '../utils/avatarStorage';
import { soundFX } from '../utils/sound';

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
  const [avatar, setAvatar] = useState<PlayerAvatar>(() => loadSavedAvatar());
  const [showAvatarEditor, setShowAvatarEditor] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCode(initialRoomCode.toUpperCase());
    }
  }, [initialRoomCode]);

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
    onCreateRoom(clean, avatarColor, avatar);
  };

  const handleFindPublicMatch = () => {
    if (!onFindPublicMatch) return;
    const clean = validateNickname();
    if (!clean) return;
    soundFX.playConfirm();
    onFindPublicMatch(clean, avatarColor, avatar);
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
    onJoinRoom(code, clean, avatarColor, asSpectator, avatar);
  };

  const handleInviteJoin = (e: React.FormEvent, asSpectator = inviteAsSpectator) => {
    e.preventDefault();
    const clean = validateNickname();
    if (!clean || !inviteRoomCode) return;
    soundFX.playConfirm();
    onJoinRoom(inviteRoomCode, clean, avatarColor, asSpectator, avatar);
  };

  const handleSpectateFallback = () => {
    if (!canSpectateRoomCode) return;
    const clean = nickname.trim().length >= 2 ? nickname.trim() : 'Espectador';
    soundFX.playConfirm();
    onJoinRoom(canSpectateRoomCode, clean, avatarColor, true, avatar);
  };

  const shownError = localError || error;

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 py-8">
      <div className="w-full max-w-xl space-y-6">
        {/* Audio Bar */}
        <div className="flex justify-end">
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
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] text-sm font-extrabold uppercase tracking-wider">
            <Sparkles className="w-4 h-4" />
            Partidas de 2 a 4 jugadores en tiempo real
          </div>
          <h1 className="text-5xl sm:text-6xl font-bold text-white drop-shadow-[0_5px_0_#1E1B4B] tracking-tight">
            Dibuja<span className="text-[#FFBE0B]">Ya!</span>
          </h1>
          <p className="text-indigo-100 font-bold text-base sm:text-lg max-w-md mx-auto">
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
                    avatar={avatar}
                    size="lg"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] flex items-center justify-center">
                    <Pencil className="w-2.5 h-2.5 text-[#1E1B4B]" />
                  </span>
                </button>
                <input
                  type="text"
                  maxLength={18}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Ej. Picasso99"
                  className="w-full px-4 py-3 rounded-2xl border-[3px] border-[#1E1B4B] bg-indigo-50/70 font-bold text-lg focus:outline-none focus:bg-white focus:ring-4 focus:ring-[#FFBE0B]/60"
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
                    className={`w-8 h-8 rounded-full border-[3px] border-[#1E1B4B] transition-transform ${avatarColor === c
                      ? 'scale-115 ring-3 ring-[#FFBE0B]'
                      : 'opacity-80 hover:scale-105'
                      }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          {shownError && (
            <div className="p-3 rounded-2xl bg-rose-100 border-[2.5px] border-rose-600 text-rose-800 font-extrabold text-sm text-center space-y-2">
              <div>{shownError}</div>
              {canSpectateRoomCode && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSpectateFallback}
                  className="arcade-btn px-4 py-2 rounded-xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-sm inline-flex items-center gap-1.5 cursor-pointer"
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
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-[#3A86FF] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center">
                <Search className="w-6 h-6 text-white" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#06D6A0] text-[#1E1B4B] border-2 border-[#1E1B4B] text-[10px] font-extrabold uppercase tracking-wider">
                  Partidas Online 1v1
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
                  Partida Pública
                </h2>
                <p className="text-xs sm:text-sm font-bold text-slate-600">
                  Pulsa buscar partida y te emparejaremos al azar con otro jugador
                  para una partida clásica 1v1. Sin códigos ni invitaciones.
                </p>
              </div>
            </div>
            {publicWins > 0 && (
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100 border-2 border-[#1E1B4B] text-xs font-extrabold text-[#1E1B4B]">
                <Trophy className="w-3.5 h-3.5 text-amber-600" />
                Victorias públicas de la sesión: {publicWins}
              </div>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={handleFindPublicMatch}
              className="arcade-btn w-full min-h-[52px] py-3 px-4 rounded-2xl bg-[#3A86FF] text-white font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Search className="w-5 h-5" />
              {loading ? 'Conectando...' : 'Buscar partida'}
            </button>
          </div>
        )}

        {/* Custom / private rooms */}
        <div className="arcade-card rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 shrink-0 rounded-2xl bg-amber-100 border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center">
              <Brush className="w-6 h-6 text-[#FF4D6D]" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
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
            <form onSubmit={handleCreate} className="flex flex-col justify-between p-4 rounded-2xl bg-amber-50 border-[3px] border-[#1E1B4B] space-y-3">
              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <Brush className="w-5 h-5 text-[#FF4D6D]" />
                  Nueva Sala
                </h3>
                <p className="text-xs font-bold text-slate-600 mt-1">
                  Crea una partida privada y comparte el código o enlace.
                </p>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="arcade-btn w-full py-3 px-4 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-lg cursor-pointer"
              >
                {loading ? 'Conectando...' : 'Crear Sala'}
              </button>
            </form>

            <form onSubmit={handleJoin} className="flex flex-col justify-between p-4 rounded-2xl bg-sky-50 border-[3px] border-[#1E1B4B] space-y-3">
              <div>
                <h3 className="font-display text-xl font-bold flex items-center gap-2">
                  <Users className="w-5 h-5 text-[#3A86FF]" />
                  Unirse a Sala
                </h3>
                <input
                  type="text"
                  maxLength={8}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="CÓDIGO (ej. K7M2PX)"
                  className="mt-2 w-full px-3 py-2 rounded-xl border-[2.5px] border-[#1E1B4B] bg-white font-display font-bold text-center tracking-widest uppercase focus:outline-none focus:ring-3 focus:ring-[#3A86FF]/40"
                />
              </div>
              <div className="space-y-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="arcade-btn w-full py-3 px-4 rounded-2xl bg-[#2EC4B6] text-[#1E1B4B] font-display font-bold text-lg cursor-pointer"
                >
                  {loading ? 'Entrando...' : 'Entrar a Jugar'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={(e) => handleJoin(e, true)}
                  className="arcade-btn w-full py-2 px-3 rounded-xl bg-white text-indigo-950 font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Tv className="w-3.5 h-3.5 text-[#3A86FF]" />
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
              <div className="w-12 h-12 shrink-0 rounded-2xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center">
                <Swords className="w-6 h-6 text-[#1E1B4B]" />
              </div>
              <div className="space-y-1">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF4D6D] text-white border-2 border-[#1E1B4B] text-[10px] font-extrabold uppercase tracking-wider">
                  Nuevo · 1 solo dispositivo
                </div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-[#1E1B4B]">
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
              className="arcade-btn w-full min-h-[52px] py-3 px-4 rounded-2xl bg-[#FFBE0B] text-[#1E1B4B] font-display font-bold text-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              <Swords className="w-5 h-5" />
              Jugar Batalla de 2 Equipos
            </button>
          </div>
        )}

        {/* How to play pills */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-[#FF4D6D] text-sm">
              1. Elige 1 de 2
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              Fácil (+100 pts) o Difícil (+200 pts)
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-[#3A86FF] text-sm">
              2. Dibuja en vivo
            </div>
            <p className="text-xs font-bold text-slate-600 mt-0.5">
              5 lápices, relleno, borrador y colores
            </p>
          </div>
          <div className="arcade-card-sm rounded-2xl px-4 py-3 bg-white/95">
            <div className="font-display font-bold text-[#059669] text-sm flex items-center justify-center gap-1">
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
              <ShieldCheck className="w-4 h-4 text-[#FFBE0B]" />
              Administrar palabras
            </button>
          </div>
        )}
      </div>

      {/* Mini Modal for Invite Link */}
      {inviteRoomCode && (
        <div className="fixed inset-0 z-50 bg-[#1E1B4B]/75 backdrop-blur-xs flex items-center justify-center p-4">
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
                className="absolute top-4 right-4 p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 border-2 border-[#1E1B4B] text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}

            <div className="text-center space-y-1.5 pt-1">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] font-display font-bold text-xs uppercase">
                <Users className="w-3.5 h-3.5" />
                Invitación a Sala {inviteRoomCode}
              </div>
              <h2 className="font-display text-2xl font-bold text-[#1E1B4B]">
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
                    avatar={avatar}
                    size="lg"
                  />
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#FFBE0B] border-2 border-[#1E1B4B] flex items-center justify-center">
                    <Pencil className="w-2.5 h-2.5 text-[#1E1B4B]" />
                  </span>
                </button>
                <input
                  type="text"
                  autoFocus
                  maxLength={18}
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder="Tu apodo (ej. Sofi)"
                  className="w-full px-3.5 py-2.5 rounded-2xl border-[3px] border-[#1E1B4B] bg-indigo-50/70 font-bold text-base focus:outline-none focus:bg-white focus:ring-4 focus:ring-[#FFBE0B]/60"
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
                    className={`w-7 h-7 rounded-full border-[2.5px] border-[#1E1B4B] transition-transform cursor-pointer ${avatarColor === c
                      ? 'scale-115 ring-3 ring-[#FFBE0B]'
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
              className="arcade-btn w-full py-3.5 px-4 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-lg cursor-pointer"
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
                <Tv className="w-4 h-4 text-[#3A86FF]" />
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
          initialAvatar={avatar}
          onSave={({ avatarColor: nextColor, avatar: nextAvatar }) => {
            setAvatarColor(nextColor);
            setAvatar(nextAvatar);
            saveAvatar(nextAvatar);
          }}
          onClose={() => setShowAvatarEditor(false)}
        />
      )}
    </div>
  );
};
