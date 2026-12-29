import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { AppView, ScriptSetupConfig, Song, SongSection } from './types/song';
import { SAMPLE_SONGS } from './lib/sampleSongs';
import { createId } from './lib/musicUtils';
import { getPurposeMeta } from './lib/solfaRules';
import { StudioView } from './components/StudioView';

const VoiceScanView = lazy(() =>
  import('./components/VoiceScanView').then((m) => ({ default: m.VoiceScanView }))
);
const ImageAlignView = lazy(() =>
  import('./components/ImageAlignView').then((m) => ({ default: m.ImageAlignView }))
);
const SongbookView = lazy(() =>
  import('./components/SongbookView').then((m) => ({ default: m.SongbookView }))
);
const ExportModal = lazy(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const ScriptSetupModal = lazy(() =>
  import('./components/ScriptSetupModal').then((m) => ({ default: m.ScriptSetupModal }))
);

const STORAGE_KEY_SONGS = 'solfacraft.songs.v1';
const STORAGE_KEY_ACTIVE = 'solfacraft.activeSongId.v1';

function loadInitialSongs(): Song[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SONGS);
    if (raw) {
      const parsed = JSON.parse(raw) as Song[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return SAMPLE_SONGS;
}

function buildSongFromSetup(config: ScriptSetupConfig): Song {
  const now = new Date().toISOString();
  const meta = getPurposeMeta(config.purpose);

  const sections: SongSection[] = config.sectionTypes.map((kind, idx) => {
    const isMulti = meta.usesMultiParts;
    return {
      id: createId(`sec${idx}`),
      type: kind,
      label: kind === 'Verse' ? 'Verse 1' : kind,
      lines: [
        {
          id: createId(`ln${idx}`),
          chords: '',
          solfa: isMulti ? '' : '| d : r : m : f | s : - : - : - |',
          lyrics: '',
          parts: isMulti
            ? {
                S: '| d : r : m : f | s : - : - : - |',
                A: config.purpose === 'duet-trio' || config.purpose === 'choir-satb' || config.purpose === 'hymn'
                  ? '| s, : t, : d : r | m : - : - : - |'
                  : '',
                T: config.purpose === 'choir-satb' || config.purpose === 'hymn'
                  ? '| m : f : s : l | s : - : - : - |'
                  : '',
                B: '| d : s, : d : f, | d : - : - : - |',
                inst: '',
              }
            : undefined,
        },
      ],
    };
  });

  return {
    id: createId('song'),
    title: config.title,
    composer: config.composer,
    key: config.key,
    timeSignature: config.timeSignature,
    tempo: config.tempo,
    style: config.style,
    purpose: config.purpose,
    instruments: config.instruments,
    meterLabel: config.meterLabel,
    source: 'manual',
    createdAt: now,
    updatedAt: now,
    musicalNotes:
      config.purpose === 'choir-satb'
        ? 'SATB choir script prepared. Fill in Soprano, Alto, Tenor, and Bass rows below, then click Check Work to verify barlines and vocal ranges.'
        : '',
    abc: [
      'X:1',
      `T:${config.title}`,
      `C:${config.composer}`,
      `M:${config.timeSignature}`,
      'L:1/8',
      `Q:1/4=${config.tempo}`,
      `K:${config.key}`,
      '"C"C2 E2 G2 E2 | "F"F2 A2 G4 | "G"G2 F2 E2 D2 | "C"C6 z2 ||',
    ].join('\n'),
    sections,
  };
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'studio', label: 'Studio' },
  { id: 'voice', label: 'Voice Scan' },
  { id: 'scan', label: 'Scan & PDF' },
  { id: 'songbook', label: 'Songbook' },
];

export default function App() {
  const [view, setView] = useState<AppView>('studio');
  const [songs, setSongs] = useState<Song[]>(loadInitialSongs);
  const [activeSongId, setActiveSongId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ACTIVE);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return SAMPLE_SONGS[0].id;
  });
  const [transpose, setTranspose] = useState(0);
  const [exportTarget, setExportTarget] = useState<Song | null>(null);
  const [showSetupWizard, setShowSetupWizard] = useState(false);

  const activeSong = songs.find((s) => s.id === activeSongId) || songs[0] || SAMPLE_SONGS[0];

  const songsRef = useRef<Song[]>(songs);
  songsRef.current = songs;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY_SONGS, JSON.stringify(songsRef.current));
      } catch {
        // ignore quota errors
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [songs]);

  useEffect(() => {
    const flushSongs = () => {
      try {
        localStorage.setItem(STORAGE_KEY_SONGS, JSON.stringify(songsRef.current));
      } catch {
        // ignore quota errors
      }
    };
    window.addEventListener('beforeunload', flushSongs);
    document.addEventListener('visibilitychange', flushSongs);
    return () => {
      window.removeEventListener('beforeunload', flushSongs);
      document.removeEventListener('visibilitychange', flushSongs);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE, activeSong.id);
    } catch {
      // ignore
    }
  }, [activeSong.id]);

  const handleUpdateSong = (nextSong: Song) => {
    setSongs((prev) => prev.map((s) => (s.id === nextSong.id ? nextSong : s)));
  };

  const handleAddAndOpenSong = (newSong: Song) => {
    setSongs((prev) => [newSong, ...prev]);
    setActiveSongId(newSong.id);
    setTranspose(0);
    setView('studio');
  };

  const handleCreateFromWizard = (config: ScriptSetupConfig) => {
    handleAddAndOpenSong(buildSongFromSetup(config));
    setShowSetupWizard(false);
  };

  const handleAppendSections = (incoming: Song) => {
    const appendedSections = incoming.sections.map((sec) => ({
      ...sec,
      id: createId('sec'),
      lines: sec.lines.map((ln) => ({ ...ln, id: createId('ln') })),
    }));
    const updated: Song = {
      ...activeSong,
      sections: [...activeSong.sections, ...appendedSections],
      abc: `${activeSong.abc.trim()}\n${incoming.abc
        .split('\n')
        .filter((line) => !/^(X|T|C|M|L|Q|K):/i.test(line.trim()))
        .join('\n')}`.trim(),
      updatedAt: new Date().toISOString(),
    };
    handleUpdateSong(updated);
    setView('studio');
  };

  const handleReplaceActiveSong = (incoming: Song) => {
    const updated: Song = {
      ...incoming,
      id: activeSong.id,
      createdAt: activeSong.createdAt,
      updatedAt: new Date().toISOString(),
    };
    handleUpdateSong(updated);
    setTranspose(0);
    setView('studio');
  };

  const handleDuplicateSong = (songId: string) => {
    const original = songs.find((s) => s.id === songId);
    if (!original) return;
    const now = new Date().toISOString();
    const copy: Song = {
      ...original,
      id: createId('song'),
      title: `${original.title} (Copy)`,
      sections: original.sections.map((sec) => ({
        ...sec,
        id: createId('sec'),
        lines: sec.lines.map((ln) => ({ ...ln, id: createId('ln') })),
      })),
      createdAt: now,
      updatedAt: now,
    };
    setSongs((prev) => [copy, ...prev]);
  };

  const handleDeleteSong = (songId: string) => {
    setSongs((prev) => {
      const remaining = prev.filter((s) => s.id !== songId);
      if (remaining.length === 0) {
        const fallback = SAMPLE_SONGS[0];
        setActiveSongId(fallback.id);
        return [fallback];
      }
      if (activeSongId === songId) {
        setActiveSongId(remaining[0].id);
      }
      return remaining;
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F6F4] text-[#141416]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#F6F6F4]/95 backdrop-blur border-b border-stone-200 no-print">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('studio')}
            className="font-display text-xl font-semibold tracking-tight text-[#141416] whitespace-nowrap shrink-0 cursor-pointer"
          >
            SolfaCraft
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {NAV_ITEMS.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-blue-700 text-[#141416]'
                      : 'border-transparent text-stone-600 hover:text-[#141416]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setExportTarget(activeSong)}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Export Score
          </button>
        </div>

        <nav
          aria-label="Mobile navigation"
          className="md:hidden flex items-center gap-4 px-5 py-2 border-t border-stone-200 overflow-x-auto text-xs font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-700 text-[#141416]'
                    : 'border-transparent text-stone-600'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 md:px-8 py-7 md:py-9">
        {view === 'studio' && (
          <StudioView
            song={activeSong}
            transpose={transpose}
            onTransposeChange={setTranspose}
            onUpdateSong={handleUpdateSong}
            onOpenNewScriptWizard={() => setShowSetupWizard(true)}
          />
        )}

        <Suspense
          fallback={
            <div className="rounded-xl border border-stone-200 bg-white px-6 py-12 text-center text-sm text-stone-500">
              Loading workspace...
            </div>
          }
        >
          {view === 'voice' && (
            <VoiceScanView
              currentSongTitle={activeSong.title}
              onUseSong={handleAddAndOpenSong}
              onAppendSections={handleAppendSections}
            />
          )}

          {view === 'scan' && (
            <ImageAlignView
              currentSong={activeSong}
              onUseSong={handleAddAndOpenSong}
              onAppendSections={handleAppendSections}
              onReplaceCurrentSong={handleReplaceActiveSong}
              onExportSong={(song) => setExportTarget(song)}
              onOpenVoiceScan={() => setView('voice')}
            />
          )}

          {view === 'songbook' && (
            <SongbookView
              songs={songs}
              activeSongId={activeSong.id}
              onOpenSong={(id) => {
                setActiveSongId(id);
                setTranspose(0);
                setView('studio');
              }}
              onDuplicateSong={handleDuplicateSong}
              onDeleteSong={handleDeleteSong}
              onExportSong={(id) => {
                const found = songs.find((s) => s.id === id);
                if (found) setExportTarget(found);
              }}
              onCreateBlank={() => setShowSetupWizard(true)}
            />
          )}
        </Suspense>
      </main>

      <footer className="border-t border-stone-200 bg-[#F6F6F4] no-print">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-stone-500">
          <span>SolfaCraft · Tonic Sol-fa, SATB &amp; Staff Notation Studio</span>
          <span>Scripts save automatically on this device · Export anytime to PDF or Word</span>
        </div>
      </footer>

      {showSetupWizard && (
        <Suspense fallback={null}>
          <ScriptSetupModal
            onClose={() => setShowSetupWizard(false)}
            onCreateScript={handleCreateFromWizard}
          />
        </Suspense>
      )}

      {exportTarget && (
        <Suspense fallback={null}>
          <ExportModal
            song={exportTarget}
            transpose={exportTarget.id === activeSong.id ? transpose : 0}
            onClose={() => setExportTarget(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
