import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Clock,
  Database,
  Flag,
  Play,
  RefreshCw,
  Search,
  Server,
  Timer,
  Trophy,
  Users,
  Wifi,
  XCircle,
} from 'lucide-react';
import {
  LIVE_TOTAL_ROUNDS_OPTIONS,
  LIVE_TURN_DURATION_OPTIONS,
  LiveSettings,
} from '@drawsomething/shared';
import {
  AdminDashboardData,
  AdminUnauthorizedError,
  AdminUserRow,
  adminGetDashboard,
  adminGetLiveSettings,
  adminListUsers,
  adminRevokeUserSessions,
  adminSetUserBlocked,
  adminUpdateLiveSettings,
} from '../api/adminApi';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

function formatUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatWait(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0s';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

const StatCard: React.FC<{
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon: React.ReactNode;
}> = ({ label, value, hint, icon }) => (
  <div className="arcade-card-sm rounded-2xl p-4 bg-white">
    <div className="flex items-center justify-between gap-2 text-slate-600 text-xs font-extrabold uppercase">
      <span>{label}</span>
      {icon}
    </div>
    <div className="font-display text-3xl font-bold mt-1 text-ink">{value}</div>
    {hint && <p className="text-xs font-bold text-slate-600 mt-0.5">{hint}</p>}
  </div>
);

export const AdminDashboardPanel: React.FC<{
  mode: 'stats' | 'health';
  onUnauthorized: (message?: string) => void;
}> = ({ mode, onUnauthorized }) => {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminGetDashboard();
      setData(res);
      setError(null);
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        onUnauthorized(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'No se pudieron cargar los datos.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

  useEffect(() => {
    void fetchData();
    const timer = setInterval(() => void fetchData(), 5000);
    return () => clearInterval(timer);
  }, [fetchData]);

  return (
    <section className="arcade-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">
            {mode === 'stats' ? 'Estadísticas de emparejamiento' : 'Salud del servidor'}
          </h2>
          <p className="text-xs font-bold text-slate-600">
            {mode === 'stats'
              ? 'Resumen en vivo de búsquedas públicas, usuarios y partidas.'
              : 'Estado operativo del servidor, base de datos y conexiones.'}
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void fetchData()}
          className="arcade-btn px-4 py-2 rounded-2xl bg-white text-ink font-display font-bold text-sm flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-100 border-2 border-rose-600 text-rose-800 font-extrabold text-sm text-center">
          {error}
        </div>
      )}

      {!data ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center font-display font-bold text-slate-700">
          {loading ? 'Cargando datos...' : 'Sin datos disponibles'}
        </div>
      ) : mode === 'stats' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Búsquedas totales"
            value={data.stats.matchmaking.totalSearches}
            hint="Clics en Buscar partida"
            icon={<Search className="w-4 h-4 text-brand" />}
          />
          <StatCard
            label="Con match"
            value={data.stats.matchmaking.matchedSearches}
            hint={`${data.stats.matchmaking.matchRate}% de éxito`}
            icon={<CheckCircle2 className="w-4 h-4 text-mint-dark" />}
          />
          <StatCard
            label="Sin match"
            value={data.stats.matchmaking.unmatchedSearches}
            hint="Canceladas o esperando"
            icon={<XCircle className="w-4 h-4 text-rose-600" />}
          />
          <StatCard
            label="En cola ahora"
            value={data.stats.matchmaking.waitingNow}
            hint="Jugadores esperando rival"
            icon={<Users className="w-4 h-4 text-amber-600" />}
          />
          <StatCard
            label="Espera promedio"
            value={formatWait(data.stats.matchmaking.averageWaitMs)}
            hint="Solo búsquedas con match"
            icon={<Clock className="w-4 h-4 text-indigo-600" />}
          />
          <StatCard
            label="Públicas iniciadas"
            value={data.stats.matchmaking.publicMatchesStarted}
            hint="Desde el último reinicio"
            icon={<Play className="w-4 h-4 text-mint-dark" />}
          />
          <StatCard
            label="Públicas finalizadas"
            value={data.stats.matchmaking.publicMatchesFinished}
            hint="Partidas completadas"
            icon={<Flag className="w-4 h-4 text-brand-dark" />}
          />
          <StatCard
            label="Usuarios"
            value={data.stats.users.total}
            hint={`${data.stats.users.blocked} bloqueados`}
            icon={<Trophy className="w-4 h-4 text-amber-600" />}
          />
          <StatCard
            label="Banco de palabras"
            value={data.stats.words.total}
            hint="Palabras activas"
            icon={<BookOpen className="w-4 h-4 text-brand" />}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard
            label="Uptime"
            value={formatUptime(data.health.uptimeMs)}
            icon={<Activity className="w-4 h-4 text-mint-dark" />}
          />
          <StatCard
            label="Sockets conectados"
            value={data.health.connectedSockets}
            icon={<Wifi className="w-4 h-4 text-brand" />}
          />
          <StatCard
            label="Salas activas"
            value={data.health.activeRooms}
            icon={<Server className="w-4 h-4 text-indigo-600" />}
          />
          <StatCard
            label="Cola de matchmaking"
            value={data.health.waitingInQueue}
            icon={<Timer className="w-4 h-4 text-amber-600" />}
          />
          <StatCard
            label="Base de datos"
            value={formatBytes(data.health.databaseSizeBytes)}
            icon={<Database className="w-4 h-4 text-brand-dark" />}
          />
          <StatCard
            label="Memoria RSS"
            value={formatBytes(data.health.memoryUsageBytes)}
            icon={<Activity className="w-4 h-4 text-rose-600" />}
          />
          <StatCard
            label="Node.js"
            value={<span className="text-xl">{data.health.nodeVersion}</span>}
            icon={<Server className="w-4 h-4 text-slate-600" />}
          />
          <StatCard
            label="Partidas públicas"
            value={data.health.publicMatchmakingEnabled ? 'Activas' : 'Pausadas'}
            hint={
              data.health.publicMatchmakingEnabled
                ? 'Matchmaking habilitado'
                : 'Deshabilitado por admin'
            }
            icon={
              <Flag
                className={`w-4 h-4 ${
                  data.health.publicMatchmakingEnabled
                    ? 'text-mint-dark'
                    : 'text-rose-600'
                }`}
              />
            }
          />
          <StatCard
            label="Google OAuth"
            value={data.health.googleConfigured ? 'OK' : 'Sin configurar'}
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          />
          <StatCard
            label="Panel admin"
            value={data.health.adminConfigured ? 'OK' : 'Sin configurar'}
            icon={<CheckCircle2 className="w-4 h-4 text-emerald-600" />}
          />
        </div>
      )}
    </section>
  );
};

