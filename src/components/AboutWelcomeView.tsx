import {
  ArrowRight,
  Music2,
  Mic,
  Camera,
  CheckCircle2,
  FileDown,
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import type { UserProfile } from '../lib/localAuth';

interface AboutWelcomeViewProps {
  user: UserProfile;
  darkMode: boolean;
  onContinueToStudio: () => void;
  onStartTour: () => void;
}

export function AboutWelcomeView({
  user,
  darkMode,
  onContinueToStudio,
  onStartTour,
}: AboutWelcomeViewProps) {
  const cardCls = darkMode
    ? 'bg-[#111513] border-emerald-900/50 text-stone-100'
    : 'bg-white border-stone-200 text-stone-900';

  const mutedCls = darkMode ? 'text-stone-400' : 'text-stone-600';

  return (
    <div className="space-y-8 py-2">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-[#0B0D0B] text-white p-7 md:p-12 border border-[#B4FF39]/25 shadow-xl">
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
          <div className="md:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#B4FF39]/15 border border-[#B4FF39]/35 text-xs font-semibold text-[#B4FF39]">
              <Sparkles className="w-3.5 h-3.5" />
              SolfaCraft · Made by KAKAO
            </div>

            <h1 className="text-3xl md:text-4xl font-bold tracking-tight leading-tight font-display">
              Welcome, {user.displayName}.
            </h1>

            <p className="text-sm md:text-base text-stone-200 leading-relaxed">
              <strong>SolfaCraft</strong> is built and powered by{' '}
              <span className="text-[#B4FF39] font-semibold">KAKAO</span> to help
              choir directors, songwriters, and musicians write, transcribe, verify, and
              export <strong>Tonic Sol-fa</strong> and <strong>Staff Notation</strong>{' '}
              effortlessly.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={onContinueToStudio}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#B4FF39] hover:bg-[#c6ff66] text-[#0B0D0B] font-bold text-sm transition-colors shadow-lg shadow-[#B4FF39]/20 cursor-pointer"
              >
                Open Studio <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onStartTour}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white font-medium text-sm border border-white/15 transition-colors cursor-pointer"
              >
                <HelpCircle className="w-4 h-4" /> Start Tour Guide
              </button>
            </div>
          </div>

          <div className="md:col-span-5">
            <img
              src="/src/assets/images/kakao-banner.jpg"
              alt="KAKAO — We build things worth interacting with."
              className="w-full rounded-2xl border border-[#B4FF39]/25 shadow-2xl object-cover"
            />
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          {
            icon: Music2,
            title: 'Tonic Sol-fa & Staff Studio',
            desc: 'Compose solo or 4-part SATB choir scores with automatic live staff notation sync.',
          },
          {
            icon: Mic,
            title: 'Voice Scan (GAME Engine)',
            desc: 'Sing or hum melodies and extract exact notes, key center, tempo, and Sol-fa syllables.',
          },
          {
            icon: Camera,
            title: 'Image Align',
            desc: 'Scan handwritten or printed sheet music pages and organize them into clean sections.',
          },
          {
            icon: CheckCircle2,
            title: 'Auto-Tidy & Rule Checker',
            desc: 'Check barlines, vocal ranges, and punctuation automatically — works offline.',
          },
          {
            icon: FileDown,
            title: 'PDF & Word Export',
            desc: 'Generate print-ready rehearsal sheets in PDF or Microsoft Word (.docx).',
          },
          {
            icon: Sparkles,
            title: 'Built by KAKAO',
            desc: 'Active development with a floating Suggestion Bubble so you can send ideas anytime.',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className={`rounded-2xl border p-5 space-y-2 transition-colors ${cardCls}`}
            >
              <div className="w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-500 flex items-center justify-center">
                <Icon className="w-4 h-4" />
              </div>
              <h3 className="text-sm font-bold">{item.title}</h3>
              <p className={`text-xs leading-relaxed ${mutedCls}`}>{item.desc}</p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
