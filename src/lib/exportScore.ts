import abcjs from 'abcjs';
import { jsPDF } from 'jspdf';
import {
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
} from 'docx';
import type { Song } from '../types/song';
import {
  sanitizeFilename,
  songToPlainText,
  transposeKeyName,
  triggerDownload,
} from './musicUtils';
import { compileSongToAbc } from './solfaToAbc';

export type PdfOrientation = 'portrait' | 'landscape';
export type PdfHeaderStyle = 'classic' | 'minimal' | 'service';
export type PdfLayoutMode = 'combined' | 'staff-only' | 'solfa-only';
export type PdfPartFilter = 'all' | 'S' | 'A' | 'T' | 'B';

export interface PdfExportOptions {
  orientation?: PdfOrientation;
  headerStyle?: PdfHeaderStyle;
  customHeader?: string;
  layoutMode?: PdfLayoutMode;
  partFilter?: PdfPartFilter;
  solfaPosition?: 'above' | 'below' | 'none';
  includeSatbStaves?: boolean;
}

const PART_NAMES: Record<'S' | 'A' | 'T' | 'B', string> = {
  S: 'Soprano',
  A: 'Alto',
  T: 'Tenor',
  B: 'Bass',
};

async function renderAbcToPng(
  abc: string,
  transposeSemitones: number,
  targetWidthPx = 1100,
  rasterScale = 3
): Promise<{ dataUrl: string; bytes: Uint8Array; width: number; height: number } | null> {
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.width = `${targetWidthPx}px`;
  container.style.background = '#ffffff';
  document.body.appendChild(container);

  try {
    abcjs.renderAbc(container, abc, {
      staffwidth: targetWidthPx - 48,
      scale: 1.15,
      visualTranspose: transposeSemitones,
      paddingtop: 18,
      paddingbottom: 18,
      paddingleft: 16,
      paddingright: 16,
      add_classes: true,
      format: {
        titlefont: 'Fraunces 22 bold',
        composerfont: 'Plus Jakarta Sans 13',
        vocalfont: 'Plus Jakarta Sans 13',
        annotationfont: 'IBM Plex Mono 13 bold',
        gchordfont: 'IBM Plex Mono 13 bold',
        partsfont: 'Fraunces 15 bold',
        voicefont: 'Plus Jakarta Sans 13 bold',
      },
    });

    const svgEl = container.querySelector('svg');
    if (!svgEl) return null;

    const bbox = svgEl.getBoundingClientRect();
    const width = Math.max(400, Math.ceil(Number(svgEl.getAttribute('width')) || bbox.width || targetWidthPx));
    const height = Math.max(120, Math.ceil(Number(svgEl.getAttribute('height')) || bbox.height || 240));

    svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svgEl.setAttribute('width', String(width));
    svgEl.setAttribute('height', String(height));
    svgEl.style.backgroundColor = '#ffffff';

    const serialized = new XMLSerializer().serializeToString(svgEl);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Failed to rasterize sheet music SVG.'));
        image.src = url;
      });

      const scale = rasterScale;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      return { dataUrl, bytes, width, height };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  } finally {
    document.body.removeChild(container);
  }
}

function filterSongForPart(song: Song, partFilter: PdfPartFilter): Song {
  if (partFilter === 'all') return song;
  return {
    ...song,
    sections: song.sections.map((sec) => ({
      ...sec,
      lines: sec.lines.map((ln) => {
        const partLine = ln.parts?.[partFilter]?.trim() || '';
        return {
          ...ln,
          solfa: partLine,
          parts: {
            S: partFilter === 'S' ? partLine : '',
            A: partFilter === 'A' ? partLine : '',
            T: partFilter === 'T' ? partLine : '',
            B: partFilter === 'B' ? partLine : '',
            inst: ln.parts?.inst || '',
          },
        };
      }),
    })),
  };
}

function stripTitleHeadersForSection(abc: string): string {
  return abc
    .split('\n')
    .filter((line) => !/^(T|C|P):/.test(line.trim()))
    .join('\n');
}

