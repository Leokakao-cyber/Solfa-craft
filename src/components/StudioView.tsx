import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Trash2,
  Wand2,
  ChevronDown,
  ChevronUp,
  Save,
  Code2,
  Check,
  ArrowUp,
  ArrowDown,
  Minus,
  Undo2,
  Play,
  Square,
} from 'lucide-react';
import type {
  NotationDisplayMode,
  PlaybackArrangement,
  PlaybackStyle,
  RefineSongResponse,
  SectionKind,
  Song,
  SongLine,
  SongSection,
  VoiceParts,
} from '../types/song';
import {
  MUSICAL_KEYS,
  SONG_STYLES,
  TIME_SIGNATURES,
  TIME_SIGNATURE_LABELS,
  createId,
  hydrateSong,
  transposeKeyName,
} from '../lib/musicUtils';
import {
  ALL_INSTRUMENTS,
  analyzeSongWork,
  autoTidySongWithReport,
  getPurposeMeta,
  getTempoMarking,
} from '../lib/solfaRules';
import {
  DEFAULT_ENSEMBLE_LAYERS,
  DEFAULT_PLAYBACK_ARRANGEMENT,
  addEmptyBar,
  compileSongToAbc,
  countBars,
  playKeyReferenceChord,
  playSolfaLine,
  playSolfaSection,
  playSongOffline,
  removeLastBar,
  type EnsembleLayers,
  type PlaybackHandle,
  type PlaybackProgress,
} from '../lib/solfaToAbc';
import { StaffNotationViewer } from './StaffNotationViewer';
import { SolfaPalette } from './SolfaPalette';
import { WorkCheckerPanel } from './WorkCheckerPanel';
import type { StudioMenuActions, StudioMenuSnapshot } from './AppDrawer';

const SECTION_KINDS: SectionKind[] = [
  'Intro',
  'Verse',
  'Pre-Chorus',
  'Chorus',
  'Bridge',
  'Refrain',
  'Tag',
  'Outro',
];

interface StudioViewProps {
  song: Song;
  transpose: number;
  onTransposeChange: (next: number) => void;
  onUpdateSong: (next: Song) => void;
  onOpenNewScriptWizard: () => void;
  onRegisterMenu?: (snapshot: StudioMenuSnapshot, actions: StudioMenuActions) => void;
}

type ActiveTarget =
  | { kind: 'line'; sectionId: string; lineId: string; field: 'chords' | 'solfa' | 'lyrics' | 'note'; label: string }
  | { kind: 'part'; sectionId: string; lineId: string; part: keyof VoiceParts; label: string }
  | { kind: 'abc'; label: string };

