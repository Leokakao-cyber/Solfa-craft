import { useEffect, useState } from 'react';
import { Bell, Menu } from 'lucide-react';
import type { AppView, ScriptSetupConfig, Song, SongSection } from './types/song';
import { SAMPLE_SONGS } from './lib/sampleSongs';
import { createId } from './lib/musicUtils';
import { getPurposeMeta } from './lib/solfaRules';
import {
  getCurrentUser,
  signOutAccount,
  type UserProfile,
} from './lib/localAuth';
import {
  INITIAL_NOTIFICATIONS,
  type SolfaNotification,
} from './lib/notificationsData';
import { AuthScreen } from './components/AuthScreen';
import { AboutWelcomeView } from './components/AboutWelcomeView';
import { StudioView } from './components/StudioView';
import { VoiceScanView } from './components/VoiceScanView';
import { ImageAlignView } from './components/ImageAlignView';
import { SongbookView } from './components/SongbookView';
import { ExportModal } from './components/ExportModal';
import { ScriptSetupModal } from './components/ScriptSetupModal';
import { TourGuideModal } from './components/TourGuideModal';
import { NotificationsModal } from './components/NotificationsModal';
import { SuggestionBubble } from './components/SuggestionBubble';
import { MenuDrawer } from './components/MenuDrawer';

const STORAGE_KEY_SONGS = 'solfacraft.songs.v1';
const STORAGE_KEY_ACTIVE = 'solfacraft.activeSongId.v1';
const STORAGE_KEY_TOUR_SEEN = 'solfacraft.tourSeen.v1';
const STORAGE_KEY_NOTIFS = 'solfacraft.notifications.v1';
const STORAGE_KEY_THEME = 'solfacraft.theme.v1';

