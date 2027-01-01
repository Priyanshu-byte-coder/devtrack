import type { jsPDF } from "jspdf";

/** The dashboard report as a PDF: white paper, Bit, Jersey 10, solid colours. */
export interface PdfReport {
  /** GitHub login, or a name; null when nobody is signed in. */
  name: string | null;
  generatedAt: string;
  /** Six big numbers. */
  scores: { label: string; value: string }[];
  insights: string[];
  tables: PdfTable[];
}

export interface PdfTable {
  title: string;
  head: string[];
  body: (string | number)[][];
  /** Columns that hold numbers, set to the right; a width in mm is optional. */
  numbers?: Record<number, number | undefined>;
  /** Widths in mm of columns that hold words. */
  widths?: Record<number, number>;
}

type Rgb = [number, number, number];

const INK: Rgb = [8, 10, 20];
const SOFT: Rgb = [62, 68, 88];
const STRIPE: Rgb = [240, 243, 250];
const WHITE: Rgb = [255, 255, 255];
const GREEN: Rgb = [47, 220, 108];
/** The kit's green, cyan, orange, gold, purple and blue. */
const COLOURS: Rgb[] = [
  GREEN,
  [34, 216, 255],
  [255, 138, 66],
  [255, 190, 46],
  [197, 130, 255],
  [122, 157, 255],
];

const MARGIN = 14;
const GAP = 5;
const SCORE_HEIGHT = 34;

/** A file from the site as base64, or null when it can't be had. */
async function load(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    let text = "";
    for (const byte of bytes) text += String.fromCharCode(byte);
    return btoa(text);
  } catch {
    return null;
  }
}

export async function buildReportPdf(report: PdfReport): Promise<jsPDF> {
  // The PDF library, the font and the picture are only for people who export:
  // none of them load with the dashboard.
  const [{ default: JsPDF }, { default: autoTable }, font, bit] =
    await Promise.all([
      import("jspdf"),
      import("jspdf-autotable"),
      load("/fonts/jersey-10.ttf"),
      load("/email/bit.png"),
    ]);
  const doc = new JsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Without the site's font the report still comes out, in bold Helvetica.
  let display: [string, "normal" | "bold"] = ["helvetica", "bold"];
  if (font) {
    try {
      doc.addFileToVFS("jersey-10.ttf", font);
      doc.addFont("jersey-10.ttf", "Jersey 10", "normal");
      doc.setFont("Jersey 10", "normal");
      display = ["Jersey 10", "normal"];
    } catch (error) {
      console.error("Could not use Jersey 10 in the PDF:", error);
    }
  }
  const big = (size: number, colour: Rgb = INK) => {
    doc.setFont(...display);
    doc.setFontSize(size);
    doc.setTextColor(...colour);
  };
  const plain = (size: number, colour: Rgb = SOFT) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    doc.setTextColor(...colour);
  };
  /** A solid block with one step cut out of each corner. */
  const block = (x: number, y: number, w: number, h: number, colour: Rgb) => {
    const step = 2;
    doc.setFillColor(...colour);
    doc.rect(x + step, y, w - step * 2, h, "F");
    doc.rect(x, y + step, w, h - step * 2, "F");
  };

  // Bit, on a block of green, with the title as tall as he is.
  const bitSize = 50;
  const bitX = pageWidth - MARGIN - bitSize - 2;
  block(bitX - 2, 12, bitSize + 4, bitSize + 4, GREEN);
  if (bit) {
    try {
      doc.addImage(
        `data:image/png;base64,${bit}`,
        "PNG",
        bitX,
        14,
        bitSize,
        bitSize,
        undefined,
        "FAST"
      );
    } catch (error) {
      console.error("Could not put Bit in the PDF:", error);
    }
  }
  big(56);
  doc.text("Developer", MARGIN, 30);
  doc.text("Report", MARGIN, 48);
  if (report.name) {
    big(24, SOFT);
    doc.text(`@${report.name}`, MARGIN, 59, {
      maxWidth: bitX - MARGIN - 6,
    });
  }
  plain(11);
  doc.text(report.generatedAt, MARGIN, 66);

  // Six scores in blocks of solid colour.
  const width = (pageWidth - MARGIN * 2 - GAP * 2) / 3;
  let y = 76;
  report.scores.forEach(({ label, value }, i) => {
    const x = MARGIN + (i % 3) * (width + GAP);
    const top = y + Math.floor(i / 3) * (SCORE_HEIGHT + GAP);
    block(x, top, width, SCORE_HEIGHT, COLOURS[i % COLOURS.length]);
    big(value.length > 7 ? 30 : 46);
    doc.text(value, x + 6, top + 18);
    plain(11, INK);
    doc.text(label, x + 6, top + 27, { maxWidth: width - 10 });
  });
  y += Math.ceil(report.scores.length / 3) * (SCORE_HEIGHT + GAP) + 10;

  const heading = (title: string) => {
    // A heading never sits alone at the foot of a page.
    if (y > pageHeight - 55) {
      doc.addPage();
      y = 24;
    }
    big(30);
    doc.text(title, MARGIN, y);
  };

  if (report.insights.length > 0) {
    heading("Quick insights");
    report.insights.forEach((insight, i) => {
      y += 9;
      doc.setFillColor(...COLOURS[i % COLOURS.length]);
      doc.rect(MARGIN, y - 4, 4.5, 4.5, "F");
      plain(12, INK);
      doc.text(insight, MARGIN + 9, y);
    });
    y += 18;
  }

  for (const {
    title,
    head,
    body,
    numbers = {},
    widths = {},
  } of report.tables) {
    heading(title);
    autoTable(doc, {
      startY: y + 5,
      head: [head],
      body,
      margin: { left: MARGIN, right: MARGIN, top: 18, bottom: 24 },
      theme: "plain",
      styles: {
        fontSize: 11,
        cellPadding: 3.2,
        textColor: INK,
        overflow: "linebreak",
      },
      headStyles: {
        font: display[0],
        fontStyle: display[1],
        fontSize: 17,
        fillColor: INK,
        textColor: WHITE,
      },
      alternateRowStyles: { fillColor: STRIPE },
      pageBreak: "auto",
      rowPageBreak: "avoid",
      columnStyles: Object.fromEntries([
        ...Object.entries(numbers).map(([column, cellWidth]) => [
          column,
          { halign: "right", ...(cellWidth && { cellWidth }) },
        ]),
        ...Object.entries(widths).map(([column, cellWidth]) => [
          column,
          { cellWidth },
        ]),
      ]),
      // Headings line up with their numbers.
      didParseCell: ({ section, column, cell }) => {
        if (section === "head" && column.index in numbers) {
          cell.styles.halign = "right";
        }
      },
    });
    y =
      ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
        ?.finalY ?? y) + 18;
  }

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFillColor(...GREEN);
    doc.rect(MARGIN, pageHeight - 17, pageWidth - MARGIN * 2, 1.4, "F");
    big(16);
    doc.text("DevTrack", MARGIN, pageHeight - 8);
    plain(10);
    doc.text("devtrack.live", pageWidth / 2, pageHeight - 8, {
      align: "center",
    });
    doc.text(`Page ${page} of ${pages}`, pageWidth - MARGIN, pageHeight - 8, {
      align: "right",
    });
  }
  return doc;
}