export function StudioView({
  song,
  transpose,
  onTransposeChange,
  onUpdateSong,
  onOpenNewScriptWizard: _onOpenNewScriptWizard,
  onRegisterMenu,
}: StudioViewProps) {
  // Default cleanly to Write (Sol-fa) with secondary controls tucked inside the Hamburger menu
  const [displayMode, setDisplayMode] = useState<NotationDisplayMode>('solfa');
  const [solfaPosition, setSolfaPosition] = useState<'above' | 'below'>('above');
  const [isEditingScore, setIsEditingScore] = useState(true);
  const [showSolfaPad, setShowSolfaPad] = useState(false);
  const [showSongSettings, setShowSongSettings] = useState(false);
  const [showChecker, setShowChecker] = useState(false);
  const [showAbcEditor, setShowAbcEditor] = useState(false);
  const [useMultiVoiceStaff, setUseMultiVoiceStaff] = useState(true);
  const [autoSyncStaff, setAutoSyncStaff] = useState(true);
  const [refinePrompt, setRefinePrompt] = useState('');
  const [showRefineDrawer, setShowRefineDrawer] = useState(false);

  const [isRefining, setIsRefining] = useState(false);
  const [isArranging, setIsArranging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [changesSummary, setChangesSummary] = useState<string[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);

  const [activeTarget, setActiveTarget] = useState<ActiveTarget | null>(null);
  const activeElementRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  const [undoStack, setUndoStack] = useState<Song[]>([]);
  const lastUndoAtRef = useRef<number>(0);
  const lastSongIdRef = useRef<string>(song.id);
  const savedNoticeTimerRef = useRef<number | null>(null);

  const [isPlayingScript, setIsPlayingScript] = useState(false);
  const [playingSectionId, setPlayingSectionId] = useState<string | null>(null);
  const [playingLineId, setPlayingLineId] = useState<string | null>(null);
  const [liveProgress, setLiveProgress] = useState<PlaybackProgress | null>(null);
  const [ensembleLayers, setEnsembleLayers] = useState<EnsembleLayers>(DEFAULT_ENSEMBLE_LAYERS);
  const playbackRef = useRef<PlaybackHandle | null>(null);

  const stopAllPlayback = () => {
    if (playbackRef.current) {
      playbackRef.current.stop();
      playbackRef.current = null;
    }
    setIsPlayingScript(false);
    setPlayingSectionId(null);
    setPlayingLineId(null);
    setLiveProgress(null);
  };

  useEffect(() => {
    if (lastSongIdRef.current !== song.id) {
      lastSongIdRef.current = song.id;
      setUndoStack([]);
      lastUndoAtRef.current = 0;
      stopAllPlayback();
    }
  }, [song.id]);

  useEffect(() => {
    stopAllPlayback();
  }, [transpose, displayMode]);

  useEffect(() => {
    return () => {
      if (playbackRef.current) {
        playbackRef.current.stop();
        playbackRef.current = null;
      }
    };
  }, []);

  const toggleEnsembleLayer = (key: keyof EnsembleLayers) => {
    stopAllPlayback();
    setEnsembleLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const pushUndoSnapshot = (force = false) => {
    const now = Date.now();
    if (!force && now - lastUndoAtRef.current < 1500) return;
    lastUndoAtRef.current = now;
    setUndoStack((prev) => [...prev.slice(-19), song]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    lastUndoAtRef.current = 0;
    onUpdateSong({ ...previous, updatedAt: new Date().toISOString() });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1200);
  };

  const hasAnyLayerOn = ensembleLayers.vocals || ensembleLayers.piano || ensembleLayers.strings;

  const activeArrangement: PlaybackArrangement = song.arrangement || DEFAULT_PLAYBACK_ARRANGEMENT;

  const handlePianoStyleChange = (nextStyle: PlaybackStyle) => {
    stopAllPlayback();
    patchSong({
      arrangement: {
        ...activeArrangement,
        pianoStyle: nextStyle,
      },
    });
  };

  const handleTogglePlayScript = () => {
    if (isPlayingScript) {
      stopAllPlayback();
      return;
    }
    if (!hasAnyLayerOn) return;
    stopAllPlayback();
    setIsPlayingScript(true);
    playbackRef.current = playSongOffline(
      song,
      transpose,
      () => {
        playbackRef.current = null;
        setIsPlayingScript(false);
        setLiveProgress(null);
      },
      ensembleLayers,
      activeArrangement,
      setLiveProgress
    );
  };

  const handleTogglePlaySection = (section: SongSection) => {
    if (playingSectionId === section.id) {
      stopAllPlayback();
      return;
    }
    if (!hasAnyLayerOn) return;
    stopAllPlayback();
    setPlayingSectionId(section.id);
    playbackRef.current = playSolfaSection(
      section,
      song.key,
      song.tempo,
      transpose,
      () => {
        playbackRef.current = null;
        setPlayingSectionId(null);
        setLiveProgress(null);
      },
      ensembleLayers,
      song.timeSignature,
      activeArrangement,
      setLiveProgress
    );
  };

  const handleTogglePlayLine = (line: SongLine) => {
    if (playingLineId === line.id) {
      stopAllPlayback();
      return;
    }
    if (!hasAnyLayerOn) return;
    stopAllPlayback();
    setPlayingLineId(line.id);
    playbackRef.current = playSolfaLine(
      line,
      song.key,
      song.tempo,
      transpose,
      () => {
        playbackRef.current = null;
        setPlayingLineId(null);
        setLiveProgress(null);
      },
      ensembleLayers,
      song.timeSignature,
      activeArrangement,
      setLiveProgress
    );
  };

  const displayedKey = transposeKeyName(song.key, transpose);
  const purposeMeta = getPurposeMeta(song.purpose);
  const deferredSong = useDeferredValue(song);
  const issues = useMemo(() => analyzeSongWork(deferredSong), [deferredSong]);

  const showSatbRows = useMemo(() => {
    if (purposeMeta.usesMultiParts) return true;
    return song.sections.some((sec) =>
      sec.lines.some(
        (ln) =>
          ln.parts?.S?.trim() ||
          ln.parts?.A?.trim() ||
          ln.parts?.T?.trim() ||
          ln.parts?.B?.trim()
      )
    );
  }, [purposeMeta.usesMultiParts, song.sections]);

  // Compile live ABC from deferred song state so keystrokes stay instantaneous while Staff Preview stays synced
  // In Dual View, merge Sol-fa directly above or below each note on the staff; SATB always shows all 4 labeled staves!
  const liveCompiledAbc = useMemo(() => {
    return compileSongToAbc(deferredSong, {
      semitoneOffset: 0,
      multiVoiceSatb: useMultiVoiceStaff && showSatbRows,
      solfaPosition: displayMode === 'dual' ? solfaPosition : 'none',
    });
  }, [deferredSong, useMultiVoiceStaff, showSatbRows, displayMode, solfaPosition]);

  const activeAbc = autoSyncStaff ? liveCompiledAbc : song.abc;

  const commitSong = (nextBase: Song, _skipSync = false, forceUndo = false) => {
    pushUndoSnapshot(forceUndo);
    onUpdateSong({
      ...nextBase,
      updatedAt: new Date().toISOString(),
    });
    setSavedNotice(true);
    if (savedNoticeTimerRef.current !== null) {
      window.clearTimeout(savedNoticeTimerRef.current);
    }
    savedNoticeTimerRef.current = window.setTimeout(() => setSavedNotice(false), 1200);
  };

  const patchSong = (partial: Partial<Song>, skipSync = false, forceUndo = false) => {
    commitSong({ ...song, ...partial }, skipSync, forceUndo);
  };

  const updateSection = (sectionId: string, updater: (sec: SongSection) => SongSection) => {
    const sections = song.sections.map((sec) => (sec.id === sectionId ? updater(sec) : sec));
    patchSong({ sections });
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= song.sections.length) return;
    const next = [...song.sections];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    patchSong({ sections: next }, false, true);
  };

  const updateLine = (
    sectionId: string,
    lineId: string,
    field: 'chords' | 'solfa' | 'lyrics' | 'note',
    value: string
  ) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.map((ln) => (ln.id === lineId ? { ...ln, [field]: value } : ln)),
    }));
  };

  const updateLinePart = (
    sectionId: string,
    lineId: string,
    part: keyof VoiceParts,
    value: string
  ) => {
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.map((ln) =>
        ln.id === lineId ? { ...ln, parts: { ...(ln.parts || {}), [part]: value } } : ln
      ),
    }));
  };

  const moveLine = (sectionId: string, lineIdx: number, direction: -1 | 1) => {
    pushUndoSnapshot(true);
    updateSection(sectionId, (sec) => {
      const targetIdx = lineIdx + direction;
      if (targetIdx < 0 || targetIdx >= sec.lines.length) return sec;
      const next = [...sec.lines];
      const [moved] = next.splice(lineIdx, 1);
      next.splice(targetIdx, 0, moved);
      return { ...sec, lines: next };
    });
  };

  const handleTrimBarOnLine = (sectionId: string, line: SongLine) => {
    pushUndoSnapshot(true);
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.map((ln) => {
        if (ln.id !== line.id) return ln;
        return {
          ...ln,
          solfa: ln.solfa ? removeLastBar(ln.solfa) : '',
          parts: ln.parts
            ? {
                ...ln.parts,
                S: ln.parts.S ? removeLastBar(ln.parts.S) : ln.parts.S,
                A: ln.parts.A ? removeLastBar(ln.parts.A) : ln.parts.A,
                T: ln.parts.T ? removeLastBar(ln.parts.T) : ln.parts.T,
                B: ln.parts.B ? removeLastBar(ln.parts.B) : ln.parts.B,
              }
            : undefined,
        };
      }),
    }));
  };

  const handleAddBarOnLine = (sectionId: string, line: SongLine) => {
    pushUndoSnapshot(true);
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.map((ln) => {
        if (ln.id !== line.id) return ln;
        return {
          ...ln,
          solfa: !showSatbRows ? addEmptyBar(ln.solfa, song.timeSignature) : ln.solfa,
          parts: showSatbRows
            ? {
                ...(ln.parts || {}),
                S: addEmptyBar(ln.parts?.S || '', song.timeSignature),
                A: ln.parts?.A ? addEmptyBar(ln.parts.A, song.timeSignature) : '',
                T: ln.parts?.T ? addEmptyBar(ln.parts.T, song.timeSignature) : '',
                B: ln.parts?.B ? addEmptyBar(ln.parts.B, song.timeSignature) : '',
              }
            : ln.parts,
        };
      }),
    }));
  };

  const enableSatbMode = () => {
    patchSong({
      purpose: 'choir-satb',
      instruments:
        song.instruments && song.instruments.length > 0
          ? Array.from(new Set(['Soprano', 'Alto', 'Tenor', 'Bass', ...song.instruments]))
          : ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano / Keys'],
      sections: song.sections.map((sec) => ({
        ...sec,
        lines: sec.lines.map((ln) => ({
          ...ln,
          parts: ln.parts || {
            S: ln.solfa || '| d : r : m : f |',
            A: '',
            T: '',
            B: '',
            inst: '',
          },
        })),
      })),
    });
    setIsEditingScore(true);
  };

  const toggleInstrumentTag = (inst: string) => {
    const current = song.instruments || [];
    const next = current.includes(inst)
      ? current.filter((i) => i !== inst)
      : [...current, inst];
    patchSong({ instruments: next });
  };

  const handleInsertToken = (token: string) => {
    const el = activeElementRef.current;
    if (!activeTarget) {
      if (song.sections[0]?.lines[0]) {
        const sec = song.sections[0];
        const ln = sec.lines[0];
        setIsEditingScore(true);
        if (showSatbRows) {
          updateLinePart(sec.id, ln.id, 'S', `${ln.parts?.S || ''}${token}`);
        } else {
          updateLine(sec.id, ln.id, 'solfa', `${ln.solfa}${token}`);
        }
      }
      return;
    }

    const insertInto = (currentVal: string): string => {
      if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const updated = currentVal.slice(0, start) + token + currentVal.slice(end);
        window.requestAnimationFrame(() => {
          el.focus();
          const nextPos = start + token.length;
          el.setSelectionRange(nextPos, nextPos);
        });
        return updated;
      }
      return currentVal + token;
    };

    if (activeTarget.kind === 'abc') {
      setAutoSyncStaff(false);
      patchSong({ abc: insertInto(song.abc) }, true);
      return;
    }

    const sec = song.sections.find((s) => s.id === activeTarget.sectionId);
    const ln = sec?.lines.find((l) => l.id === activeTarget.lineId);
    if (!sec || !ln) return;

    if (activeTarget.kind === 'part') {
      const currentVal = ln.parts?.[activeTarget.part] || '';
      updateLinePart(sec.id, ln.id, activeTarget.part, insertInto(currentVal));
    } else {
      const currentVal = (ln[activeTarget.field] as string) || '';
      updateLine(sec.id, ln.id, activeTarget.field, insertInto(currentVal));
    }
  };

  const addLine = (sectionId: string) => {
    const newLine: SongLine = {
      id: createId('ln'),
      chords: '',
      solfa: showSatbRows ? '' : '| d : r : m : f |',
      lyrics: '',
      parts: showSatbRows
        ? {
            S: '| d : r : m : f |',
            A: '| s, : t, : d : r |',
            T: '| m : f : s : l |',
            B: '| d : s, : d : f, |',
            inst: '',
          }
        : undefined,
    };
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: [...sec.lines, newLine],
    }));
  };

  const removeLine = (sectionId: string, lineId: string) => {
    pushUndoSnapshot(true);
    updateSection(sectionId, (sec) => ({
      ...sec,
      lines: sec.lines.filter((ln) => ln.id !== lineId),
    }));
  };

  const addSection = (kind: SectionKind) => {
    const existingCount = song.sections.filter((s) => s.type === kind).length;
    const label = existingCount > 0 || kind === 'Verse' ? `${kind} ${existingCount + 1}` : kind;
    const newSec: SongSection = {
      id: createId('sec'),
      type: kind,
      label,
      lines: [
        {
          id: createId('ln'),
          chords: '',
          solfa: showSatbRows ? '' : '| d : r : m : f | s : - : - : - |',
          lyrics: '',
          parts: showSatbRows
            ? {
                S: '| d : r : m : f | s : - : - : - |',
                A: '',
                T: '',
                B: '',
                inst: '',
              }
            : undefined,
        },
      ],
    };
    patchSong({ sections: [...song.sections, newSec] }, false, true);
    setIsEditingScore(true);
  };

  const removeSection = (sectionId: string) => {
    patchSong({ sections: song.sections.filter((s) => s.id !== sectionId) }, false, true);
  };

  const handleAutoTidy = () => {
    setErrorMessage(null);
    const report = autoTidySongWithReport(song);
    if (report.fixCount > 0) {
      commitSong(report.song, false, true);
    }
    setChangesSummary(report.summary);
  };

  const handleRefineSong = async () => {
    setErrorMessage(null);
    setIsRefining(true);

    // Step 1: Apply instant deterministic fixes (0 ms lag) before calling online AI
    const instantReport = autoTidySongWithReport(song);
    const baseSong = instantReport.fixCount > 0 ? instantReport.song : song;
    if (instantReport.fixCount > 0) {
      commitSong(instantReport.song, false, true);
      setChangesSummary([
        ...instantReport.summary,
        'Running fast AI phrasing & harmony check...',
      ]);
    } else {
      setChangesSummary(['Running fast AI phrasing & harmony check...']);
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 45000);

    try {
      const response = await fetch('/api/songs/refine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          song: {
            title: baseSong.title,
            composer: baseSong.composer,
            key: baseSong.key,
            timeSignature: baseSong.timeSignature,
            tempo: baseSong.tempo,
            style: baseSong.style,
            purpose: baseSong.purpose,
            instruments: baseSong.instruments,
            meterLabel: baseSong.meterLabel,
            mood: baseSong.mood,
            sections: baseSong.sections,
          },
          instructions: refinePrompt.trim() || undefined,
        }),
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('The AI check service returned an unexpected response. Instant tidy fixes were kept.');
      }
      const data = (await response.json()) as RefineSongResponse & {
        error?: string;
        engineUsed?: string;
        usedFallback?: boolean;
      };
      if (!response.ok) {
        throw new Error(data.error || 'Could not complete the online AI check right now.');
      }
      const hydrated = hydrateSong(data.song, baseSong.source);
      pushUndoSnapshot(true);
      setAutoSyncStaff(true);
      onUpdateSong({
        ...hydrated,
        id: baseSong.id,
        purpose: hydrated.purpose || baseSong.purpose,
        instruments:
          hydrated.instruments && hydrated.instruments.length > 0
            ? hydrated.instruments
            : baseSong.instruments,
        createdAt: baseSong.createdAt,
        rawTranscript: baseSong.rawTranscript,
      });
      const aiNotes = Array.isArray(data.changesSummary) ? data.changesSummary : [];
      const engineLine = data.engineUsed
        ? `${data.usedFallback ? 'Backup engine' : 'AI engine'}: ${data.engineUsed}.`
        : '';
      setChangesSummary([
        ...(instantReport.fixCount > 0 ? instantReport.summary : []),
        ...aiNotes,
        ...(engineLine ? [engineLine] : []),
      ]);
      setShowRefineDrawer(false);
      setRefinePrompt('');
      onTransposeChange(0);
    } catch (err) {
      const msg =
        err instanceof DOMException && err.name === 'AbortError'
          ? 'Online AI check timed out — your instant barline and punctuation fixes were already applied.'
          : err instanceof Error
          ? `${err.message}${instantReport.fixCount > 0 ? ' (Instant barline & punctuation fixes were already applied.)' : ''}`
          : 'Something went wrong while refining.';
      setErrorMessage(msg);
      setChangesSummary(instantReport.fixCount > 0 ? instantReport.summary : []);
    } finally {
      window.clearTimeout(timeoutId);
      setIsRefining(false);
    }
  };

  const handleArrangePlayback = async () => {
    setErrorMessage(null);
    setChangesSummary([]);
    stopAllPlayback();
    setIsArranging(true);
    try {
      const response = await fetch('/api/songs/arrange-playback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          song: {
            title: song.title,
            composer: song.composer,
            key: song.key,
            timeSignature: song.timeSignature,
            tempo: song.tempo,
            style: song.style,
            purpose: song.purpose,
            instruments: song.instruments,
            meterLabel: song.meterLabel,
            mood: song.mood,
            musicalNotes: song.musicalNotes,
            abc: activeAbc,
            sections: song.sections,
          },
        }),
      });
      const data = (await response.json()) as {
        song?: Omit<Song, 'id' | 'createdAt' | 'updatedAt' | 'source'>;
        arrangement?: PlaybackArrangement;
        notes?: string[];
        error?: string;
      };
      if (!response.ok || !data.song) {
        throw new Error(data.error || 'Could not arrange this song for playback right now.');
      }

      const hydrated = hydrateSong(
        {
          ...data.song,
          arrangement: data.arrangement || data.song.arrangement,
        },
        song.source
      );
      pushUndoSnapshot(true);
      setAutoSyncStaff(true);
      onUpdateSong({
        ...hydrated,
        id: song.id,
        purpose: hydrated.purpose || song.purpose,
        instruments:
          hydrated.instruments && hydrated.instruments.length > 0
            ? hydrated.instruments
            : song.instruments,
        arrangement: data.arrangement || hydrated.arrangement || activeArrangement,
        createdAt: song.createdAt,
        rawTranscript: song.rawTranscript,
      });

      const summaryList: string[] = [];
      if (data.arrangement?.summary) summaryList.push(data.arrangement.summary);
      if (Array.isArray(data.notes)) summaryList.push(...data.notes);
      setChangesSummary(
        summaryList.length > 0
          ? summaryList
          : ['Prepared every note, chord, and sound setting for crisp full-ensemble playback.']
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Something went wrong while arranging the sound.'
      );
    } finally {
      setIsArranging(false);
    }
  };

  const menuActionsRef = useRef<StudioMenuActions | null>(null);
  const latestMenuHandlersRef = useRef({
    setDisplayMode,
    setSolfaPosition,
    toggleEditingScore: () => setIsEditingScore((prev) => !prev),
    toggleSolfaPad: () => setShowSolfaPad((prev) => !prev),
    toggleSongSettings: () => setShowSongSettings((prev) => !prev),
    toggleChecker: () => setShowChecker((prev) => !prev),
    toggleRefineDrawer: () => setShowRefineDrawer((prev) => !prev),
    enableSatbMode,
    undo: handleUndo,
    arrangePlayback: handleArrangePlayback,
    toggleLayer: toggleEnsembleLayer,
    setPianoStyle: handlePianoStyleChange,
    addSection,
  });

  latestMenuHandlersRef.current = {
    setDisplayMode,
    setSolfaPosition,
    toggleEditingScore: () => setIsEditingScore((prev) => !prev),
    toggleSolfaPad: () => setShowSolfaPad((prev) => !prev),
    toggleSongSettings: () => setShowSongSettings((prev) => !prev),
    toggleChecker: () => setShowChecker((prev) => !prev),
    toggleRefineDrawer: () => setShowRefineDrawer((prev) => !prev),
    enableSatbMode,
    undo: handleUndo,
    arrangePlayback: handleArrangePlayback,
    toggleLayer: toggleEnsembleLayer,
    setPianoStyle: handlePianoStyleChange,
    addSection,
  };

  if (!menuActionsRef.current) {
    menuActionsRef.current = {
      setDisplayMode: (mode) => latestMenuHandlersRef.current.setDisplayMode(mode),
      setSolfaPosition: (pos) => latestMenuHandlersRef.current.setSolfaPosition(pos),
      toggleEditingScore: () => latestMenuHandlersRef.current.toggleEditingScore(),
      toggleSolfaPad: () => latestMenuHandlersRef.current.toggleSolfaPad(),
      toggleSongSettings: () => latestMenuHandlersRef.current.toggleSongSettings(),
      toggleChecker: () => latestMenuHandlersRef.current.toggleChecker(),
      toggleRefineDrawer: () => latestMenuHandlersRef.current.toggleRefineDrawer(),
      enableSatbMode: () => latestMenuHandlersRef.current.enableSatbMode(),
      undo: () => latestMenuHandlersRef.current.undo(),
      arrangePlayback: () => latestMenuHandlersRef.current.arrangePlayback(),
      toggleLayer: (key) => latestMenuHandlersRef.current.toggleLayer(key),
      setPianoStyle: (style) => latestMenuHandlersRef.current.setPianoStyle(style),
      addSection: (kind) => latestMenuHandlersRef.current.addSection(kind),
    };
  }

  useEffect(() => {
    if (!onRegisterMenu || !menuActionsRef.current) return;
    onRegisterMenu(
      {
        displayMode,
        solfaPosition,
        isEditingScore,
        showSolfaPad,
        showSongSettings,
        showChecker,
        showRefineDrawer,
        showSatbRows,
        issueCount: issues.length,
        undoCount: undoStack.length,
        isArranging,
        isRefining,
        ensembleLayers,
        pianoStyle: activeArrangement.pianoStyle,
      },
      menuActionsRef.current
    );
  }, [
    onRegisterMenu,
    displayMode,
    solfaPosition,
    isEditingScore,
    showSolfaPad,
    showSongSettings,
    showChecker,
    showRefineDrawer,
    showSatbRows,
    issues.length,
    undoStack.length,
    isArranging,
    isRefining,
    ensembleLayers,
    activeArrangement.pianoStyle,
  ]);

  const activePartsList: Array<'S' | 'A' | 'T' | 'B'> =
    song.purpose === 'duet-trio' ? ['S', 'A', 'B'] : ['S', 'A', 'T', 'B'];

  return (
    <div className="space-y-4">
      {/* Calm Minimal Mode & Playback Bar */}
      <div className="flex items-center justify-between gap-3 no-print">
        <div className="flex items-center gap-1 p-1 rounded-lg bg-stone-200/70">
          {(
            [
              { id: 'solfa', label: 'Write' },
              { id: 'staff', label: 'Staff' },
              { id: 'dual', label: 'Dual' },
            ] as const
          ).map((mode) => (
            <button
              key={mode.id}
              type="button"
              onClick={() => setDisplayMode(mode.id)}
              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                displayMode === mode.id
                  ? 'bg-white text-[#141416] shadow-xs'
                  : 'text-stone-700 hover:text-[#141416]'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {undoStack.length > 0 && (
            <button
              type="button"
              onClick={handleUndo}
              aria-label="Undo last change"
              title="Undo last change"
              className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-50 transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          )}

          {(playingSectionId !== null || playingLineId !== null) && !isPlayingScript ? (
            <button
              type="button"
              onClick={stopAllPlayback}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="w-3 h-3 fill-current" />
              Stop
            </button>
          ) : (
            <button
              type="button"
              onClick={handleTogglePlayScript}
              disabled={!hasAnyLayerOn && !isPlayingScript}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 ${
                isPlayingScript
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-[#141416] text-white hover:bg-[#27272A]'
              }`}
              title={isPlayingScript ? 'Stop playback' : 'Play the whole song'}
            >
              {isPlayingScript ? (
                <Square className="w-3 h-3 fill-current" />
              ) : (
                <Play className="w-3 h-3 fill-current" />
              )}
              {isPlayingScript ? 'Stop' : 'Play'}
            </button>
          )}
        </div>
      </div>

      {/* Live Playing Note Readout */}
      {liveProgress && (isPlayingScript || playingSectionId !== null || playingLineId !== null) && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2 text-xs text-blue-950 no-print"
          aria-live="polite"
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-block w-2 h-2 rounded-full bg-blue-600 animate-pulse" aria-hidden="true" />
            <span className="font-medium">{liveProgress.label}</span>
            <span className="text-blue-700/80 tabular-nums">
              Bar {liveProgress.barNumber} / {liveProgress.totalBars}
            </span>
          </div>
          <span className="font-mono font-semibold text-blue-800 text-sm tracking-wide">
            {liveProgress.noteText || '·'}
          </span>
        </div>
      )}

      {/* Work Checker & Sol-fa Rules Guide */}
      {showChecker && (
        <WorkCheckerPanel
          issues={issues}
          timeSignature={song.timeSignature}
          onAutoTidy={handleAutoTidy}
          onDeepCheck={handleRefineSong}
          isRefining={isRefining}
          onClose={() => setShowChecker(false)}
        />
      )}

      {/* Polish Drawer */}
      {showRefineDrawer && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3 no-print">
          <div className="flex items-start justify-between gap-4">
            <p className="text-sm text-stone-800">
              Refines punctuation, pauses, Sol-fa barlines, SATB harmony, and chords while keeping your words intact.
            </p>
            <button
              type="button"
              onClick={() => setShowRefineDrawer(false)}
              className="text-sm font-medium text-stone-700 hover:text-[#141416] cursor-pointer shrink-0"
            >
              Close
            </button>
          </div>
          <div className="flex flex-wrap sm:flex-nowrap gap-2">
            <input
              type="text"
              value={refinePrompt}
              onChange={(e) => setRefinePrompt(e.target.value)}
              placeholder="Optional direction (e.g. 'Harmonize for SATB choir', 'Fix punctuation pauses')"
              className="flex-1 rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="button"
              onClick={handleRefineSong}
              disabled={isRefining}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-4 h-4" />
              {isRefining ? 'Polishing...' : 'Apply'}
            </button>
          </div>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 no-print">
          {errorMessage}
        </div>
      )}

      {changesSummary.length > 0 && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 flex items-start justify-between gap-3 no-print">
          <ul className="list-disc list-inside text-xs text-emerald-900 space-y-0.5">
            {changesSummary.map((note, idx) => (
              <li key={idx}>{note}</li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setChangesSummary([])}
            className="text-sm font-medium text-emerald-900 hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sol-fa Pad toggled from Menu */}
      {showSolfaPad && (displayMode === 'solfa' || displayMode === 'dual') && isEditingScore && (
        <SolfaPalette
          currentKey={displayedKey}
          instruments={song.instruments || []}
          targetLabel={activeTarget?.label || 'Click a Sol-fa or Chord line to insert'}
          onInsert={handleInsertToken}
        />
      )}

      {/* Primary Printable Manuscript Sheet */}
      <article className="print-sheet rounded-xl border border-stone-200 bg-white px-6 py-7 md:px-10 md:py-9 space-y-7">
        {/* Song Header & Metadata */}
        <header className="space-y-4 border-b border-stone-200 pb-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex-1 min-w-[240px]">
              <input
                type="text"
                aria-label="Song title"
                value={song.title}
                onChange={(e) => patchSong({ title: e.target.value })}
                className="w-full font-display text-3xl md:text-4xl font-semibold tracking-tight text-[#141416] bg-transparent border-0 p-0 focus:outline-none focus:ring-0"
                placeholder="Untitled Script"
              />
              <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-stone-700">
                <input
                  type="text"
                  aria-label="Composer name"
                  value={song.composer}
                  onChange={(e) => patchSong({ composer: e.target.value })}
                  className="bg-transparent border-0 p-0 text-sm text-stone-800 focus:outline-none focus:text-[#141416] w-auto min-w-[90px] max-w-[200px]"
                  placeholder="Composer"
                />
                <span aria-hidden="true">·</span>
                <span>{purposeMeta.shortLabel}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => playKeyReferenceChord(displayedKey)}
                  className="tabular-nums font-semibold text-blue-700 hover:underline cursor-pointer"
                  title="Hear key chord"
                >
                  Doh is {displayedKey}
                </button>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums font-medium">{song.timeSignature}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{song.tempo} BPM</span>
                <span aria-hidden="true">·</span>
                <span>{song.style}</span>
                {savedNotice && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                      <Save className="w-3.5 h-3.5" />
                      Saved
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Inline Key/Time/Tempo/Instrument Controls — toggled from Menu */}
          {showSongSettings && isEditingScore && (displayMode === 'solfa' || displayMode === 'dual') && (
            <div className="space-y-3 pt-2 no-print">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="block space-y-1">
                  <span className="text-sm font-medium text-stone-700">Doh is (Key)</span>
                  <select
                    value={song.key}
                    onChange={(e) => {
                      const nextKey = e.target.value;
                      patchSong({ key: nextKey });
                      onTransposeChange(0);
                      playKeyReferenceChord(nextKey);
                    }}
                    className="w-full rounded-md border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {MUSICAL_KEYS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-sm font-medium text-stone-700">Time Signature</span>
                  <select
                    value={song.timeSignature}
                    onChange={(e) => patchSong({ timeSignature: e.target.value })}
                    className="w-full rounded-md border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {TIME_SIGNATURES.map((ts) => (
                      <option key={ts} value={ts}>
                        {TIME_SIGNATURE_LABELS[ts] || ts}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-sm font-medium text-stone-700">
                    Tempo ({getTempoMarking(song.tempo).split(' ')[0]})
                  </span>
                  <input
                    type="number"
                    min={40}
                    max={220}
                    value={song.tempo}
                    onChange={(e) => patchSong({ tempo: Number(e.target.value) || 80 })}
                    className="w-full rounded-md border border-stone-300 bg-stone-50 px-3 py-2 text-sm tabular-nums text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-sm font-medium text-stone-700">Style</span>
                  <select
                    value={song.style}
                    onChange={(e) => patchSong({ style: e.target.value })}
                    className="w-full rounded-md border border-stone-300 bg-stone-50 px-3 py-2 text-sm text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {SONG_STYLES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ALL_INSTRUMENTS.map((inst) => {
                  const selected = (song.instruments || []).includes(inst);
                  return (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => toggleInstrumentTag(inst)}
                      className={`px-3 py-1.5 text-sm font-medium rounded border transition-colors cursor-pointer ${
                        selected
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
                      }`}
                    >
                      {inst}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>

        {/* Staff Preview Section — Live Compiled from Tonic Sol-fa! */}
        {(displayMode === 'staff' || displayMode === 'dual') && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="text-sm font-semibold text-stone-800">
                  {displayMode === 'dual' ? 'Staff with Sol-fa' : 'Staff Preview'}
                </h2>
                {autoSyncStaff && (
                  <span className="inline-flex items-center gap-1 text-sm text-emerald-700 font-medium">
                    <Check className="w-4 h-4" />
                    Synced
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 no-print">
                {displayMode === 'dual' && (
                  <div className="flex items-center gap-1 p-0.5 rounded-lg bg-stone-200/70">
                    {(
                      [
                        { id: 'above', label: 'Sol-fa Above' },
                        { id: 'below', label: 'Sol-fa Below' },
                      ] as const
                    ).map((pos) => (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => setSolfaPosition(pos.id)}
                        className={`px-3 py-1 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                          solfaPosition === pos.id
                            ? 'bg-white text-[#141416] shadow-xs'
                            : 'text-stone-700 hover:text-[#141416]'
                        }`}
                      >
                        {pos.label}
                      </button>
                    ))}
                  </div>
                )}

                {showSatbRows && (
                  <button
                    type="button"
                    onClick={() => setUseMultiVoiceStaff((prev) => !prev)}
                    className="text-sm font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    {useMultiVoiceStaff ? 'Show Melody Only' : 'Show All SATB Staves'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowAbcEditor((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-sm text-stone-700 hover:text-[#141416] transition-colors cursor-pointer"
                >
                  <Code2 className="w-4 h-4" />
                  {showAbcEditor ? 'Hide ABC' : 'ABC Source'}
                  {showAbcEditor ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <StaffNotationViewer
              abc={activeAbc}
              baseKey={song.key}
              transpose={transpose}
              onTransposeChange={onTransposeChange}
              song={song}
              layers={ensembleLayers}
              onLayersChange={(next) => {
                stopAllPlayback();
                setEnsembleLayers(next);
              }}
            />

            {showAbcEditor && (
              <div className="space-y-2 pt-2 no-print">
                <div className="flex items-center justify-between gap-2 text-xs text-stone-600">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSyncStaff}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        if (!checked) {
                          onUpdateSong({ ...song, abc: liveCompiledAbc, updatedAt: new Date().toISOString() });
                        }
                        setAutoSyncStaff(checked);
                      }}
                      className="accent-blue-700"
                    />
                    <span>Auto-compile from your Tonic Sol-fa lines</span>
                  </label>
                </div>
                <textarea
                  value={activeAbc}
                  onFocus={(e) => {
                    activeElementRef.current = e.currentTarget;
                    setActiveTarget({ kind: 'abc', label: 'ABC Staff Notation' });
                  }}
                  onChange={(e) => {
                    setAutoSyncStaff(false);
                    patchSong({ abc: e.target.value }, true);
                  }}
                  rows={8}
                  spellCheck={false}
                  className="w-full rounded-lg border border-stone-200 bg-stone-50 p-3.5 font-mono text-xs leading-relaxed text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
                />
              </div>
            )}
          </section>
        )}

        {/* Tonic Sol-fa, SATB & Lyrics Section */}
        {(displayMode === 'solfa' || displayMode === 'dual') && (
          <section className={`space-y-6 ${displayMode === 'dual' ? 'border-t border-stone-200 pt-6' : ''}`}>
            {song.sections.length === 0 ? (
              <div className="rounded-lg border border-dashed border-stone-300 p-8 text-center space-y-3">
                <p className="text-sm text-stone-600">
                  Start your script by adding a section below.
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => addSection('Verse')}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] cursor-pointer"
                  >
                    Add Verse 1
                  </button>
                  <button
                    type="button"
                    onClick={() => addSection('Chorus')}
                    className="px-4 py-2 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-800 hover:bg-stone-50 cursor-pointer"
                  >
                    Add Chorus
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-7">
                {song.sections.map((section, sIdx) => (
                  <div key={section.id} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {isEditingScore ? (
                          <input
                            type="text"
                            value={section.label}
                            onChange={(e) =>
                              updateSection(section.id, (sec) => ({ ...sec, label: e.target.value }))
                            }
                            className="font-display text-xl font-semibold text-blue-800 bg-stone-50 border border-stone-200 rounded px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        ) : (
                          <h3 className="font-display text-xl font-semibold text-blue-800">
                            {section.label}
                          </h3>
                        )}
                        <button
                          type="button"
                          onClick={() => handleTogglePlaySection(section)}
                          disabled={!hasAnyLayerOn && playingSectionId !== section.id}
                          title={
                            playingSectionId === section.id
                              ? `Stop ${section.label}`
                              : `Play ${section.label} with active instruments`
                          }
                          aria-label={
                            playingSectionId === section.id
                              ? `Stop ${section.label}`
                              : `Play ${section.label}`
                          }
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40 no-print ${
                            playingSectionId === section.id
                              ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                              : 'border-stone-200 bg-white text-blue-700 hover:bg-blue-50'
                          }`}
                        >
                          {playingSectionId === section.id ? (
                            <>
                              <Square className="w-2.5 h-2.5 fill-current" />
                              Stop
                            </>
                          ) : (
                            <>
                              <Play className="w-2.5 h-2.5 fill-current" />
                              Play
                            </>
                          )}
                        </button>
                      </div>

                      {isEditingScore && (
                        <div className="flex items-center gap-1 no-print">
                          <button
                            type="button"
                            disabled={sIdx === 0}
                            onClick={() => moveSection(sIdx, -1)}
                            title="Move section up"
                            aria-label={`Move ${section.label} up`}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={sIdx === song.sections.length - 1}
                            onClick={() => moveSection(sIdx, 1)}
                            title="Move section down"
                            aria-label={`Move ${section.label} down`}
                            className="w-7 h-7 inline-flex items-center justify-center rounded-md border border-stone-200 text-stone-600 hover:bg-stone-50 disabled:opacity-30 cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => addLine(section.id)}
                            className="inline-flex items-center gap-1 ml-1 px-2.5 py-1 text-xs font-medium rounded-md border border-stone-200 text-stone-700 hover:bg-stone-50 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Line
                          </button>
                          <button
                            type="button"
                            onClick={() => removeSection(section.id)}
                            aria-label={`Remove ${section.label}`}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-stone-600 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-4">
                      {section.lines.map((line, lIdx) => {
                        const lineNum = lIdx + 1;
                        const hasLineParts = Boolean(
                          line.parts?.S?.trim() ||
                            line.parts?.A?.trim() ||
                            line.parts?.T?.trim() ||
                            line.parts?.B?.trim()
                        );
                        const primarySolfa = showSatbRows
                          ? line.parts?.S || ''
                          : line.solfa;
                        const barCount = countBars(primarySolfa);

                        return (
                          <div
                            key={line.id}
                            className={
                              isEditingScore
                                ? 'rounded-lg border border-stone-200 bg-stone-50/70 p-4 space-y-2.5'
                                : 'space-y-1 overflow-x-auto pb-2 border-b border-stone-100 last:border-b-0'
                            }
                          >
                            {isEditingScore ? (
                              <>
                                {/* Per-line reorder, bar trim/add, and delete controls */}
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-stone-200/70">
                                  <span className="text-sm font-medium text-stone-700 tabular-nums">
                                    Line {lineNum} · {barCount} {barCount === 1 ? 'bar' : 'bars'}
                                  </span>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={!primarySolfa.trim()}
                                      onClick={() => handleTogglePlayLine(line)}
                                      title={
                                        playingLineId === line.id
                                          ? 'Stop playing this line'
                                          : 'Hear this line (plays harmony if SATB is filled)'
                                      }
                                      aria-label={
                                        playingLineId === line.id
                                          ? `Stop line ${lineNum}`
                                          : `Play line ${lineNum}`
                                      }
                                      className={`w-8 h-8 inline-flex items-center justify-center rounded border transition-colors disabled:opacity-30 cursor-pointer ${
                                        playingLineId === line.id
                                          ? 'border-blue-700 bg-blue-700 text-white'
                                          : 'border-stone-300 bg-white text-blue-700 hover:bg-blue-50'
                                      }`}
                                    >
                                      {playingLineId === line.id ? (
                                        <Square className="w-3.5 h-3.5 fill-current" />
                                      ) : (
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                      )}
                                    </button>
                                    <span className="w-px h-5 bg-stone-300 mx-0.5" aria-hidden="true" />
                                    <button
                                      type="button"
                                      onClick={() => handleAddBarOnLine(section.id, line)}
                                      title="Add a new empty bar to this line"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-sm font-medium rounded border border-stone-300 bg-white text-stone-800 hover:bg-stone-100 cursor-pointer"
                                    >
                                      <Plus className="w-3.5 h-3.5" />
                                      Bar
                                    </button>
                                    <button
                                      type="button"
                                      disabled={barCount === 0}
                                      onClick={() => handleTrimBarOnLine(section.id, line)}
                                      title="Remove the last bar from this line"
                                      className="inline-flex items-center gap-1 px-2.5 py-1 text-sm font-medium rounded border border-stone-300 bg-white text-stone-800 hover:bg-stone-100 disabled:opacity-35 cursor-pointer"
                                    >
                                      <Minus className="w-3.5 h-3.5" />
                                      Bar
                                    </button>

                                    <span className="w-px h-5 bg-stone-300 mx-0.5" aria-hidden="true" />

                                    <button
                                      type="button"
                                      disabled={lIdx === 0}
                                      onClick={() => moveLine(section.id, lIdx, -1)}
                                      title="Move this line above the previous line"
                                      aria-label={`Move line ${lineNum} up`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowUp className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={lIdx === section.lines.length - 1}
                                      onClick={() => moveLine(section.id, lIdx, 1)}
                                      title="Move this line below the next line"
                                      aria-label={`Move line ${lineNum} down`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded border border-stone-300 bg-white text-stone-700 hover:bg-stone-100 disabled:opacity-30 cursor-pointer"
                                    >
                                      <ArrowDown className="w-4 h-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeLine(section.id, line.id)}
                                      title="Delete this line"
                                      aria-label={`Delete line ${lineNum}`}
                                      className="w-8 h-8 inline-flex items-center justify-center rounded border border-stone-300 bg-white text-stone-600 hover:text-red-700 hover:border-red-300 cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  </div>
                                </div>

                                <label className="block space-y-1">
                                  <span className="text-sm font-medium text-stone-700">Chords</span>
                                  <input
                                    type="text"
                                    value={line.chords}
                                    onFocus={(e) => {
                                      activeElementRef.current = e.currentTarget;
                                      setActiveTarget({
                                        kind: 'line',
                                        sectionId: section.id,
                                        lineId: line.id,
                                        field: 'chords',
                                        label: `${section.label} · Line ${lineNum} Chords`,
                                      });
                                    }}
                                    onChange={(e) =>
                                      updateLine(section.id, line.id, 'chords', e.target.value)
                                    }
                                    placeholder="C        G        Am       F"
                                    className="w-full rounded border border-stone-300 bg-white px-3 py-2 font-mono text-sm font-medium text-stone-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                  />
                                </label>

                                {showSatbRows ? (
                                  <div className="space-y-2">
                                    {activePartsList.map((partKey) => {
                                      const fullName =
                                        partKey === 'S'
                                          ? 'Soprano'
                                          : partKey === 'A'
                                          ? 'Alto'
                                          : partKey === 'T'
                                          ? 'Tenor'
                                          : 'Bass';
                                      return (
                                        <div key={partKey} className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                                          <span className="w-20 text-sm font-semibold text-stone-800 shrink-0">
                                            {fullName}
                                          </span>
                                          <input
                                            type="text"
                                            value={line.parts?.[partKey] || ''}
                                            onFocus={(e) => {
                                              activeElementRef.current = e.currentTarget;
                                              setActiveTarget({
                                                kind: 'part',
                                                sectionId: section.id,
                                                lineId: line.id,
                                                part: partKey,
                                                label: `${section.label} · Line ${lineNum} (${fullName})`,
                                              });
                                            }}
                                            onChange={(e) =>
                                              updateLinePart(
                                                section.id,
                                                line.id,
                                                partKey,
                                                e.target.value
                                              )
                                            }
                                            placeholder="| d : r : m : f | s : - : - : - |"
                                            className="flex-1 rounded border border-stone-300 bg-white px-3 py-2 font-mono text-sm font-medium text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                          />
                                        </div>
                                      );
                                    })}
                                    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3">
                                      <span className="w-20 text-sm font-medium text-stone-700 shrink-0">
                                        Cue
                                      </span>
                                      <input
                                        type="text"
                                        value={line.parts?.inst || ''}
                                        onFocus={(e) => {
                                          activeElementRef.current = e.currentTarget;
                                          setActiveTarget({
                                            kind: 'part',
                                            sectionId: section.id,
                                            lineId: line.id,
                                            part: 'inst',
                                            label: `${section.label} · Line ${lineNum} Instrument Cue`,
                                          });
                                        }}
                                        onChange={(e) =>
                                          updateLinePart(
                                            section.id,
                                            line.id,
                                            'inst',
                                            e.target.value
                                          )
                                        }
                                        placeholder="Optional instrument cue"
                                        className="flex-1 rounded border border-stone-300 bg-white px-3 py-2 text-sm italic text-stone-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                      />
                                    </div>
                                  </div>
                                ) : (
                                  <label className="block space-y-1">
                                    <span className="text-sm font-medium text-stone-700">Tonic Sol-fa</span>
                                    <input
                                      type="text"
                                      value={line.solfa}
                                      onFocus={(e) => {
                                        activeElementRef.current = e.currentTarget;
                                        setActiveTarget({
                                          kind: 'line',
                                          sectionId: section.id,
                                          lineId: line.id,
                                          field: 'solfa',
                                          label: `${section.label} · Line ${lineNum} Sol-fa`,
                                        });
                                      }}
                                      onChange={(e) =>
                                        updateLine(section.id, line.id, 'solfa', e.target.value)
                                      }
                                      placeholder="| d : r : m : f | s : - : - : - |"
                                      className="w-full rounded border border-stone-300 bg-white px-3 py-2 font-mono text-sm font-medium text-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                                    />
                                  </label>
                                )}

                                <label className="block space-y-1">
                                  <span className="text-sm font-medium text-stone-700">Lyrics</span>
                                  <input
                                    type="text"
                                    value={line.lyrics}
                                    onFocus={(e) => {
                                      activeElementRef.current = e.currentTarget;
                                      setActiveTarget({
                                        kind: 'line',
                                        sectionId: section.id,
                                        lineId: line.id,
                                        field: 'lyrics',
                                        label: `${section.label} · Line ${lineNum} Lyrics`,
                                      });
                                    }}
                                    onChange={(e) =>
                                      updateLine(section.id, line.id, 'lyrics', e.target.value)
                                    }
                                    placeholder="Write lyrics matching the Sol-fa phrase..."
                                    className="w-full rounded border border-stone-300 bg-white px-3 py-2 text-base text-[#141416] focus:outline-none focus:ring-2 focus:ring-blue-600"
                                  />
                                </label>
                              </>
                            ) : (
                              <>
                                {line.chords.trim() && (
                                  <pre className="font-mono text-sm font-semibold text-stone-700 whitespace-pre leading-snug">
                                    {hasLineParts ? `          ${line.chords}` : line.chords}
                                  </pre>
                                )}

                                {hasLineParts ? (
                                  <div className="space-y-1">
                                    {(['S', 'A', 'T', 'B'] as const).map((partKey) => {
                                      const val = line.parts?.[partKey];
                                      if (!val?.trim()) return null;
                                      const fullName =
                                        partKey === 'S'
                                          ? 'Soprano'
                                          : partKey === 'A'
                                          ? 'Alto'
                                          : partKey === 'T'
                                          ? 'Tenor'
                                          : 'Bass';
                                      return (
                                        <div key={partKey} className="flex items-baseline gap-3">
                                          <span className="w-20 text-sm font-bold text-stone-900 shrink-0">
                                            {fullName}:
                                          </span>
                                          <pre className="font-mono text-base font-medium text-blue-800 whitespace-pre leading-snug">
                                            {val}
                                          </pre>
                                        </div>
                                      );
                                    })}
                                    {line.parts?.inst?.trim() && (
                                      <p className="text-sm italic text-stone-700 pl-23">
                                        Inst: {line.parts.inst}
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  line.solfa.trim() && (
                                    <pre className="font-mono text-base font-medium text-blue-800 whitespace-pre leading-snug">
                                      {line.solfa}
                                    </pre>
                                  )
                                )}

                                {line.lyrics.trim() && (
                                  <p
                                    className={`font-display text-lg text-[#141416] leading-relaxed ${
                                      hasLineParts ? 'pl-7' : ''
                                    }`}
                                  >
                                    {line.lyrics}
                                  </p>
                                )}
                                {line.note?.trim() && (
                                  <p
                                    className={`text-xs italic text-stone-500 ${
                                      hasLineParts ? 'pl-7' : ''
                                    }`}
                                  >
                                    {line.note}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {isEditingScore && (
              <div className="flex items-center border-t border-stone-200 pt-4 no-print">
                <label className="inline-flex items-center gap-2 text-xs text-stone-600">
                  <span>Add section</span>
                  <select
                    aria-label="Add section"
                    defaultValue=""
                    onChange={(e) => {
                      const val = e.target.value as SectionKind;
                      if (val) {
                        addSection(val);
                        e.target.value = '';
                      }
                    }}
                    className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-800 hover:bg-stone-50 focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                  >
                    <option value="" disabled>
                      Choose...
                    </option>
                    {SECTION_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {kind}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </section>
        )}

        {/* Musical Notes */}
        {(song.musicalNotes?.trim() || (isEditingScore && displayMode !== 'staff')) && (
          <section className="border-t border-stone-200 pt-5 space-y-2">
            <h2 className="text-sm font-semibold text-stone-800">
              Performance Notes
            </h2>
            {isEditingScore ? (
              <textarea
                value={song.musicalNotes || ''}
                onChange={(e) => patchSong({ musicalNotes: e.target.value })}
                rows={2}
                placeholder="Breathing spots, dynamic swells, choir entries..."
                className="w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-700 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white"
              />
            ) : (
              <p className="text-sm text-stone-600 leading-relaxed max-w-3xl">
                {song.musicalNotes}
              </p>
            )}
          </section>
        )}
      </article>
    </div>
  );
}