export const AdminUsersPanel: React.FC<{
  onUnauthorized: (message?: string) => void;
}> = ({ onUnauthorized }) => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionUserId, setActionUserId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminListUsers(debouncedSearch);
      setUsers(res.users);
      setError(null);
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        onUnauthorized(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'No se pudieron cargar usuarios.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, onUnauthorized]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const handleToggleBlock = async (user: AdminUserRow) => {
    setActionUserId(user.id);
    setNotice(null);
    try {
      const res = await adminSetUserBlocked(user.id, !user.blocked);
      setUsers((prev) =>
        prev.map((item) => (item.id === user.id ? res.user : item))
      );
      setNotice(
        res.user.blocked
          ? `${res.user.name} fue bloqueado y sus sesiones fueron cerradas.`
          : `${res.user.name} fue desbloqueado.`
      );
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        onUnauthorized(err.message);
      } else {
        setError(err instanceof Error ? err.message : 'Error al actualizar usuario.');
      }
    } finally {
      setActionUserId(null);
    }
  };

  const handleRevoke = async (user: AdminUserRow) => {
    setActionUserId(user.id);
    setNotice(null);
    try {
      await adminRevokeUserSessions(user.id);
      setNotice(`Sesiones de ${user.name} revocadas.`);
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        onUnauthorized(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'Error al revocar sesiones.'
        );
      }
    } finally {
      setActionUserId(null);
    }
  };

  return (
    <section className="arcade-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-ink">
            Gestión de usuarios
          </h2>
          <p className="text-xs font-bold text-slate-600">
            Cuentas de Google, estadísticas, bloqueo y revocación de sesiones.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar nombre o correo..."
            className="w-full pl-10 pr-3 py-2.5 rounded-2xl border-[2.5px] border-ink bg-white font-bold text-sm focus:outline-none focus:ring-3 focus:ring-sun/60"
          />
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-100 border-2 border-rose-600 text-rose-800 font-extrabold text-sm text-center">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-2xl bg-emerald-100 border-2 border-mint-dark text-emerald-900 font-extrabold text-sm text-center">
          {notice}
        </div>
      )}

      {users.length === 0 ? (
        <div className="rounded-2xl border-[2.5px] border-dashed border-slate-300 p-8 text-center font-display font-bold text-slate-700">
          {loading ? 'Cargando usuarios...' : 'No hay usuarios registrados'}
        </div>
      ) : (
        <>
          <div className="hidden md:block overflow-x-auto rounded-2xl border-[2.5px] border-ink">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-indigo-50 border-b-[2.5px] border-ink text-xs font-extrabold uppercase text-indigo-950">
                  <th className="py-3 px-4">Usuario</th>
                  <th className="py-3 px-4">Estadísticas</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-indigo-100 bg-white">
                {users.map((user) => (
                  <tr key={user.id} className="hover:bg-amber-50/40 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <PlayerAvatarBadge
                          nickname={user.name}
                          avatarColor="#3A86FF"
                          avatar={
                            user.pictureUrl
                              ? { mode: 'google', photoUrl: user.pictureUrl }
                              : undefined
                          }
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="font-display font-bold text-sm text-ink truncate">
                            {user.name}
                          </div>
                          <div className="text-xs font-bold text-slate-600 truncate">
                            {user.email}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-extrabold text-slate-700 whitespace-nowrap">
                      {user.stats.matchesPlayed} partidas · {user.stats.wins} victorias ·{' '}
                      {user.stats.totalPoints} pts
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full border-2 border-ink text-xs font-extrabold ${
                          user.blocked
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-emerald-100 text-emerald-900'
                        }`}
                      >
                        {user.blocked ? 'Bloqueado' : 'Activo'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={actionUserId === user.id}
                          onClick={() => void handleRevoke(user)}
                          className="arcade-btn px-3 py-1.5 rounded-xl bg-sky-100 text-ink font-display font-bold text-xs cursor-pointer"
                        >
                          Revocar sesiones
                        </button>
                        <button
                          type="button"
                          disabled={actionUserId === user.id}
                          onClick={() => void handleToggleBlock(user)}
                          className={`arcade-btn px-3 py-1.5 rounded-xl font-display font-bold text-xs cursor-pointer ${
                            user.blocked
                              ? 'bg-mint text-ink'
                              : 'bg-rose-100 text-rose-900'
                          }`}
                        >
                          {user.blocked ? 'Desbloquear' : 'Bloquear'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-1 gap-2.5 md:hidden">
            {users.map((user) => (
              <div
                key={user.id}
                className="rounded-2xl border-[2.5px] border-ink p-3.5 bg-white space-y-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <PlayerAvatarBadge
                    nickname={user.name}
                    avatarColor="#3A86FF"
                    avatar={
                      user.pictureUrl
                        ? { mode: 'google', photoUrl: user.pictureUrl }
                        : undefined
                    }
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-display font-bold text-base text-ink truncate">
                      {user.name}
                    </div>
                    <div className="text-xs font-bold text-slate-600 truncate">
                      {user.email}
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full border-2 border-ink text-[11px] font-extrabold shrink-0 ${
                      user.blocked
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    {user.blocked ? 'Bloqueado' : 'Activo'}
                  </span>
                </div>
                <div className="text-xs font-extrabold text-slate-700">
                  {user.stats.matchesPlayed} partidas · {user.stats.wins} victorias ·{' '}
                  {user.stats.totalPoints} pts
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={actionUserId === user.id}
                    onClick={() => void handleRevoke(user)}
                    className="arcade-btn px-3 py-2 rounded-xl bg-sky-100 text-ink font-display font-bold text-xs cursor-pointer"
                  >
                    Revocar sesiones
                  </button>
                  <button
                    type="button"
                    disabled={actionUserId === user.id}
                    onClick={() => void handleToggleBlock(user)}
                    className={`arcade-btn px-3 py-2 rounded-xl font-display font-bold text-xs cursor-pointer ${
                      user.blocked
                        ? 'bg-mint text-ink'
                        : 'bg-rose-100 text-rose-900'
                    }`}
                  >
                    {user.blocked ? 'Desbloquear' : 'Bloquear'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
};

export const AdminSettingsPanel: React.FC<{
  onUnauthorized: (message?: string) => void;
}> = ({ onUnauthorized }) => {
  const [draft, setDraft] = useState<LiveSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void adminGetLiveSettings()
      .then((res) => {
        if (cancelled) return;
        setDraft(res.settings);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof AdminUnauthorizedError) {
          onUnauthorized(err.message);
        } else {
          setError(
            err instanceof Error
              ? err.message
              : 'No se pudo cargar la configuración.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [onUnauthorized]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setError(null);
    setSavedMessage(null);
    try {
      const res = await adminUpdateLiveSettings(draft);
      setDraft(res.settings);
      setSavedMessage('Configuración guardada y aplicada.');
    } catch (err) {
      if (err instanceof AdminUnauthorizedError) {
        onUnauthorized(err.message);
      } else {
        setError(
          err instanceof Error ? err.message : 'No se pudo guardar la configuración.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="arcade-card rounded-3xl p-4 sm:p-5 space-y-4">
      <div>
        <h2 className="font-display text-xl font-bold text-ink">
          Configuración en vivo
        </h2>
        <p className="text-xs font-bold text-slate-600">
          Valores por defecto para nuevas salas y estado de las partidas públicas.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-2xl bg-rose-100 border-2 border-rose-600 text-rose-800 font-extrabold text-sm text-center">
          {error}
        </div>
      )}
      {savedMessage && (
        <div className="p-3 rounded-2xl bg-emerald-100 border-2 border-mint-dark text-emerald-900 font-extrabold text-sm text-center">
          {savedMessage}
        </div>
      )}

      {loading || !draft ? (
        <div className="rounded-2xl border-2 border-dashed border-slate-300 p-8 text-center font-display font-bold text-slate-700">
          {loading ? 'Cargando configuración...' : 'Sin configuración'}
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase text-slate-600">
                Rondas por defecto
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {LIVE_TOTAL_ROUNDS_OPTIONS.map((rounds) => (
                  <button
                    key={rounds}
                    type="button"
                    aria-pressed={draft.defaultTotalRounds === rounds}
                    onClick={() =>
                      setDraft({ ...draft, defaultTotalRounds: rounds })
                    }
                    className={`py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm cursor-pointer ${
                      draft.defaultTotalRounds === rounds
                        ? 'bg-sun text-ink'
                        : 'bg-slate-50 text-slate-700'
                    }`}
                  >
                    {rounds}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-extrabold uppercase text-slate-600">
                Tiempo por turno
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {LIVE_TURN_DURATION_OPTIONS.map((seconds) => (
                  <button
                    key={seconds}
                    type="button"
                    aria-pressed={draft.defaultTurnDurationSec === seconds}
                    onClick={() =>
                      setDraft({ ...draft, defaultTurnDurationSec: seconds })
                    }
                    className={`py-2 rounded-xl border-[2.5px] border-ink font-display font-bold text-sm cursor-pointer ${
                      draft.defaultTurnDurationSec === seconds
                        ? 'bg-mint text-ink'
                        : 'bg-slate-50 text-slate-700'
                    }`}
                  >
                    {seconds}s
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label
                htmlFor="admin-max-spectators"
                className="block text-xs font-extrabold uppercase text-slate-600"
              >
                Máximo de espectadores
              </label>
              <input
                id="admin-max-spectators"
                type="number"
                min={0}
                max={12}
                value={draft.maxSpectators}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    maxSpectators: Math.max(
                      0,
                      Math.min(12, Number(event.target.value) || 0)
                    ),
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-2xl border-[2.5px] border-ink bg-white font-bold text-sm focus:outline-none focus:ring-3 focus:ring-sun/60"
              />
              <p className="text-[11px] font-bold text-slate-500">
                0 deshabilita espectadores. Máximo permitido: 12.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border-2 border-ink bg-indigo-50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-display font-bold text-base text-ink">
                Partidas públicas
              </div>
              <p className="text-xs font-bold text-slate-600">
                Habilita o pausa la búsqueda de partida y el emparejamiento.
              </p>
            </div>
            <button
              type="button"
              aria-pressed={draft.publicMatchmakingEnabled}
              onClick={() =>
                setDraft({
                  ...draft,
                  publicMatchmakingEnabled: !draft.publicMatchmakingEnabled,
                })
              }
              className={`arcade-btn min-h-[44px] px-4 py-2 rounded-xl font-display font-bold text-sm cursor-pointer ${
                draft.publicMatchmakingEnabled
                  ? 'bg-mint text-ink'
                  : 'bg-rose-100 text-rose-800'
              }`}
            >
              {draft.publicMatchmakingEnabled ? 'Habilitadas' : 'Pausadas'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label
                htmlFor="admin-season-label"
                className="block text-xs font-extrabold uppercase text-slate-600"
              >
                Temporada / evento activo
              </label>
              <input
                id="admin-season-label"
                type="text"
                maxLength={60}
                value={draft.activeSeasonLabel}
                onChange={(event) =>
                  setDraft({ ...draft, activeSeasonLabel: event.target.value })
                }
                placeholder="Ej. Temporada Navideña"
                className="w-full px-3.5 py-2.5 rounded-2xl border-[2.5px] border-ink bg-white font-bold text-sm focus:outline-none focus:ring-3 focus:ring-sun/60"
              />
            </div>
            <div className="space-y-2">
              <label
                htmlFor="admin-maintenance-message"
                className="block text-xs font-extrabold uppercase text-slate-600"
              >
                Mensaje de mantenimiento / aviso
              </label>
              <textarea
                id="admin-maintenance-message"
                rows={2}
                maxLength={220}
                value={draft.maintenanceMessage}
                onChange={(event) =>
                  setDraft({ ...draft, maintenanceMessage: event.target.value })
                }
                placeholder="Se mostrará en la pantalla de inicio"
                className="w-full px-3.5 py-2.5 rounded-2xl border-[2.5px] border-ink bg-white font-bold text-sm focus:outline-none focus:ring-3 focus:ring-sun/60 resize-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="arcade-btn min-h-[48px] px-6 py-3 rounded-2xl bg-sun text-ink font-display font-bold text-base cursor-pointer"
            >
              {saving ? 'Guardando...' : 'Guardar configuración'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
};
