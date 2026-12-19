import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Languages,
  Minus,
  Play,
  Plus,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  Users,
} from 'lucide-react';
import {
  Language,
  WORD_BANK,
  getCategorySummariesFromBank,
} from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import {
  TEAM_BATTLE_DURATION_OPTIONS,
  TEAM_BATTLE_MAX_PLAYERS,
  TEAM_BATTLE_MIN_PLAYERS,
  TEAM_BATTLE_ROUND_OPTIONS,
  TEAM_UI,
  TeamBattleConfig,
  createDefaultTeamBattleConfig,
  loadTeamBattleSetupDraft,
  sanitizeTeamBattleConfig,
  saveTeamBattleSetupDraft,
} from '../utils/teamBattle';

interface TeamBattleSetupProps {
  initialConfig?: TeamBattleConfig;
  onStart: (config: TeamBattleConfig) => void;
  onExit: () => void;
  audioControls?: React.ReactNode;
  broadcastButton?: React.ReactNode;
}

function cloneConfig(config: TeamBattleConfig): TeamBattleConfig {
  return {
    ...config,
    teams: [
      { ...config.teams[0], players: [...config.teams[0].players] },
      { ...config.teams[1], players: [...config.teams[1].players] },
    ],
    selectedCategories: [...config.selectedCategories],
  };
}

