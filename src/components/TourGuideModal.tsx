import React, { useState } from 'react';
import {
  Sparkles,
  Music,
  Mic,
  Camera,
  CheckCircle2,
  FileDown,
  ArrowRight,
  ArrowLeft,
  X,
  Compass,
} from 'lucide-react';

interface TourGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToView: (view: 'home' | 'studio' | 'voice' | 'scan' | 'songbook') => void;
}

interface TourStep {
  title: string;
  subtitle: string;
  description: string;
  icon: React.ElementType;
  color: string;
  badge: string;
  targetView: 'home' | 'studio' | 'voice' | 'scan' | 'songbook';
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to SolfaCraft',
    subtitle: 'Tonic Sol-fa & Staff Notation Studio',
    description:
      'SolfaCraft bridges traditional Tonic Sol-fa notation (d, r, m, f, s, l, t) with modern Western staff notation, built for choir directors, hymnists, composers, and church musicians.',
    icon: Compass,
    color: 'bg-blue-600',
    badge: 'Introduction',
    targetView: 'home',
  },
  {
    title: 'The Dual Studio',
    subtitle: 'Sol-fa, Chords & Live Staff Sync',
    description:
      'Type or use the Solfa Palette to write melody or 4-part SATB (Soprano, Alto, Tenor, Bass) harmony. Live ABC notation renders in real-time right alongside your Sol-fa syllables.',
    icon: Music,
    color: 'bg-emerald-600',
    badge: 'Studio',
    targetView: 'studio',
  },
  {
    title: 'Voice Scan & Singing Input',
    subtitle: 'Sing or Hum directly to Notes',
    description:
      'Record your voice or choir rehearsals. The onboard AI transcribes vocal melodies, identifies musical phrasing, and drafts Sol-fa barlines automatically.',
    icon: Mic,
    color: 'bg-violet-600',
    badge: 'Audio AI',
    targetView: 'voice',
  },
  {
    title: 'Image Align & Sheet Scanning',
    subtitle: 'Photograph handwritten manuscripts',
    description:
      'Upload phone photos or scans of sheet music or handwritten Tonic Sol-fa notes. The vision pipeline aligns multiple pages, extracts verses, and structures your songbook.',
    icon: Camera,
    color: 'bg-amber-600',
    badge: 'Vision AI',
    targetView: 'scan',
  },
  {
    title: 'Work Checker & AI Harmony',
    subtitle: 'Rules engine & Smart Refine',
    description:
      'Run automatic rule checks for barline counts, singing ranges, and punctuation. When AI quota is active, click Deep AI Check for harmonized SATB arrangements.',
    icon: CheckCircle2,
    color: 'bg-indigo-600',
    badge: 'Integrity',
    targetView: 'studio',
  },
  {
    title: 'Pro Exporting',
    subtitle: 'PDF & Microsoft Word (.docx)',
    description:
      'Generate print-ready sheet music PDFs with aligned Sol-fa and lyrics, or export customizable Microsoft Word documents ready for choir rehearsals and church programs.',
    icon: FileDown,
    color: 'bg-rose-600',
    badge: 'Publishing',
    targetView: 'songbook',
  },
];

export function TourGuideModal({ isOpen, onClose, onNavigateToView }: TourGuideModalProps) {
  const [currentStepIndex, setCurrentStepIndex] = useState(0);

  if (!isOpen) return null;

  const currentStep = TOUR_STEPS[currentStepIndex];
  const StepIcon = currentStep.icon;
  const isFirst = currentStepIndex === 0;
  const isLast = currentStepIndex === TOUR_STEPS.length - 1;

  const handleNext = () => {
    if (isLast) {
      onClose();
      onNavigateToView('studio');
    } else {
      setCurrentStepIndex((prev) => prev + 1);
    }
  };

  const handlePrev = () => {
    if (!isFirst) {
      setCurrentStepIndex((prev) => prev - 1);
    }
  };

  const handleSkip = () => {
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl border border-stone-200">
        {/* Header Banner */}
        <div className="relative p-6 text-white overflow-hidden bg-gradient-to-br from-stone-900 to-stone-800">
          <div className="absolute top-4 right-4 flex items-center gap-2">
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-white/20 backdrop-blur">
              Step {currentStepIndex + 1} of {TOUR_STEPS.length}
            </span>
            <button
              onClick={handleSkip}
              className="p-1 rounded-full text-stone-400 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex items-center gap-3 mb-2">
            <div className={`p-3 rounded-xl ${currentStep.color} text-white shadow-lg`}>
              <StepIcon className="w-6 h-6" />
            </div>
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                {currentStep.badge}
              </span>
              <h3 className="text-xl font-bold tracking-tight text-white">{currentStep.title}</h3>
            </div>
          </div>
          <p className="text-sm text-stone-300 font-medium">{currentStep.subtitle}</p>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-4">
          <p className="text-stone-700 text-sm leading-relaxed">{currentStep.description}</p>

          {/* Quick interactive shortcut */}
          <div className="rounded-xl border border-stone-100 bg-stone-50 p-3.5 flex items-center justify-between">
            <span className="text-xs text-stone-500">Want to jump straight into this tool?</span>
            <button
              onClick={() => {
                onNavigateToView(currentStep.targetView);
                onClose();
              }}
              className="text-xs font-medium text-blue-700 hover:text-blue-800 underline underline-offset-2 flex items-center gap-1"
            >
              Go to {currentStep.badge} <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {/* Progress Indicators */}
          <div className="flex justify-center gap-1.5 pt-2">
            {TOUR_STEPS.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentStepIndex(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === currentStepIndex ? 'w-6 bg-blue-700' : 'w-2 bg-stone-200'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-stone-100 bg-stone-50 px-6 py-4">
          <button
            onClick={handleSkip}
            className="text-xs font-medium text-stone-500 hover:text-stone-800"
          >
            Skip Tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                onClick={handlePrev}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            )}
            <button
              onClick={handleNext}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold rounded-lg bg-[#141416] text-white hover:bg-stone-800 shadow-sm"
            >
              {isLast ? 'Start Creating!' : 'Next'} <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
