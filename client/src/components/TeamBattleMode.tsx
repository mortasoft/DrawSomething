import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DrawOperation, ToolType, WordEntry } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { musicEngine } from '../utils/music';
import { vibrate } from '../utils/haptics';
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
  pickTeamWordChoices,
  sanitizeTeamBattleConfig,
  saveTeamBattleMatch,
  summarizeTeamBattle,
} from '../utils/teamBattle';
import { AudioControls } from './AudioControls';
import { TeamBattleSetup } from './TeamBattleSetup';
import { TeamBattleWordPick } from './TeamBattleWordPick';
import { TeamBattleDrawStage } from './TeamBattleDrawStage';
import { TeamBattleScoreboard } from './TeamBattleScoreboard';
import { TeamBattleFinal } from './TeamBattleFinal';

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
  const [chosenWord, setChosenWord] = useState<WordEntry | null>(
    () => initialSaved?.chosenWord ?? null
  );
  const [results, setResults] = useState<TeamBattleTurnResult[]>(
    () => initialSaved?.results ?? []
  );
  const [lastResult, setLastResult] = useState<TeamBattleTurnResult | null>(
    () => initialSaved?.lastResult ?? null
  );
  const usedWordsRef = useRef<Set<string>>(
    new Set(initialSaved?.usedWords ?? [])
  );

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

  useEffect(() => {
    return () => {
      musicEngine.setUrgent(false);
      musicEngine.setTrack('menu');
    };
  }, []);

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
    setTurnIndex(0);
    setWordChoices(
      pickTeamWordChoices(
        cleanConfig.language,
        cleanConfig.selectedCategories,
        freshUsedWords
      )
    );
    setPhase('word_pick');
  };

  const handlePickWord = (word: WordEntry) => {
    usedWordsRef.current.add(word.normalized);
    setChosenWord(word);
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
          setLastResult(null);
          setPhase('word_pick');
          return;
        }
      }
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
    setChosenWord(null);
    setPhase('setup');
  };

  const handleRequestExit = () => {
    const inProgress =
      phase === 'word_pick' || phase === 'drawing' || phase === 'result';
    if (
      inProgress &&
      !window.confirm('¿Salir de la batalla? Se perderá el progreso actual.')
    ) {
      return;
    }
    musicEngine.setUrgent(false);
    musicEngine.setTrack('menu');
    clearTeamBattleMatch();
    onExit();
  };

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
    return (
      <TeamBattleSetup
        initialConfig={config ?? undefined}
        onStart={handleStart}
        onExit={handleRequestExit}
        audioControls={audioControls}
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
    return (
      <TeamBattleWordPick
        key={currentTurn.index}
        config={config}
        turn={currentTurn}
        choices={wordChoices}
        turnNumber={turnNumber}
        totalTurns={totalTurns}
        summaries={summaries}
        onPick={handlePickWord}
        onExit={handleRequestExit}
        audioControls={audioControls}
      />
    );
  }

  if (phase === 'drawing' && config && summaries && currentTurn && chosenWord) {
    return (
      <TeamBattleDrawStage
        key={currentTurn.index}
        config={config}
        turn={currentTurn}
        word={chosenWord}
        turnNumber={turnNumber}
        totalTurns={totalTurns}
        summaries={summaries}
        onComplete={handleTurnComplete}
        onExit={handleRequestExit}
        audioControls={audioControls}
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
    return (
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
      />
    );
  }

  if (phase === 'game_over' && config) {
    return (
      <TeamBattleFinal
        config={config}
        results={results}
        onRematch={handleRematch}
        onChangeTeams={handleChangeTeams}
        onExit={handleRequestExit}
        audioControls={audioControls}
      />
    );
  }

  return null;
};
