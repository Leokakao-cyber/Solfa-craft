export interface SolfaNotification {
  id: string;
  title: string;
  message: string;
  date: string;
  category: 'update' | 'ai-status' | 'tip';
  read: boolean;
  actionUrl?: string;
}

export const INITIAL_NOTIFICATIONS: SolfaNotification[] = [
  {
    id: 'notif-1',
    title: '🎉 Welcome to SolfaCraft Mobile!',
    message: 'SolfaCraft is now equipped with Tonic Sol-fa, SATB Choir scoring, ABC notation, and dual Word/PDF export.',
    date: 'Just now',
    category: 'update',
    read: false,
  },
  {
    id: 'notif-2',
    title: '🤖 AI Quota & Restoration Status',
    message: 'Free Gemini AI credits refresh automatically daily at 00:00 UTC (Next restore: Tomorrow 00:00 UTC). Offline tools (Songbook, Local Rules Checker, Export) never run out!',
    date: 'Today',
    category: 'ai-status',
    read: false,
  },
  {
    id: 'notif-3',
    title: '🎼 Fast Note Input Tip',
    message: 'Open the Solfa Palette at the bottom of the Studio screen for 1-click entry of do, re, mi, octave accents (d\', d,), and barlines.',
    date: 'Yesterday',
    category: 'tip',
    read: false,
  },
];