export async function exportSongToPdf(
  song: Song,
  transposeSemitones = 0,
  options?: PdfExportOptions
): Promise<void> {
  const orientation: PdfOrientation = options?.orientation ?? 'portrait';
  const headerStyle: PdfHeaderStyle = options?.headerStyle ?? 'classic';
  const customHeader = options?.customHeader?.trim() || '';
  const layoutMode: PdfLayoutMode = options?.layoutMode ?? 'combined';
  const partFilter: PdfPartFilter = options?.partFilter ?? 'all';
  const solfaPosition = options?.solfaPosition ?? 'above';
  const includeSatbStaves = options?.includeSatbStaves ?? true;

  const workingSong = filterSongForPart(song, partFilter);
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = orientation === 'landscape' ? 44 : 46;
  const usableWidth = pageWidth - marginX * 2;
  const displayedKey = transposeKeyName(workingSong.key, transposeSemitones);
  const partSubtitle = partFilter === 'all' ? '' : `${PART_NAMES[partFilter]} Part`;

  const topContentY = headerStyle === 'service' ? 38 : 48;
  let y = topContentY;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 50) {
      doc.addPage();
      y = 48;
    }
  };

  const metaLine = [
    workingSong.composer || 'Original Draft',
    `Doh is ${displayedKey}`,
    workingSong.timeSignature,
    `${workingSong.tempo} BPM`,
    workingSong.style,
    partSubtitle,
  ]
    .filter(Boolean)
    .join('  ·  ');

  // Header styles: classic | minimal | service
  if (headerStyle === 'service') {
    doc.setFillColor(20, 20, 22);
    doc.rect(0, 0, pageWidth, 34, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(255, 255, 255);
    const bannerText = customHeader || 'A production of Kakaos©';
    doc.text(bannerText, marginX, 21);
    if (partSubtitle) {
      doc.text(partSubtitle, pageWidth - marginX, 21, { align: 'right' });
    }
    y = 62;
    doc.setFont('times', 'bold');
    doc.setFontSize(26);
    doc.setTextColor(20, 20, 22);
    doc.text(workingSong.title || 'Untitled Song', marginX, y);
    y += 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(50, 50, 60);
    doc.text(metaLine, marginX, y);
    y += 14;
    if (workingSong.instruments && workingSong.instruments.length > 0 && partFilter === 'all') {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(65, 65, 75);
      doc.text(`Voices / Instruments: ${workingSong.instruments.join(', ')}`, marginX, y);
      y += 12;
    }
    doc.setDrawColor(190, 190, 200);
    doc.setLineWidth(1);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 20;
  } else if (headerStyle === 'classic') {
    if (customHeader) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(29, 78, 216);
      doc.text(customHeader.toUpperCase(), pageWidth / 2, y, { align: 'center' });
      y += 18;
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(28);
    doc.setTextColor(20, 20, 22);
    doc.text(workingSong.title || 'Untitled Song', pageWidth / 2, y, { align: 'center' });
    y += 21;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(50, 50, 60);
    doc.text(metaLine, pageWidth / 2, y, { align: 'center' });
    y += 14;
    if (workingSong.instruments && workingSong.instruments.length > 0 && partFilter === 'all') {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(65, 65, 75);
      doc.text(`Voices / Instruments: ${workingSong.instruments.join(', ')}`, pageWidth / 2, y, {
        align: 'center',
      });
      y += 12;
    }
    doc.setDrawColor(60, 60, 72);
    doc.setLineWidth(1.2);
    doc.line(marginX, y, pageWidth - marginX, y);
    doc.setLineWidth(0.5);
    doc.line(marginX, y + 3, pageWidth - marginX, y + 3);
    y += 22;
  } else {
    // Minimal header
    if (customHeader) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(11);
      doc.setTextColor(70, 70, 82);
      doc.text(customHeader, marginX, y);
      y += 16;
    }
    doc.setFont('times', 'bold');
    doc.setFontSize(26);
    doc.setTextColor(20, 20, 22);
    doc.text(workingSong.title || 'Untitled Song', marginX, y);
    y += 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11.5);
    doc.setTextColor(55, 55, 65);
    doc.text(metaLine, marginX, y);
    y += 14;
    if (workingSong.instruments && workingSong.instruments.length > 0 && partFilter === 'all') {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(10.5);
      doc.setTextColor(65, 65, 75);
      doc.text(`Voices / Instruments: ${workingSong.instruments.join(', ')}`, marginX, y);
      y += 12;
    }
    doc.setDrawColor(200, 200, 208);
    doc.setLineWidth(0.8);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 20;
  }

  // Staff Notation — engraved section by section so pages never split mid-bar!
  const hasSolfaSections = workingSong.sections.some((sec) =>
    sec.lines.some(
      (ln) =>
        Boolean(ln.solfa?.trim()) ||
        Boolean(ln.parts?.S?.trim()) ||
        Boolean(ln.parts?.A?.trim()) ||
        Boolean(ln.parts?.T?.trim()) ||
        Boolean(ln.parts?.B?.trim())
    )
  );

  const staffWidthTarget = orientation === 'landscape' ? 1160 : 880;

  if (layoutMode !== 'solfa-only') {
    if (hasSolfaSections) {
      for (const section of workingSong.sections) {
        const sectionHasMusic = section.lines.some(
          (ln) =>
            Boolean(ln.solfa?.trim()) ||
            Boolean(ln.parts?.S?.trim()) ||
            Boolean(ln.parts?.A?.trim()) ||
            Boolean(ln.parts?.T?.trim()) ||
            Boolean(ln.parts?.B?.trim())
        );
        if (!sectionHasMusic) continue;

        const secSong: Song = { ...workingSong, sections: [section] };
        const secAbcRaw = compileSongToAbc(secSong, {
          semitoneOffset: 0,
          multiVoiceSatb: partFilter !== 'all' ? true : includeSatbStaves,
          solfaPosition,
        });
        const secAbc = stripTitleHeadersForSection(secAbcRaw);
        const png = await renderAbcToPng(secAbc, transposeSemitones, staffWidthTarget, 3);
        if (!png) continue;

        const drawWidth = usableWidth;
        let drawHeight = (png.height / png.width) * drawWidth;
        const maxSinglePageHeight = pageHeight - 130;
        let drawX = marginX;
        let finalDrawW = drawWidth;

        if (drawHeight > maxSinglePageHeight) {
          const fitScale = maxSinglePageHeight / drawHeight;
          finalDrawW = drawWidth * fitScale;
          drawHeight = maxSinglePageHeight;
          drawX = marginX + (usableWidth - finalDrawW) / 2;
        }

        ensureSpace(drawHeight + 36);
        doc.setFont('times', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(29, 78, 216);
        doc.text(section.label, marginX, y);
        y += 10;
        doc.addImage(png.dataUrl, 'PNG', drawX, y, finalDrawW, drawHeight);
        y += drawHeight + 20;
      }
    } else if (workingSong.abc.trim()) {
      const png = await renderAbcToPng(workingSong.abc, transposeSemitones, staffWidthTarget, 3);
      if (png) {
        const drawWidth = usableWidth;
        const maxH = pageHeight - y - 64;
        const fitScale = Math.min(drawWidth / png.width, Math.max(220, maxH) / png.height);
        const fitW = png.width * fitScale;
        const fitH = png.height * fitScale;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(40, 40, 50);
        doc.text('Staff Notation', marginX, y);
        y += 10;
        doc.addImage(png.dataUrl, 'PNG', marginX + (usableWidth - fitW) / 2, y, fitW, fitH);
        y += fitH + 22;
      }
    }
  }

  // Tonic Sol-fa, SATB & Lyrics Sections
  if (layoutMode !== 'staff-only' && workingSong.sections.length > 0) {
    if (layoutMode === 'combined') {
      ensureSpace(48);
      doc.setDrawColor(210, 210, 218);
      doc.setLineWidth(0.75);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 20;
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(40, 40, 50);
    doc.text(
      partFilter === 'all'
        ? 'Tonic Sol-fa & Lyrics'
        : `${PART_NAMES[partFilter]} — Sol-fa & Lyrics`,
      marginX,
      y
    );
    y += 18;

    for (const section of workingSong.sections) {
      const hasPrintableLine =
        partFilter === 'all' ||
        section.lines.some((ln) => Boolean(ln.solfa?.trim() || ln.parts?.[partFilter]?.trim()));
      if (!hasPrintableLine) continue;

      ensureSpace(64);
      doc.setFont('times', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(29, 78, 216);
      doc.text(section.label, marginX, y);
      y += 18;

      for (const line of section.lines) {
        if (partFilter !== 'all' && !line.solfa.trim()) continue;
        ensureSpace(68);
        if (line.chords.trim()) {
          doc.setFont('courier', 'bold');
          doc.setFontSize(11);
          doc.setTextColor(55, 55, 65);
          doc.text(line.chords, marginX, y);
          y += 13.5;
        }
        const hasSatb = Boolean(
          line.parts?.S?.trim() ||
            line.parts?.A?.trim() ||
            line.parts?.T?.trim() ||
            line.parts?.B?.trim()
        );
        if (hasSatb && partFilter === 'all') {
          (['S', 'A', 'T', 'B'] as const).forEach((partKey) => {
            const val = line.parts?.[partKey];
            if (val?.trim()) {
              ensureSpace(16);
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(11);
              doc.setTextColor(20, 20, 22);
              doc.text(`${PART_NAMES[partKey]}:`, marginX, y);
              doc.setFont('courier', 'normal');
              doc.setFontSize(11);
              doc.setTextColor(29, 78, 216);
              const wrappedPart = doc.splitTextToSize(val, usableWidth - 62);
              doc.text(wrappedPart, marginX + 62, y);
              y += wrappedPart.length * 14.5;
            }
          });
        } else if (line.solfa.trim()) {
          doc.setFont('courier', 'bold');
          doc.setFontSize(11.5);
          doc.setTextColor(29, 78, 216);
          const solfaLines = doc.splitTextToSize(line.solfa, usableWidth);
          doc.text(solfaLines, marginX, y);
          y += solfaLines.length * 15;
        }
        if (line.parts?.inst?.trim() && partFilter === 'all') {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(10.5);
          doc.setTextColor(65, 65, 78);
          doc.text(`Inst: ${line.parts.inst.trim()}`, marginX, y);
          y += 13.5;
        }
        if (line.lyrics.trim()) {
          doc.setFont('times', 'normal');
          doc.setFontSize(13.5);
          doc.setTextColor(20, 20, 22);
          const lyricLines = doc.splitTextToSize(line.lyrics, usableWidth);
          doc.text(lyricLines, marginX, y);
          y += lyricLines.length * 17;
        }
        if (line.note?.trim()) {
          doc.setFont('helvetica', 'italic');
          doc.setFontSize(10.5);
          doc.setTextColor(70, 70, 82);
          const noteLines = doc.splitTextToSize(line.note, usableWidth);
          doc.text(noteLines, marginX, y);
          y += noteLines.length * 13.5;
        }
        y += 10;
      }
      y += 8;
    }
  }

  // Musical Notes
  if (workingSong.musicalNotes?.trim()) {
    ensureSpace(56);
    doc.setDrawColor(210, 210, 218);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 18;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(40, 40, 50);
    doc.text('Performance Notes', marginX, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(35, 35, 42);
    const wrapped = doc.splitTextToSize(workingSong.musicalNotes.trim(), usableWidth);
    doc.text(wrapped, marginX, y);
  }

  // Page numbers & copyright footer
  const totalPages = doc.getNumberOfPages();
  const titleTag = partSubtitle
    ? `${workingSong.title || 'Untitled'} (${partSubtitle})`
    : workingSong.title || 'Untitled';
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(75, 75, 86);
    doc.text(
      `A production of Kakaos©  ·  ${titleTag}  ·  Page ${p} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 22,
      { align: 'center' }
    );
  }

  const fileSuffix = partFilter === 'all' ? '' : `-${PART_NAMES[partFilter].toLowerCase()}`;
  doc.save(`${sanitizeFilename(workingSong.title)}${fileSuffix}.pdf`);
}

export async function exportSongToDocx(song: Song, transposeSemitones = 0): Promise<void> {
  const displayedKey = transposeKeyName(song.key, transposeSemitones);
  const children: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: song.title || 'Untitled Song',
          bold: true,
          size: 40,
          font: 'Georgia',
          color: '141416',
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: song.instruments?.length ? 60 : 200 },
      border: song.instruments?.length
        ? undefined
        : {
            bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D4D4D8' },
          },
      children: [
        new TextRun({
          text: [
            song.composer || 'Original Draft',
            `Doh is ${displayedKey}`,
            song.timeSignature,
            `${song.tempo} BPM`,
            song.style,
            song.meterLabel || '',
          ]
            .filter(Boolean)
            .join('  ·  '),
          size: 20,
          font: 'Calibri',
          color: '5C5C66',
        }),
      ],
    }),
  ];

  if (song.instruments && song.instruments.length > 0) {
    children.push(
      new Paragraph({
        spacing: { after: 200 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D4D4D8' },
        },
        children: [
          new TextRun({
            text: `Voices / Instruments: ${song.instruments.join(', ')}`,
            italics: true,
            size: 19,
            font: 'Calibri',
            color: '666672',
          }),
        ],
      })
    );
  }

  // Embed rendered Staff Notation PNG inside the Word doc
  const png = await renderAbcToPng(song.abc, transposeSemitones, 980);
  if (png) {
    const docImgWidth = 540;
    const docImgHeight = Math.round((png.height / png.width) * docImgWidth);
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 80 },
        children: [
          new TextRun({
            text: 'Staff Notation',
            bold: true,
            size: 20,
            color: '52525B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 220 },
        children: [
          new ImageRun({
            data: png.bytes,
            transformation: { width: docImgWidth, height: docImgHeight },
            type: 'png',
          }),
        ],
      })
    );
  }

  // Tonic Sol-fa, SATB & Lyrics
  for (const section of song.sections) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 220, after: 100 },
        children: [
          new TextRun({
            text: section.label,
            bold: true,
            size: 26,
            font: 'Georgia',
            color: '1D4ED8',
          }),
        ],
      })
    );

    for (const line of section.lines) {
      if (line.chords.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 16 },
            children: [
              new TextRun({
                text: line.chords,
                bold: true,
                size: 22,
                font: 'Courier New',
                color: '3F3F46',
              }),
            ],
          })
        );
      }
      const hasSatb = Boolean(
        line.parts?.S?.trim() ||
          line.parts?.A?.trim() ||
          line.parts?.T?.trim() ||
          line.parts?.B?.trim()
      );
      if (hasSatb) {
        const partNames: Record<'S' | 'A' | 'T' | 'B', string> = {
          S: 'Soprano',
          A: 'Alto',
          T: 'Tenor',
          B: 'Bass',
        };
        (['S', 'A', 'T', 'B'] as const).forEach((partKey) => {
          const val = line.parts?.[partKey];
          if (val?.trim()) {
            children.push(
              new Paragraph({
                spacing: { before: 14, after: 14 },
                children: [
                  new TextRun({
                    text: `${partNames[partKey]}:  `,
                    bold: true,
                    size: 22,
                    font: 'Calibri',
                    color: '141416',
                  }),
                  new TextRun({
                    text: val,
                    bold: true,
                    size: 22,
                    font: 'Courier New',
                    color: '1D4ED8',
                  }),
                ],
              })
            );
          }
        });
      } else if (line.solfa.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 16, after: 16 },
            children: [
              new TextRun({
                text: line.solfa,
                bold: true,
                size: 23,
                font: 'Courier New',
                color: '1D4ED8',
              }),
            ],
          })
        );
      }
      if (line.parts?.inst?.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 12, after: 14 },
            children: [
              new TextRun({
                text: `Inst: ${line.parts.inst.trim()}`,
                italics: true,
                size: 21,
                font: 'Calibri',
                color: '52525B',
              }),
            ],
          })
        );
      }
      if (line.lyrics.trim()) {
        children.push(
          new Paragraph({
            spacing: { before: 16, after: line.note?.trim() ? 24 : 150 },
            children: [
              new TextRun({
                text: line.lyrics,
                size: 26,
                font: 'Georgia',
                color: '141416',
              }),
            ],
          })
        );
      }
      if (line.note?.trim()) {
        children.push(
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: line.note,
                italics: true,
                size: 21,
                font: 'Calibri',
                color: '52525B',
              }),
            ],
          })
        );
      }
    }
  }

  if (song.musicalNotes?.trim()) {
    children.push(
      new Paragraph({
        spacing: { before: 240, after: 80 },
        border: {
          top: { style: BorderStyle.SINGLE, size: 6, color: 'E4E4E7' },
        },
        children: [
          new TextRun({
            text: 'Performance & Punctuation Notes',
            bold: true,
            size: 20,
            color: '52525B',
            font: 'Calibri',
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: song.musicalNotes.trim(),
            size: 20,
            font: 'Calibri',
            color: '3F3F46',
          }),
        ],
      })
    );
  }

  // Raw ABC reference at bottom
  children.push(
    new Paragraph({
      spacing: { before: 240, after: 60 },
      children: [
        new TextRun({
          text: 'ABC Notation Source',
          bold: true,
          size: 18,
          color: '71717A',
          font: 'Calibri',
        }),
      ],
    })
  );
  for (const abcLine of song.abc.split('\n')) {
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 20 },
        children: [
          new TextRun({
            text: abcLine,
            size: 17,
            font: 'Courier New',
            color: '52525B',
          }),
        ],
      })
    );
  }

  const doc = new Document({
    sections: [
      {
        properties: {},
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerDownload(blob, `${sanitizeFilename(song.title)}.docx`);
}

export function exportSongToAbc(song: Song): void {
  const blob = new Blob([song.abc], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(song.title)}.abc`);
}

export function exportSongToText(song: Song): void {
  const blob = new Blob([songToPlainText(song)], { type: 'text/plain;charset=utf-8' });
  triggerDownload(blob, `${sanitizeFilename(song.title)}.txt`);
}
