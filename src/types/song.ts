export type SectionKind =
  | 'Intro'
  | 'Verse'
  | 'Pre-Chorus'
  | 'Chorus'
  | 'Bridge'
  | 'Outro'
  | 'Refrain'
  | 'Tag';

export type ScriptPurpose =
  | 'choir-satb'
  | 'solo'
  | 'duet-trio'
  | 'worship-band'
  | 'instrumental'
  | 'hymn';

export interface VoiceParts {
  S?: string;
  A?: string;
  T?: string;
  B?: string;
  inst?: string;
}

export interface SongLine {
  id: string;
  chords: string;
  solfa: string;
  lyrics: string;
  note?: string;
  parts?: VoiceParts;
}

export interface SongSection {
  id: string;
  type: SectionKind;
  label: string;
  lines: SongLine[];
}

export type PlaybackStyle = 'ballad' | 'rhythmic' | 'arpeggio' | 'hymn' | 'highlife' | 'afro-gospel';

export interface PlaybackArrangement {
  pianoStyle: PlaybackStyle;
  reverbAmount: number;
  stringsWarmth: number;
  vocalClarity: number;
  summary?: string;
}

export interface Song {
  id: string;
  title: string;
  composer: string;
  key: string;
  timeSignature: string;
  tempo: number;
  style: string;
  mood?: string;
  purpose?: ScriptPurpose;
  instruments?: string[];
  meterLabel?: string;
  arrangement?: PlaybackArrangement;
  abc: string;
  sections: SongSection[];
  musicalNotes?: string;
  rawTranscript?: string;
  source: 'manual' | 'voice' | 'scan' | 'sample';
  createdAt: string;
  updatedAt: string;
}

export type AppView = 'studio' | 'voice' | 'scan' | 'songbook';

export type NotationDisplayMode = 'dual' | 'solfa' | 'staff';

export interface PitchNoteEvent {
  solfa: string;
  midi: number;
  startSec: number;
  durationSec: number;
  centsOffset: number; // negative = flat, positive = sharp
  inScale: boolean;
  chromatic?: boolean;
}

export interface PitchAnalysisSummary {
  detectedKey: string;
  mode: 'Major' | 'Minor';
  keyConfidencePct: number;
  tempoBpm: number;
  tuningAccuracyPct: number;
  avgCentsOffset: number;
  noteCount: number;
  repeatedNoteCount: number;
  chromaticNotes: string[];
  keyFeedback: string;
  driftNotes: string[];
  noteEvents: PitchNoteEvent[];
  source: 'offline-dsp' | 'hybrid-online';
}

export interface VoiceTranscriptionResponse {
  rawTranscript: string;
  song: Omit<Song, 'id' | 'createdAt' | 'updatedAt' | 'source'>;
  phrasingNotes: string[];
  pitchAnalysis?: PitchAnalysisSummary;
}

export interface PageAlignmentEntry {
  uploadedIndex: number;
  detectedOrder: number;
  label: string;
  extractedSummary: string;
}

export interface BalanceReviewItem {
  location: string;
  originalIssue: string;
  intendedMeaning: string;
  balancedFix: string;
}

export interface MultiPageScanResponse {
  song: Omit<Song, 'id' | 'createdAt' | 'updatedAt' | 'source'>;
  pageOrder: PageAlignmentEntry[];
  alignmentNotes: string[];
  completenessCheck: string;
  balanceReview?: BalanceReviewItem[];
  engineUsed?: string;
  usedFallback?: boolean;
}

export interface RefineSongResponse {
  song: Omit<Song, 'id' | 'createdAt' | 'updatedAt' | 'source'>;
  changesSummary: string[];
}

export interface ScriptSetupConfig {
  title: string;
  composer: string;
  purpose: ScriptPurpose;
  key: string;
  timeSignature: string;
  tempo: number;
  style: string;
  meterLabel?: string;
  instruments: string[];
  sectionTypes: SectionKind[];
}
