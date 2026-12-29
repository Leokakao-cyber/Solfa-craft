import type { MultiPageScanResponse, PageAlignmentEntry, Song, SongLine, SongSection } from '../types/song';
import { createId } from './musicUtils';
import { compileSongToAbc } from './solfaToAbc';

const SECTION_HEADER_RE =
  /^(?:\[?\s*)(intro|verse\s*\d*|pre[- ]?chorus|chorus\s*\d*|bridge\s*\d*|refrain|tag|outro|coda|stanza\s*\d*)(?:\s*\]?:?)$/i;

const CHORD_TOKEN_RE = /^[A-G][#b]?(?:maj|min|m|dim|aug|sus|add)?[0-9]*(?:\/[A-G][#b]?)?$/;

const SOLFA_TOKEN_RE =
  /^(?:[dDrRmMfFsSlLtT](?:e|a|h|o|y|i|ol|oh|ah|ay)?[',]*|do|doh|re|ray|mi|fa|fah|so|soh|sol|la|lah|ti|si|-|0|~|p|pp|mp|mf|ff|\(f\)|cresc\.?|dim\.?|rit\.?)$/i;

function isChordLine(line: string): boolean {
  const tokens = line.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return false;
  const chordCount = tokens.filter((t) => CHORD_TOKEN_RE.test(t.replace(/[()|]/g, ''))).length;
  return chordCount >= 1 && chordCount / tokens.length >= 0.7;
}

function isPartPrefixedLine(line: string): { part: 'S' | 'A' | 'T' | 'B'; body: string } | null {
  const match = line.trim().match(/^([SATBsatb])\s*[:.)]\s*(.+)$/);
  if (!match) return null;
  const part = match[1].toUpperCase() as 'S' | 'A' | 'T' | 'B';
  return { part, body: match[2].trim() };
}

function isSolfaLine(line: string): boolean {
  const cleaned = line.trim();
  if (!cleaned) return false;
  if (cleaned.includes('|') || cleaned.includes(':')) {
    const tokens = cleaned
      .replace(/[|:.,;~()]+/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    if (tokens.length === 0) return false;
    const matches = tokens.filter((t) => SOLFA_TOKEN_RE.test(t)).length;
    return matches / tokens.length >= 0.6;
  }
  const tokens = cleaned
    .replace(/[,;~]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length < 2) return false;
  const matches = tokens.filter((t) => SOLFA_TOKEN_RE.test(t)).length;
  return matches >= 2 && matches / tokens.length >= 0.8;
}

function punctuateLyricLine(raw: string, isLastInSection: boolean): string {
  const cleaned = raw.replace(/\s{2,}/g, ' ').trim();
  if (!cleaned) return '';
  const capitalized = cleaned[0].toUpperCase() + cleaned.slice(1);
  if (/[.,;!?'")\]…]$/.test(capitalized)) return capitalized;
  return isLastInSection ? `${capitalized}.` : capitalized;
}

function parseKeyFromText(text: string): string | null {
  const m = text.match(/(?:doh\s+is|key\s*(?:of|:)?)\s*([A-G][#b]?m?)\b/i);
  return m ? m[1] : null;
}

function mapSectionType(header: string): SongSection['type'] {
  const lower = header.toLowerCase();
  if (lower.includes('pre')) return 'Pre-Chorus';
  if (lower.includes('chorus')) return 'Chorus';
  if (lower.includes('bridge')) return 'Bridge';
  if (lower.includes('refrain')) return 'Refrain';
  if (lower.includes('intro')) return 'Intro';
  if (lower.includes('outro') || lower.includes('coda')) return 'Outro';
  if (lower.includes('tag')) return 'Tag';
  return 'Verse';
}

export interface OfflineScanProgress {
  pageIndex: number;
  totalPages: number;
  percent: number;
  status: string;
}

/**
 * Runs on-device OCR via Tesseract.js inside the browser (zero server/Gemini API calls),
 * detects sections, chords, Tonic Sol-fa, SATB rows, and lyrics, and compiles unified Staff Notation.
 */
export async function scanImagesOffline(
  files: File[],
  options: { targetStyle: string; targetKey: string },
  onProgress?: (progress: OfflineScanProgress) => void
): Promise<MultiPageScanResponse> {
  if (files.length === 0) {
    throw new Error('Please upload at least one image page to scan offline.');
  }

  let currentPage = 0;
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: (msg) => {
      if (onProgress && typeof msg.progress === 'number') {
        onProgress({
          pageIndex: currentPage + 1,
          totalPages: files.length,
          percent: Math.round(msg.progress * 100),
          status: msg.status || 'Reading text...',
        });
      }
    },
  });

  const pageTexts: string[] = [];
  const pageOrder: PageAlignmentEntry[] = [];

  try {
    for (let i = 0; i < files.length; i++) {
      currentPage = i;
      onProgress?.({
        pageIndex: i + 1,
        totalPages: files.length,
        percent: 5,
        status: `Reading page ${i + 1} of ${files.length}...`,
      });
      const result = await worker.recognize(files[i]);
      const text = (result.data.text || '').trim();
      pageTexts.push(text);
      const previewLine = text
        .split('\n')
        .map((l) => l.trim())
        .find((l) => l.length > 2);
      pageOrder.push({
        uploadedIndex: i + 1,
        detectedOrder: i + 1,
        label: `Page ${i + 1}`,
        extractedSummary: previewLine
          ? `Recovered: "${previewLine.slice(0, 68)}"`
          : 'Scanned page (low contrast or sparse text).',
      });
    }
  } finally {
    await worker.terminate().catch(() => {});
  }

  const combined = pageTexts.join('\n\n');
  const rawLines = combined
    .split(/\r?\n/)
    .map((l) => l.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim())
    .filter((l) => l.length > 0);

  if (rawLines.length === 0) {
    throw new Error(
      'Offline OCR could not read clear text from these image(s). Try brighter lighting, cropping closer, or using Online AI Scan.'
    );
  }

  const detectedKey =
    (options.targetKey && options.targetKey !== 'Auto' ? options.targetKey : null) ||
    parseKeyFromText(combined) ||
    'C';

  const sections: SongSection[] = [];
  let currentSection: SongSection = {
    id: createId('sec'),
    type: 'Verse',
    label: 'Verse 1',
    lines: [],
  };
  let pendingChords = '';
  let pendingSolfa = '';
  let pendingParts: { S?: string; A?: string; T?: string; B?: string } | null = null;
  let detectedTitle = '';

  const flushPendingLine = (lyrics = '') => {
    if (!pendingChords && !pendingSolfa && !pendingParts && !lyrics) return;
    const newLine: SongLine = {
      id: createId('ln'),
      chords: pendingChords,
      solfa: pendingSolfa,
      lyrics,
      parts: pendingParts ? { ...pendingParts, inst: '' } : undefined,
    };
    currentSection.lines.push(newLine);
    pendingChords = '';
    pendingSolfa = '';
    pendingParts = null;
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    // Treat very first short clean line as song title if no section header yet
    if (
      i === 0 &&
      !SECTION_HEADER_RE.test(line) &&
      !isChordLine(line) &&
      !isSolfaLine(line) &&
      line.length <= 52 &&
      rawLines.length >= 3
    ) {
      detectedTitle = line.replace(/[:.]+$/, '').trim();
      continue;
    }

    if (SECTION_HEADER_RE.test(line)) {
      flushPendingLine();
      if (currentSection.lines.length > 0) {
        sections.push(currentSection);
      }
      const cleanLabel = line.replace(/[\[\]:]/g, '').trim();
      currentSection = {
        id: createId('sec'),
        type: mapSectionType(cleanLabel),
        label: cleanLabel.charAt(0).toUpperCase() + cleanLabel.slice(1),
        lines: [],
      };
      continue;
    }

    const partRow = isPartPrefixedLine(line);
    if (partRow && isSolfaLine(partRow.body)) {
      if (!pendingParts) pendingParts = {};
      pendingParts[partRow.part] = partRow.body;
      continue;
    }

    if (isChordLine(line)) {
      if (pendingChords || pendingSolfa || pendingParts) flushPendingLine();
      pendingChords = line;
      continue;
    }

    if (isSolfaLine(line)) {
      if (pendingSolfa && !pendingParts) flushPendingLine();
      pendingSolfa = line;
      continue;
    }

    // Regular lyric line pairs naturally with any preceding chords/solfa/parts
    flushPendingLine(line);
  }

  flushPendingLine();
  if (currentSection.lines.length > 0) {
    sections.push(currentSection);
  }

  if (sections.length === 0) {
    sections.push({
      id: createId('sec'),
      type: 'Verse',
      label: 'Verse 1',
      lines: rawLines.map((l) => ({
        id: createId('ln'),
        chords: '',
        solfa: '',
        lyrics: l,
      })),
    });
  }

  // Apply clean poetic punctuation to each section's lines
  sections.forEach((sec) => {
    sec.lines = sec.lines.map((ln, idx) => ({
      ...ln,
      lyrics: ln.lyrics ? punctuateLyricLine(ln.lyrics, idx === sec.lines.length - 1) : '',
    }));
  });

  const hasSatb = sections.some((s) =>
    s.lines.some((l) => l.parts?.S || l.parts?.A || l.parts?.T || l.parts?.B)
  );

  const now = new Date().toISOString();
  const tempSong: Song = {
    id: createId('song'),
    title: detectedTitle || files[0]?.name.replace(/\.[^.]+$/, '') || 'Scanned Sheet',
    composer: 'Original Draft',
    key: detectedKey,
    timeSignature: '4/4',
    tempo: 80,
    style: options.targetStyle || 'Hymn',
    purpose: hasSatb ? 'choir-satb' : 'solo',
    instruments: hasSatb
      ? ['Soprano', 'Alto', 'Tenor', 'Bass', 'Piano / Keys', 'Strings']
      : ['Lead Vocal', 'Piano / Keys', 'Strings'],
    musicalNotes:
      'Scanned locally in your browser using Offline OCR (Tesseract.js). Review any faint handwritten symbols or Sol-fa bars inside Studio.',
    abc: '',
    sections,
    source: 'scan',
    createdAt: now,
    updatedAt: now,
  };

  tempSong.abc = compileSongToAbc(tempSong, { multiVoiceSatb: hasSatb });

  return {
    pageOrder,
    alignmentNotes: [
      `Scanned ${files.length} image page${files.length === 1 ? '' : 's'} completely offline in your browser.`,
      `Detected ${sections.length} section${sections.length === 1 ? '' : 's'} in key of ${detectedKey}.`,
      'Cleanly separated chords, Tonic Sol-fa, SATB parts, and punctuated lyrics without needing online AI.',
    ],
    completenessCheck: `Offline OCR processed all ${files.length} uploaded page${files.length === 1 ? '' : 's'} locally (${rawLines.length} lines recovered).`,
    song: {
      title: tempSong.title,
      composer: tempSong.composer,
      key: tempSong.key,
      timeSignature: tempSong.timeSignature,
      tempo: tempSong.tempo,
      style: tempSong.style,
      purpose: tempSong.purpose,
      instruments: tempSong.instruments,
      musicalNotes: tempSong.musicalNotes,
      abc: tempSong.abc,
      sections: tempSong.sections,
    },
  };
}
