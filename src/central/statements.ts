import { A4, buildPdf, box, rule, text } from '../shared/pdf';
import type { TransferRow } from './repo';

/**
 * The PDF statement a customer can export. Built here, byte for byte, with no
 * external service: the same numbers the history page shows, in a file that
 * opens anywhere and that the customer keeps after the link expires.
 */

const LEFT = 42;
const RIGHT = A4.width - 42;
const WIDTH = RIGHT - LEFT;

const COLUMNS = [
  { key: 'date', label: 'Date', x: LEFT, align: 'left' as const },
  { key: 'reference', label: 'Reference', x: LEFT + 84, align: 'left' as const },
  { key: 'counterparty', label: 'Counterparty', x: LEFT + 196, align: 'left' as const },
  { key: 'type', label: 'Type', x: LEFT + 344, align: 'left' as const },
  { key: 'amount', label: 'Amount', x: LEFT + 462, align: 'right' as const },
  { key: 'status', label: 'Status', x: LEFT + 474, align: 'left' as const },
];

export interface StatementInput {
  fullName: string;
  accountNumber: string;
  bankName: string;
  phone: string;
  balanceMinor: number;
  rows: TransferRow[];
  generatedAt: Date;
  from: Date;
  to: Date;
}

function money(minor: number, signed?: 'in' | 'out'): string {
  const value = (Math.abs(minor) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (signed === 'in') return `+${value}`;
  if (signed === 'out') return `-${value}`;
  return value;
}

function day(value: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Africa/Cairo' }).format(new Date(value));
}

function clock(value: Date | string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Cairo' }).format(new Date(value));
}

export function buildStatement(input: StatementInput): Buffer {
  const { rows } = input;
  const perPage = 26;
  const pageCount = Math.max(1, Math.ceil(rows.length / perPage));
  const pages: string[] = [];

  for (let page = 0; page < pageCount; page += 1) {
    const ops: string[] = [];
    let y = A4.height - 56;

    // header band
    ops.push(box(0, A4.height - 96, A4.width, 96, 0.055));
    ops.push(text('FYN', LEFT, A4.height - 52, { size: 20, bold: true, gray: 1 }));
    ops.push(text('ZA', LEFT + 42, A4.height - 52, { size: 20, bold: true, rgb: [0.098, 0.761, 0.604] }));
    ops.push(text('Account statement', RIGHT, A4.height - 50, { size: 12, bold: true, gray: 1, align: 'right' }));
    ops.push(text('Simulated instant payment network', RIGHT - 0.01, A4.height - 66, { size: 8.5, gray: 0.75, align: 'right' }));

    y = A4.height - 122;
    ops.push(text(input.fullName, LEFT, y, { size: 13, bold: true }));
    ops.push(text(`${input.bankName} · account ${input.accountNumber}`, LEFT, y - 15, { size: 9.5, gray: 0.35 }));
    ops.push(text(input.phone, LEFT, y - 28, { size: 9.5, gray: 0.35 }));

    ops.push(text('Period', RIGHT, y, { size: 8.5, gray: 0.45, align: 'right' }));
    ops.push(text(`${day(input.from)} - ${day(input.to)}`, RIGHT, y - 13, { size: 10, bold: true, align: 'right' }));
    ops.push(text(`Balance now: ${money(input.balanceMinor)} EGP`, RIGHT, y - 28, { size: 9.5, gray: 0.35, align: 'right' }));

    y -= 52;
    ops.push(rule(LEFT, y, WIDTH, 0.8, 0.82));
    y -= 14;
    for (const column of COLUMNS) {
      ops.push(text(column.label, column.x, y, { size: 8, bold: true, gray: 0.35, align: column.align }));
    }
    y -= 8;
    ops.push(rule(LEFT, y, WIDTH, 0.5, 0.9));
    y -= 16;

    const slice = rows.slice(page * perPage, page * perPage + perPage);
    if (slice.length === 0) {
      ops.push(text('No movement in this period.', LEFT, y, { size: 10, gray: 0.45 }));
    }
    for (const row of slice) {
      const incoming = row.to_account === input.accountNumber;
      const status = row.status === 'settled' ? 'Settled' : row.status === 'refused' ? 'Refused' : String(row.status);
      const counterparty = incoming ? row.from_name || row.from_account : row.to_name || row.to_account;
      ops.push(text(`${day(row.created_at)} ${clock(row.created_at)}`, COLUMNS[0].x, y, { size: 8.6, gray: 0.25 }));
      ops.push(text(row.reference, COLUMNS[1].x, y, { size: 8.2, gray: 0.25 }));
      ops.push(text(counterparty.slice(0, 30), COLUMNS[2].x, y, { size: 8.6, gray: 0.15 }));
      ops.push(text(incoming ? 'In' : 'Out', COLUMNS[3].x, y, { size: 8.6, gray: incoming ? 0.35 : 0.15 }));
      ops.push(
        text(`${incoming ? '+' : '-'}${money(Number(row.amount_minor))}`, COLUMNS[4].x, y, {
          size: 8.8,
          bold: true,
          gray: row.status === 'settled' ? (incoming ? 0.45 : 0.1) : 0.6,
          align: 'right',
        }),
      );
      ops.push(text(status, COLUMNS[5].x, y, { size: 8, gray: 0.4 }));
      y -= 17;
      ops.push(rule(LEFT, y + 5, WIDTH, 0.3, 0.92));
    }

    // footer
    ops.push(rule(LEFT, 62, WIDTH, 0.5, 0.85));
    ops.push(text('FYNZA · simulated system, no real money moved · generated ' + `${day(input.generatedAt)} ${clock(input.generatedAt)}`, LEFT, 50, { size: 7.6, gray: 0.5 }));
    ops.push(text(`Page ${page + 1} of ${pageCount}`, RIGHT, 50, { size: 7.6, gray: 0.5, align: 'right' }));

    pages.push(ops.join('\n'));
  }

  return buildPdf(pages);
}
