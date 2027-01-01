import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ComponentType, type ErrorInfo, type ReactNode } from 'react';
import { ArrowUp, Menu } from 'lucide-react';
import type { AppView, ScriptSetupConfig, Song, SongSection } from './types/song';
import { SAMPLE_SONGS } from './lib/sampleSongs';
import { createId } from './lib/musicUtils';
import { getPurposeMeta } from './lib/solfaRules';
import { StudioView } from './components/StudioView';
import { VoiceScanView } from './components/VoiceScanView';
import {
  AppDrawer,
  type StudioMenuActions,
  type StudioMenuSnapshot,
} from './components/AppDrawer';
import { OfflineIndicator } from './components/PWAInstallButton';

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch {
      await new Promise((resolve) => window.setTimeout(resolve, 250));
      return await factory();
    }
  });
}

class ViewErrorBoundary extends Component<
  { children: ReactNode; resetKey: string },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('View failed to load:', error, info);
  }

  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-xl border border-stone-200 bg-white px-6 py-10 text-center space-y-3">
          <p className="text-sm font-medium text-[#141416]">
            This view could not finish loading.
          </p>
          <p className="text-xs text-stone-600">
            The app may have just updated. Reload the page or try opening the view again.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center px-4 py-2 text-xs font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors cursor-pointer"
          >
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

const ImageAlignView = lazyWithRetry(() =>
  import('./components/ImageAlignView').then((m) => ({ default: m.ImageAlignView }))
);
const SongbookView = lazyWithRetry(() =>
  import('./components/SongbookView').then((m) => ({ default: m.SongbookView }))
);
const ExportModal = lazyWithRetry(() =>
  import('./components/ExportModal').then((m) => ({ default: m.ExportModal }))
);
const ScriptSetupModal = lazyWithRetry(() =>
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [studioSnapshot, setStudioSnapshot] = useState<StudioMenuSnapshot | null>(null);
  const studioActionsRef = useRef<StudioMenuActions | null>(null);

  useEffect(() => {
    const onScroll = () => {
      setShowScrollButton(window.scrollY > 140);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleRegisterStudioMenu = useCallback(
    (snapshot: StudioMenuSnapshot, actions: StudioMenuActions) => {
      setStudioSnapshot(snapshot);
      studioActionsRef.current = actions;
    },
    []
  );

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
      {/* Clean Static Top Bar (scroll floating button takes over when scrolling) */}
      <header className="bg-[#F6F6F4] border-b border-stone-200 no-print">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setView('studio')}
            className="font-display text-2xl font-semibold tracking-tight text-[#141416] whitespace-nowrap shrink-0 cursor-pointer"
          >
            SolfaCraft
          </button>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setExportTarget(activeSong)}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export Score
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              className="w-10 h-10 inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white text-[#141416] hover:bg-stone-100 transition-colors shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 md:px-8 py-6 md:py-8">
        {view === 'studio' && (
          <StudioView
            song={activeSong}
            transpose={transpose}
            onTransposeChange={setTranspose}
            onUpdateSong={handleUpdateSong}
            onOpenNewScriptWizard={() => setShowSetupWizard(true)}
            onRegisterMenu={handleRegisterStudioMenu}
          />
        )}

        {view === 'voice' && (
          <VoiceScanView
            currentSongTitle={activeSong.title}
            onUseSong={handleAddAndOpenSong}
            onAppendSections={handleAppendSections}
          />
        )}

        <ViewErrorBoundary resetKey={view}>
          <Suspense
            fallback={
              <div className="rounded-xl border border-stone-200 bg-white px-6 py-12 text-center text-sm text-stone-500">
                Loading workspace...
              </div>
            }
          >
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
        </ViewErrorBoundary>
      </main>

      <footer className="border-t border-stone-200 bg-[#F6F6F4] no-print">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-6 flex flex-wrap items-center justify-between gap-3 text-sm text-stone-700">
          <span className="font-medium">A production of Kakaos©</span>
          <span className="text-xs text-stone-600">
            Pitch &amp; note extraction by{' '}
            <a
              href="https://github.com/openvpi/GAME"
              target="_blank"
              rel="noreferrer"
              className="underline hover:text-[#141416]"
            >
              OpenVPI GAME
            </a>
          </span>
          <span>We build things worth interacting with</span>
        </div>
      </footer>

      <OfflineIndicator />

      {/* Floating Scroll & Hamburger Button — appears only when scrolling */}
      {showScrollButton && !menuOpen && (
        <div className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full border border-stone-300 bg-white/95 backdrop-blur p-1.5 shadow-lg no-print">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            aria-label="Scroll to top"
            title="Back to top"
            className="w-10 h-10 inline-flex items-center justify-center rounded-full text-stone-800 hover:bg-stone-100 transition-colors cursor-pointer"
          >
            <ArrowUp className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            title="Open menu"
            className="inline-flex items-center gap-2 px-4 h-10 rounded-full bg-[#141416] text-white text-sm font-medium hover:bg-[#27272A] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Menu className="w-4 h-4" />
            Menu
          </button>
        </div>
      )}

      <AppDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        view={view}
        onSelectView={setView}
        onNewScript={() => setShowSetupWizard(true)}
        onExportScore={() => setExportTarget(activeSong)}
        studioSnapshot={studioSnapshot}
        studioActions={studioActionsRef.current}
      />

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
