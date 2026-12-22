import type { InvoiceDetail } from '@dishpatch/contracts';
import PDFDocument from 'pdfkit';
import { formatPeriod } from './pricing.js';

const INK = '#2b1b14';
const MUTED = '#6b554a';
const ACCENT = '#b84a2b';
const LEFT = 50;
const RIGHT = 545;
const BOTTOM = 770;

/** Columns: right edges of the numbers. */
const QTY = 370;
const UNIT = 455;

/** The standard PDF fonts only have Western European letters: others would print as garbage. */
const printable = (text: string) => text.replace(/[^\u0020-\u007e\u00a0-\u00ff–—‘’“”•…€]/g, '?');

/** The invoice as an A4 PDF. */
export function renderInvoicePdf(invoice: InvoiceDetail): Promise<Buffer> {
  const money = (minor: number) =>
    new Intl.NumberFormat('en-US', { style: 'currency', currency: invoice.currency }).format(
      minor / 100,
    );
  const day = (iso: string) =>
    new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: LEFT,
      info: { Title: `Invoice ${invoice.number}`, Author: 'Dishpatch' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const right = (text: string, edge: number, y: number) =>
      doc.text(text, edge - 110, y, { width: 110, align: 'right', lineBreak: false });
    const rule = (y: number, color = '#e5d9cf') =>
      doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.7).strokeColor(color).stroke();

    doc.font('Helvetica-Bold').fontSize(22).fillColor(ACCENT).text('Dishpatch', LEFT, 50);
    doc
      .fontSize(16)
      .fillColor(INK)
      .text('Invoice', RIGHT - 200, 54, { width: 200, align: 'right' });

    doc.font('Helvetica').fontSize(9).fillColor(MUTED).text('Billed to', LEFT, 105);
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(INK)
      .text(printable(invoice.billedTo), LEFT, 119, { width: 250 });

    let y = 105;
    for (const [label, value] of [
      ['Number', invoice.number],
      ['Issued', day(invoice.issuedAt)],
      ['Period', formatPeriod(new Date(invoice.periodStart), new Date(invoice.periodEnd))],
      ['Status', invoice.paidAt ? `Paid ${day(invoice.paidAt)}` : 'Not paid yet'],
    ] as const) {
      doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(label, 320, y, { width: 50 });
      doc.fillColor(INK).text(value, 370, y, { width: RIGHT - 370, align: 'right' });
      y += 15;
    }

    const header = (at: number) => {
      doc.font('Helvetica-Bold').fontSize(9).fillColor(MUTED).text('Description', LEFT, at);
      right('Quantity', QTY, at);
      right('Price', UNIT, at);
      right('Amount', RIGHT, at);
      rule(at + 15);
      return at + 24;
    };
    y = header(200);
    for (const line of invoice.lines) {
      const description = printable(line.description);
      doc.font('Helvetica').fontSize(10);
      const height = doc.heightOfString(description, { width: 230 });
      if (y + height > BOTTOM) {
        doc.addPage();
        y = header(60);
        doc.font('Helvetica').fontSize(10);
      }
      doc.fillColor(INK).text(description, LEFT, y, { width: 230 });
      right(String(line.quantity), QTY, y);
      right(money(line.unitMinor), UNIT, y);
      right(money(line.amountMinor), RIGHT, y);
      y += height + 10;
    }
    if (y + 40 > BOTTOM) {
      doc.addPage();
      y = 60;
    }
    rule(y, INK);
    doc
      .font('Helvetica-Bold')
      .fontSize(12)
      .fillColor(INK)
      .text('Total', LEFT, y + 10);
    right(money(invoice.totalMinor), RIGHT, y + 10);

    doc.end();
  });
}