function loadInitialSongs(): Song[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SONGS);
    if (raw) {
      const parsed = JSON.parse(raw) as Song[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return SAMPLE_SONGS;
}

function loadInitialNotifications(): SolfaNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NOTIFS);
    if (raw) {
      const parsed = JSON.parse(raw) as SolfaNotification[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore
  }
  return INITIAL_NOTIFICATIONS;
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
                A:
                  config.purpose === 'duet-trio' ||
                  config.purpose === 'choir-satb' ||
                  config.purpose === 'hymn'
                    ? '| s, : t, : d : r | m : - : - : - |'
                    : '',
                T:
                  config.purpose === 'choir-satb' || config.purpose === 'hymn'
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
  { id: 'home', label: 'About' },
  { id: 'studio', label: 'Studio' },
  { id: 'voice', label: 'Voice Scan' },
  { id: 'scan', label: 'Image Align' },
  { id: 'songbook', label: 'Songbook' },
];

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(getCurrentUser);
  const [view, setView] = useState<AppView>('home');
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_THEME) === 'dark';
    } catch {
      return false;
    }
  });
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
  const [notifications, setNotifications] = useState<SolfaNotification[]>(
    loadInitialNotifications
  );
  const [showNotifications, setShowNotifications] = useState(false);
  const [showTourGuide, setShowTourGuide] = useState(false);
  const [showMenu, setShowMenu] = useState(false);

  const activeSong =
    songs.find((s) => s.id === activeSongId) || songs[0] || SAMPLE_SONGS[0];
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_THEME, darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SONGS, JSON.stringify(songs));
    } catch {
      // ignore
    }
  }, [songs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ACTIVE, activeSong.id);
    } catch {
      // ignore
    }
  }, [activeSong.id]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  const handleAuthenticated = (profile: UserProfile, isNewUser: boolean) => {
    setUser(profile);
    // Always show About SolfaCraft (by KAKAO) right after login/signup
    setView('home');
    if (isNewUser) {
      try {
        if (!localStorage.getItem(STORAGE_KEY_TOUR_SEEN)) {
          localStorage.setItem(STORAGE_KEY_TOUR_SEEN, '1');
        }
      } catch {
        // ignore
      }
    }
  };

  const handleSignOut = () => {
    signOutAccount();
    setUser(null);
    setView('home');
  };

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

  // App-style first screen: Login / Register ONLY (no Home page, no Guest access)
  if (!user) {
    return (
      <>
        <AuthScreen
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((prev) => !prev)}
          onAuthenticated={handleAuthenticated}
        />
        <SuggestionBubble darkMode={darkMode} />
      </>
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        darkMode
          ? 'bg-[#090B0A] text-[#F2F5F3]'
          : 'bg-[#F4F7F5] text-[#111513]'
      }`}
    >
      {/* Top Bar */}
      <header
        className={`sticky top-0 z-40 backdrop-blur border-b no-print ${
          darkMode
            ? 'bg-[#090B0A]/95 border-emerald-900/40'
            : 'bg-[#F4F7F5]/95 border-stone-200'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setView('studio')}
            className="flex flex-col items-start leading-tight whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="font-display text-lg font-bold tracking-tight">
              SolfaCraft
            </span>
            <span
              className={`text-[10px] font-semibold ${
                darkMode ? 'text-emerald-400' : 'text-emerald-700'
              }`}
            >
              by KAKAO
            </span>
          </button>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium"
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
                      ? 'border-emerald-500 font-semibold'
                      : darkMode
                      ? 'border-transparent text-stone-400 hover:text-white'
                      : 'border-transparent text-stone-600 hover:text-[#111513]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotifications(true)}
              aria-label="Notifications and updates"
              className={`relative p-2 rounded-lg border transition-colors cursor-pointer ${
                darkMode
                  ? 'border-stone-700 bg-[#111513] text-stone-200 hover:bg-emerald-950/60'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-emerald-50'
              }`}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setExportTarget(activeSong)}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export Score
            </button>

            <button
              type="button"
              onClick={() => setShowMenu(true)}
              aria-label="Open menu"
              className={`p-2 rounded-lg border transition-colors cursor-pointer ${
                darkMode
                  ? 'border-stone-700 bg-[#111513] text-stone-200 hover:bg-emerald-950/60'
                  : 'border-stone-200 bg-white text-stone-700 hover:bg-emerald-50'
              }`}
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </div>

        <nav
          aria-label="Mobile navigation"
          className={`md:hidden flex items-center gap-4 px-5 py-2 border-t overflow-x-auto text-xs font-medium ${
            darkMode ? 'border-stone-800' : 'border-stone-200'
          }`}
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
                    ? 'border-emerald-500 font-semibold'
                    : darkMode
                    ? 'border-transparent text-stone-400'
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
        {view === 'home' && (
          <AboutWelcomeView
            user={user}
            darkMode={darkMode}
            onContinueToStudio={() => setView('studio')}
            onStartTour={() => setShowTourGuide(true)}
          />
        )}

        {view === 'studio' && (
          <StudioView
            song={activeSong}
            transpose={transpose}
            onTransposeChange={setTranspose}
            onUpdateSong={handleUpdateSong}
            onOpenNewScriptWizard={() => setShowSetupWizard(true)}
          />
        )}

        {view === 'voice' && (
          <VoiceScanView
            currentSongTitle={activeSong.title}
            onUseSong={handleAddAndOpenSong}
            onAppendSections={handleAppendSections}
          />
        )}

        {view === 'scan' && (
          <ImageAlignView
            onUseSong={handleAddAndOpenSong}
            onExportSong={(song) => setExportTarget(song)}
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
      </main>

      <footer
        className={`border-t no-print ${
          darkMode
            ? 'border-stone-800 bg-[#090B0A] text-stone-400'
            : 'border-stone-200 bg-[#F4F7F5] text-stone-500'
        }`}
      >
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span>SolfaCraft · Made by KAKAO</span>
          <span>Scripts save automatically on this device · Export to PDF or Word</span>
        </div>
      </footer>

      {/* Draggable Suggestion Bubble on Left Side */}
      <SuggestionBubble darkMode={darkMode} />

      {/* Hamburger Menu Drawer */}
      <MenuDrawer
        isOpen={showMenu}
        onClose={() => setShowMenu(false)}
        user={user}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
        onNavigate={(target) => setView(target)}
        onLaunchTour={() => setShowTourGuide(true)}
        onSignOut={handleSignOut}
      />

      {showSetupWizard && (
        <ScriptSetupModal
          onClose={() => setShowSetupWizard(false)}
          onCreateScript={handleCreateFromWizard}
        />
      )}

      {exportTarget && (
        <ExportModal
          song={exportTarget}
          transpose={exportTarget.id === activeSong.id ? transpose : 0}
          onClose={() => setExportTarget(null)}
        />
      )}

      <TourGuideModal
        isOpen={showTourGuide}
        onClose={() => setShowTourGuide(false)}
        onNavigateToView={(target) => setView(target)}
      />

      <NotificationsModal
        isOpen={showNotifications}
        onClose={() => setShowNotifications(false)}
        notifications={notifications}
        onMarkAllAsRead={() =>
          setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
        }
        onLaunchTour={() => {
          setShowNotifications(false);
          setShowTourGuide(true);
        }}
      />
    </div>
  );
}
