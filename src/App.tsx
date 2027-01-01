import { useEffect, useState } from 'react';
import { Bell, LogIn, UserCheck } from 'lucide-react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { AppView, ScriptSetupConfig, Song, SongSection } from './types/song';
import { SAMPLE_SONGS } from './lib/sampleSongs';
import { createId } from './lib/musicUtils';
import { getPurposeMeta } from './lib/solfaRules';
import { auth, type UserProfile } from './lib/firebase';
import { INITIAL_NOTIFICATIONS, type SolfaNotification } from './lib/notificationsData';
import { HomeLandingView } from './components/HomeLandingView';
import { StudioView } from './components/StudioView';
import { VoiceScanView } from './components/VoiceScanView';
import { ImageAlignView } from './components/ImageAlignView';
import { SongbookView } from './components/SongbookView';
import { ExportModal } from './components/ExportModal';
import { ScriptSetupModal } from './components/ScriptSetupModal';
import { TourGuideModal } from './components/TourGuideModal';
import { NotificationsModal } from './components/NotificationsModal';

const STORAGE_KEY_SONGS = 'solfacraft.songs.v1';
const STORAGE_KEY_ACTIVE = 'solfacraft.activeSongId.v1';
const STORAGE_KEY_USER = 'solfacraft.user.v1';
const STORAGE_KEY_TOUR_SEEN = 'solfacraft.tourSeen.v1';
const STORAGE_KEY_NOTIFS = 'solfacraft.notifications.v1';

function loadInitialUser(): UserProfile | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_USER);
    if (raw) return JSON.parse(raw) as UserProfile;
  } catch {
    // ignore storage errors
  }
  return null;
}

function loadInitialNotifications(): SolfaNotification[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_NOTIFS);
    if (raw) {
      const parsed = JSON.parse(raw) as SolfaNotification[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return INITIAL_NOTIFICATIONS;
}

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
  { id: 'home', label: 'Home' },
  { id: 'studio', label: 'Studio' },
  { id: 'voice', label: 'Voice Scan' },
  { id: 'scan', label: 'Image Align' },
  { id: 'songbook', label: 'Songbook' },
];

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(loadInitialUser);
  const [view, setView] = useState<AppView>('home');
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
  const [notifications, setNotifications] = useState<SolfaNotification[]>(loadInitialNotifications);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showTourGuide, setShowTourGuide] = useState(false);

  const activeSong = songs.find((s) => s.id === activeSongId) || songs[0] || SAMPLE_SONGS[0];
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    if (!auth) return;
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser) {
        setUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName || (fbUser.isAnonymous ? 'Guest Musician' : fbUser.email?.split('@')[0] || 'Musician'),
          isAnonymous: fbUser.isAnonymous,
          photoURL: fbUser.photoURL,
        });
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    try {
      if (user) {
        localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(user));
      } else {
        localStorage.removeItem(STORAGE_KEY_USER);
      }
    } catch {
      // ignore
    }
  }, [user]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_NOTIFS, JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications]);

  const navigateToView = (target: AppView) => {
    if (target !== 'home' && !user) {
      setView('home');
      setTimeout(() => {
        document.getElementById('auth-section')?.scrollIntoView({ behavior: 'smooth' });
      }, 50);
      return;
    }
    setView(target);
  };

  const handleUserLogin = (profile: UserProfile) => {
    setUser(profile);
    try {
      const seen = localStorage.getItem(STORAGE_KEY_TOUR_SEEN);
      if (!seen) {
        setShowTourGuide(true);
        localStorage.setItem(STORAGE_KEY_TOUR_SEEN, '1');
      } else {
        setView('studio');
      }
    } catch {
      setView('studio');
    }
  };

  const handleUserLogout = async () => {
    try {
      if (auth) await signOut(auth);
    } catch {
      // ignore sign-out errors
    }
    setUser(null);
    setView('home');
  };

  const handleMarkAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SONGS, JSON.stringify(songs));
    } catch {
      // ignore quota errors
    }
  }, [songs]);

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
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-4 md:gap-8">
          <button
            type="button"
            onClick={() => setView('home')}
            className="font-display text-xl font-semibold tracking-tight text-[#141416] whitespace-nowrap shrink-0 cursor-pointer"
          >
            SolfaCraft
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
                  onClick={() => navigateToView(item.id)}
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

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowNotifications(true)}
              aria-label="Notifications and updates"
              className="relative p-2 rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-700 text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => setView('home')}
                title={user.displayName || user.email || 'Account'}
                className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="max-w-[90px] truncate">{user.displayName || 'Account'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateToView('studio')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-200 bg-white text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            )}

            <button
              type="button"
              onClick={() => setExportTarget(activeSong)}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-[#141416] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export Score
            </button>
          </div>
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
                onClick={() => navigateToView(item.id)}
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
        {view === 'home' && (
          <HomeLandingView
            user={user}
            onEnterStudio={() => navigateToView('studio')}
            onStartTour={() => setShowTourGuide(true)}
            onUserLogin={handleUserLogin}
            onUserLogout={handleUserLogout}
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

      <footer className="border-t border-stone-200 bg-[#F6F6F4] no-print">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-stone-500">
          <span>SolfaCraft · Tonic Sol-fa, SATB &amp; Staff Notation Studio</span>
          <span>Scripts save automatically on this device · Export anytime to PDF or Word</span>
        </div>
      </footer>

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
        onNavigateToView={(target) => navigateToView(target)}
      />

      <NotificationsModal
        isOpen={showNotifications}
        onClose={() => setShowNotifications(false)}
        notifications={notifications}
        onMarkAllAsRead={handleMarkAllRead}
        onLaunchTour={() => {
          setShowNotifications(false);
          setShowTourGuide(true);
        }}
      />
    </div>
  );
}