export const TeamBattleSetup: React.FC<TeamBattleSetupProps> = ({
  initialConfig,
  onStart,
  onExit,
  audioControls,
  broadcastButton,
}) => {
  const [config, setConfig] = useState<TeamBattleConfig>(() =>
    cloneConfig(
      initialConfig ?? loadTeamBattleSetupDraft() ?? createDefaultTeamBattleConfig()
    )
  );

  // Remember team names/options between sessions on this device
  useEffect(() => {
    saveTeamBattleSetupDraft(config);
  }, [config]);

  const categories = useMemo(
    () => getCategorySummariesFromBank(WORD_BANK, config.language),
    [config.language]
  );

  const updateTeam = (
    teamIndex: 0 | 1,
    updater: (team: TeamBattleConfig['teams'][number]) => TeamBattleConfig['teams'][number]
  ) => {
    setConfig((prev) => {
      const teams = [...prev.teams] as TeamBattleConfig['teams'];
      teams[teamIndex] = updater(teams[teamIndex]);
      return { ...prev, teams };
    });
  };

  const handleTeamNameChange = (teamIndex: 0 | 1, value: string) => {
    updateTeam(teamIndex, (team) => ({ ...team, name: value }));
  };

  const handlePlayerNameChange = (
    teamIndex: 0 | 1,
    playerIndex: number,
    value: string
  ) => {
    updateTeam(teamIndex, (team) => ({
      ...team,
      players: team.players.map((name, idx) =>
        idx === playerIndex ? value : name
      ),
    }));
  };

  const handleAddPlayer = (teamIndex: 0 | 1) => {
    soundFX.playOptionSelect();
    updateTeam(teamIndex, (team) => {
      if (team.players.length >= TEAM_BATTLE_MAX_PLAYERS) return team;
      const nextIndex = team.players.length;
      return {
        ...team,
        players: [...team.players, `Jugador ${nextIndex + 1}`],
      };
    });
  };

  const handleRemovePlayer = (teamIndex: 0 | 1) => {
    soundFX.playBack();
    updateTeam(teamIndex, (team) => {
      if (team.players.length <= TEAM_BATTLE_MIN_PLAYERS) return team;
      return {
        ...team,
        players: team.players.slice(0, -1),
      };
    });
  };

  const handleLanguageChange = (language: Language) => {
    if (config.language === language) return;
    soundFX.playOptionSelect();
    setConfig((prev) => ({
      ...prev,
      language,
      selectedCategories: [],
    }));
  };

  const toggleCategory = (category: string) => {
    soundFX.playTileClick();
    setConfig((prev) => {
      const exists = prev.selectedCategories.includes(category);
      const next = exists
        ? prev.selectedCategories.filter((item) => item !== category)
        : [...prev.selectedCategories, category];
      return {
        ...prev,
        // Empty selection means "all categories"
        selectedCategories: next,
      };
    });
  };

  const cleanConfig = sanitizeTeamBattleConfig(config);
  const turnsPerTeamPerRound = Math.max(
    cleanConfig.teams[0].players.length,
    cleanConfig.teams[1].players.length
  );
  const totalDrawings =
    cleanConfig.totalRounds * turnsPerTeamPerRound * 2;

  const handleStart = () => {
    soundFX.playConfirm();
    onStart(sanitizeTeamBattleConfig(config));
  };

  const renderTeamEditor = (teamIndex: 0 | 1) => {
    const team = config.teams[teamIndex];
    const teamId = team.id;
    const ui = TEAM_UI[teamId];
    const isTeamA = teamId === 'A';

    return (
      <div
        className={`arcade-card rounded-3xl p-4 sm:p-5 space-y-4 ${
          isTeamA ? 'bg-rose-50' : 'bg-sky-50'
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center justify-center w-9 h-9 rounded-xl border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] font-display font-bold text-white ${
                isTeamA ? 'bg-[#FF4D6D]' : 'bg-[#3A86FF]'
              }`}
            >
              {teamId}
            </span>
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                Equipo {teamId}
              </div>
              <div className="font-display font-bold text-lg leading-tight text-[#1E1B4B]">
                {team.name.trim() || (isTeamA ? 'Equipo A' : 'Equipo B')}
              </div>
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              aria-label={`Quitar jugador de ${team.name || `Equipo ${teamId}`}`}
              disabled={team.players.length <= TEAM_BATTLE_MIN_PLAYERS}
              onClick={() => handleRemovePlayer(teamIndex)}
              className="arcade-btn w-11 h-11 rounded-xl bg-white text-[#1E1B4B] flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-5 h-5" />
            </button>
            <span
              aria-live="polite"
              className="min-w-[84px] text-center px-3 py-2 rounded-xl bg-white border-[2.5px] border-[#1E1B4B] text-xs font-extrabold"
            >
              {team.players.length}{' '}
              {team.players.length === 1 ? 'jugador' : 'jugadores'}
            </span>
            <button
              type="button"
              aria-label={`Agregar jugador a ${team.name || `Equipo ${teamId}`}`}
              disabled={team.players.length >= TEAM_BATTLE_MAX_PLAYERS}
              onClick={() => handleAddPlayer(teamIndex)}
              className="arcade-btn w-11 h-11 rounded-xl bg-white text-[#1E1B4B] flex items-center justify-center cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
            Nombre del equipo
          </label>
          <input
            type="text"
            maxLength={22}
            value={team.name}
            aria-label={`Nombre del equipo ${teamId}`}
            onChange={(e) => handleTeamNameChange(teamIndex, e.target.value)}
            placeholder={isTeamA ? 'Equipo A' : 'Equipo B'}
            className={`w-full px-3.5 py-2.5 rounded-xl border-[2.5px] border-[#1E1B4B] bg-white font-bold text-base focus:outline-none focus:ring-4 ${
              isTeamA ? 'focus:ring-[#FF4D6D]/30' : 'focus:ring-[#3A86FF]/30'
            }`}
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-slate-600">
            <Users className="w-3.5 h-3.5" />
            Nombre de los jugadores
          </div>
          <div className="space-y-2">
            {team.players.map((player, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span
                  className={`w-7 h-7 shrink-0 rounded-lg border-2 border-[#1E1B4B] flex items-center justify-center text-xs font-extrabold ${ui.softBg} ${ui.accentText}`}
                >
                  {idx + 1}
                </span>
                <input
                  type="text"
                  maxLength={18}
                  value={player}
                  onChange={(e) =>
                    handlePlayerNameChange(teamIndex, idx, e.target.value)
                  }
                  placeholder={`Jugador ${idx + 1}`}
                  aria-label={`Jugador ${idx + 1} de ${team.name || `Equipo ${teamId}`}`}
                  className="w-full px-3 py-2 rounded-xl border-2 border-[#1E1B4B] bg-white font-bold text-sm focus:outline-none focus:ring-3 focus:ring-[#FFBE0B]/50"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-5xl mx-auto p-3 sm:p-6 flex flex-col gap-4">
      {/* Top bar */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            soundFX.playBack();
            onExit();
          }}
          className="arcade-btn px-3 py-2 rounded-xl bg-white text-[#1E1B4B] font-display font-bold text-sm flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al inicio
        </button>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {broadcastButton}
          {audioControls}
        </div>
      </div>

      {/* Hero */}
      <div className="text-center space-y-2 animate-pop-in">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] text-xs font-extrabold uppercase tracking-wider">
          <Swords className="w-4 h-4" />
          Un solo dispositivo · 2 equipos
        </div>
        <h1 className="font-display text-3xl sm:text-5xl font-bold text-white drop-shadow-[0_4px_0_#1E1B4B]">
          Batalla de 2 Equipos
        </h1>
        <p className="text-indigo-100 font-bold text-sm sm:text-base max-w-2xl mx-auto">
          Pasan el dispositivo, alternan turnos entre equipos y descubren el
          marcador después de cada dibujo. Sin avances automáticos.
        </p>
      </div>

      {/* Teams */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderTeamEditor(0)}
        {renderTeamEditor(1)}
      </div>

      {config.teams[0].players.length !==
        config.teams[1].players.length && (
        <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-2xl bg-indigo-50 border-2 border-[#1E1B4B] text-xs sm:text-sm font-extrabold text-indigo-950">
          <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-[#8338EC]" />
          <span>
            Los equipos tienen tamaños distintos: en cada ronda ambos jugarán la
            misma cantidad de turnos ({turnsPerTeamPerRound} por equipo) y los
            jugadores se irán rotando en orden.
          </span>
        </div>
      )}

      {/* Match settings */}
      <div className="arcade-card rounded-3xl p-4 sm:p-6 space-y-5 bg-white">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-[#FFBE0B] border-[3px] border-[#1E1B4B] shadow-[0_3px_0_#1E1B4B] flex items-center justify-center">
            <Trophy className="w-5 h-5 text-[#1E1B4B]" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-[#1E1B4B]">
              Ajustes de la batalla
            </h2>
            <p className="text-xs font-bold text-slate-500">
              Configura rondas, tiempo y banco de palabras
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          {/* Rounds */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <Swords className="w-3.5 h-3.5" />
              Rondas
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {TEAM_BATTLE_ROUND_OPTIONS.map((rounds) => {
                const active = config.totalRounds === rounds;
                return (
                  <button
                    key={rounds}
                    type="button"
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setConfig((prev) => ({ ...prev, totalRounds: rounds }));
                    }}
                    aria-pressed={active}
                    className={`arcade-btn min-h-[44px] px-2 py-2.5 rounded-xl font-display font-bold text-sm cursor-pointer ${
                      active
                        ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                        : 'bg-white text-[#1E1B4B]'
                    }`}
                  >
                    {rounds}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Turn duration */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <Timer className="w-3.5 h-3.5" />
              Tiempo por turno
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TEAM_BATTLE_DURATION_OPTIONS.map((duration) => {
                const active = config.turnDurationSec === duration;
                return (
                  <button
                    key={duration}
                    type="button"
                    onClick={() => {
                      soundFX.playOptionSelect();
                      setConfig((prev) => ({
                        ...prev,
                        turnDurationSec: duration,
                      }));
                    }}
                    aria-pressed={active}
                    className={`arcade-btn min-h-[44px] px-2 py-2.5 rounded-xl font-display font-bold text-sm cursor-pointer ${
                      active
                        ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                        : 'bg-white text-[#1E1B4B]'
                    }`}
                  >
                    {duration}s
                  </button>
                );
              })}
            </div>
          </div>

          {/* Language */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <Languages className="w-3.5 h-3.5" />
              Idioma de las palabras
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  { id: 'es', label: 'Español' },
                  { id: 'en', label: 'English' },
                ] as Array<{ id: Language; label: string }>
              ).map(({ id, label }) => {
                const active = config.language === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleLanguageChange(id)}
                    aria-pressed={active}
                    className={`arcade-btn min-h-[44px] px-3 py-2.5 rounded-xl font-display font-bold text-sm cursor-pointer ${
                      active
                        ? 'bg-[#2EC4B6] text-[#1E1B4B]'
                        : 'bg-white text-[#1E1B4B]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Info card */}
          <div className="rounded-2xl border-2 border-[#1E1B4B] bg-amber-50 p-3.5 flex flex-col justify-center gap-1.5">
            <div className="flex items-center gap-2 font-display font-bold text-sm text-[#1E1B4B]">
              <Clock className="w-4 h-4 text-[#FF9F1C]" />
              Resumen de la partida
            </div>
            <p className="text-xs font-bold text-slate-600 leading-relaxed">
              {cleanConfig.totalRounds} ronda
              {cleanConfig.totalRounds === 1 ? '' : 's'} ·{' '}
              {turnsPerTeamPerRound} turno
              {turnsPerTeamPerRound === 1 ? '' : 's'} por equipo en cada ronda ·{' '}
              <strong>{totalDrawings} dibujos en total</strong>. Puntuación:
              Fácil +100 / Difícil +200 y hasta +100 de bonus por velocidad.
            </p>
          </div>
        </div>

        {/* Categories */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-600">
              <Sparkles className="w-3.5 h-3.5" />
              Categorías de palabras
            </div>
            <span className="text-[11px] font-extrabold text-slate-500">
              {config.selectedCategories.length === 0
                ? 'Todas las categorías'
                : `${config.selectedCategories.length} seleccionada${
                    config.selectedCategories.length === 1 ? '' : 's'
                  }`}
            </span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2 w-full">
            <button
              type="button"
              onClick={() => {
                soundFX.playTileClick();
                setConfig((prev) => ({ ...prev, selectedCategories: [] }));
              }}
              aria-pressed={config.selectedCategories.length === 0}
              className={`w-full min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold cursor-pointer flex items-center justify-center text-center leading-tight ${
                config.selectedCategories.length === 0
                  ? 'bg-[#FFBE0B] text-[#1E1B4B]'
                  : 'bg-white text-[#1E1B4B]'
              }`}
            >
              🎲 Todas
            </button>
            {categories.map((cat) => {
              const active = config.selectedCategories.includes(cat.name);
              return (
                <button
                  key={cat.name}
                  type="button"
                  onClick={() => toggleCategory(cat.name)}
                  title={`${cat.total} palabras`}
                  aria-pressed={active}
                  className={`w-full min-h-[44px] px-3 py-2 rounded-xl border-2 border-[#1E1B4B] text-xs font-extrabold cursor-pointer flex items-center justify-center text-center leading-tight break-words ${
                    active
                      ? 'bg-[#8338EC] text-white'
                      : 'bg-white text-[#1E1B4B]'
                  }`}
                >
                  {cat.name}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-center text-[11px] font-bold text-slate-400">
          Tu configuración y la partida en curso se guardan automáticamente en
          este dispositivo.
        </p>

        <button
          type="button"
          onClick={handleStart}
          className="arcade-btn w-full min-h-[56px] py-4 px-5 rounded-2xl bg-[#06D6A0] text-[#1E1B4B] font-display font-bold text-xl flex items-center justify-center gap-2 cursor-pointer"
        >
          <Play className="w-5 h-5 fill-[#1E1B4B]" />
          ¡Empezar Batalla!
        </button>
      </div>
    </div>
  );
};
