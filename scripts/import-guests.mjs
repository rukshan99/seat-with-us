#!/usr/bin/env node
/**
 * Convert the guest-list spreadsheet into the JSON files the site reads.
 *
 *   npm run import-guests -- "/path/to/Wedding_Guest_List.xlsx"
 *
 * One sheet per event. A sheet is used when its name contains WEDDING or
 * HOMECOMING (e.g. "WEDDING", "Wedding Final Table Arrangement"). Two layouts
 * are understood, and the right one is picked from the header rows:
 *
 * 1. Seating chart: blocks of tables side by side, one row per seat.
 *      "Table No" | "Guest Name" | (seat count) | "Table No" | "Guest Name" | …
 *    - The table number sits in the block's first row; each row below is a seat.
 *    - A name repeated at the same table is one party taking several seats
 *      ("Mr. Moji Jayamaha & Family" three times = a party of three).
 *    - Rows starting "For …" (band, camera crew) and placeholder seats such as
 *      "Son of …" / "Daughter of …" are not published; they are still counted
 *      when checking the seat count beside each table.
 *
 * 2. Planning sheet: parties grouped under headings.
 *    - A group heading row: text in column A, nothing in B/C   e.g. "Relations"
 *    - A header row: "No." | "Name / Relation" | "Quantity" | … | "Table No."
 *    - Guest rows: number in column A, party name in column B, quantity in C,
 *      table number in whichever column the header row labels "Table No."
 *    - Subtotal rows are ignored; rows with quantity 0 (declined) are skipped.
 *    The group heading is used only to keep ids stable; it is not published.
 *
 * Only the name, bracketed hint, party size and table are written.
 */
import readXlsxFile from 'read-excel-file/node';
import { writeFile, mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SHEETS = { WEDDING: 'wedding', HOMECOMING: 'homecoming' };
const eventForSheet = (sheet) =>
  Object.entries(SHEETS).find(([word]) => new RegExp(`\\b${word}\\b`, 'i').test(sheet))?.[1];

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const isNumberLike = (v) => v !== null && v !== '' && !Number.isNaN(Number(v));

/** "A / B / C" → "A, B & C"; strips "(notes)" into a separate hint. */
export function splitName(raw) {
  const text = clean(raw);
  const hints = [...text.matchAll(/\(([^)]*)\)/g)].map((m) => clean(m[1])).filter(Boolean);
  const base = clean(text.replace(/\([^)]*\)/g, ' '));
  const parts = base.split(/\s*(?:\/|&)\s*/).map(clean).filter(Boolean);
  const name =
    parts.length <= 1 ? parts[0] ?? '' : `${parts.slice(0, -1).join(', ')} & ${parts.at(-1)}`;
  return { name, hint: hints.join(', ') || undefined };
}

const TITLE = '(?:mrs|miss|ms|mr|dr|rev)(?![a-z])';

/**
 * Tidy a name typed into a seating chart without changing who it names:
 * "Mr.Asanka" → "Mr. Asanka", "Mr& Mrs.Nelum" → "Mr. & Mrs. Nelum",
 * "Mr  Lakshan" → "Mr. Lakshan", "Dinal withanage" → "Dinal Withanage".
 */
export function tidyName(raw) {
  let text = clean(raw);
  const titles = new RegExp(`^(${TITLE})\\.?\\s*(?:&\\s*(${TITLE})\\.?\\s*)?`, 'i');
  const proper = (t) => t[0].toUpperCase() + t.slice(1).toLowerCase() + '.';
  text = text.replace(titles, (_, a, b) => (b ? `${proper(a)} & ${proper(b)} ` : `${proper(a)} `));
  return clean(text.replace(/(^|[\s&(])([a-z])/g, (_, pre, ch) => pre + ch.toUpperCase()));
}

const isTableHeader = (cell) => /^table\s*no\.?$/i.test(clean(cell));
const isNameHeader = (cell) => /guest\s*name/i.test(clean(cell));
const NOT_A_GUEST = /^for\b/i; // "For Band", "For Camera Crew"
const PLACEHOLDER = /^(?:son|daughter|child|children|kids?|baby|wife|husband)\s+of\b/i;

export const isSeatingChart = (rows) =>
  rows.some((row) => row.some((cell, i) => isTableHeader(cell) && isNameHeader(row[i + 1])));

/** Read the side-by-side table blocks of a seating chart (layout 1 above). */
export function parseChart(rows, eventKey) {
  const tables = new Map(); // table → { stated, seats: [name] }
  let blocks = []; // [{ tableCol, nameCol, table }]

  for (const row of rows) {
    const header = row.map((cell, i) => (isTableHeader(cell) && isNameHeader(row[i + 1]) ? i : -1));
    if (header.some((i) => i >= 0)) {
      blocks = header.filter((i) => i >= 0).map((i) => ({ tableCol: i, nameCol: i + 1, table: null }));
      continue;
    }
    for (const block of blocks) {
      const number = row[block.tableCol];
      if (isNumberLike(number) && clean(number)) block.table = clean(number);
      const name = clean(row[block.nameCol]);
      if (!block.table) continue;
      const entry = tables.get(block.table) ?? { stated: null, seats: [] };
      tables.set(block.table, entry);
      const count = row[block.nameCol + 1];
      if (isNumberLike(count) && clean(count)) entry.stated = Number(count);
      if (name) entry.seats.push(name);
    }
  }

  const guests = [];
  const notes = [];
  const where = new Map(); // tidy name → [tables]
  for (const [table, { stated, seats }] of tables) {
    const reserved = seats.length > 0 && seats.every((seat) => NOT_A_GUEST.test(seat));
    if (reserved) notes.push(`table ${table}: reserved ${seats.join(', ').toLowerCase()}, not published`);
    else if (stated !== null && stated !== seats.length) {
      notes.push(`table ${table}: ${seats.length} name${seats.length === 1 ? "" : "s"} listed but the seat count says ${stated}`);
    }
    const parties = new Map(); // key → { name, party }
    for (const seat of seats) {
      if (NOT_A_GUEST.test(seat) || PLACEHOLDER.test(seat)) continue;
      const name = tidyName(seat);
      const key = name.toLowerCase();
      const party = parties.get(key) ?? { name, party: 0 };
      party.party += 1;
      parties.set(key, party);
    }
    for (const [key, { name, party }] of parties) {
      where.set(key, [...(where.get(key) ?? []), table]);
      guests.push({
        id: stableId(eventKey, name),
        name,
        ...(party > 1 && { party }),
        table,
      });
    }
  }
  for (const [key, at] of where) {
    if (at.length > 1) {
      const name = guests.find((g) => g.name.toLowerCase() === key).name;
      notes.push(`"${name}" is listed at tables ${at.join(' and ')}; guests will see both and choose`);
    }
  }
  // Same name at two tables would share an id; keep them distinct.
  const seen = new Map();
  for (const guest of guests) {
    const n = (seen.get(guest.id) ?? 0) + 1;
    seen.set(guest.id, n);
    if (n > 1) guest.id = `${guest.id}-${n}`;
  }
  guests.notes = notes;
  return guests;
}

/** Small, stable, URL-safe id so a remembered lookup survives list updates. */
function stableId(...parts) {
  let h = 0x811c9dc5;
  for (const ch of parts.join('|').toLowerCase()) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

export function parseSheet(rows, eventKey) {
  const guests = [];
  let group = null;
  let tableCol = -1;
  const seen = new Map();

  for (const row of rows) {
    const cells = row.map((c) => (c === null ? '' : c));
    const [a, b, c] = cells;
    const aText = clean(a);

    if (/^no\.?$/i.test(aText)) {
      tableCol = cells.findIndex((cell) => /table/i.test(clean(cell)));
      continue;
    }
    if (aText && !isNumberLike(a) && !clean(b) && !clean(c)) {
      if (!/total/i.test(aText)) group = aText;
      continue;
    }
    if (!isNumberLike(a) || !clean(b)) continue;

    const party = isNumberLike(c) ? Number(c) : null;
    if (party === 0) continue;

    const { name, hint } = splitName(b);
    if (!name) continue;
    const tableRaw = tableCol >= 0 ? clean(cells[tableCol]) : '';

    let id = stableId(eventKey, group, b);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}-${n}`;

    guests.push({
      id,
      name,
      ...(hint && { hint }),
      ...(party && { party }),
      table: tableRaw || null,
    });
  }
  return guests;
}

/**
 * Apply confirmed fixes from scripts/guest-corrections.json that the spreadsheet
 * doesn't have yet, e.g. a guest listed at two tables:
 *   { "remove": "Mr. Dhanushka Kumara", "table": "35", "why": "moved to 44" }
 * Ids are recomputed so a remaining entry gets its plain id. A correction that
 * no longer matches anything is reported, so it can be deleted once the
 * spreadsheet itself is fixed.
 */
export function applyCorrections(guests, corrections = [], eventKey) {
  const notes = [];
  let kept = guests;
  for (const fix of corrections) {
    if (fix.add) {
      const name = tidyName(fix.add);
      const table = String(fix.table);
      if (kept.some((g) => g.name.toLowerCase() === name.toLowerCase() && String(g.table) === table)) {
        notes.push(`correction adding "${name}" at table ${table} is already in the spreadsheet; it can be removed`);
        continue;
      }
      // Seat them next to their table-mates, so the JSON still reads table by table.
      const at = kept.findLastIndex((g) => String(g.table) === table);
      const guest = { name, ...(fix.party > 1 ? { party: fix.party } : {}), table };
      kept = at < 0 ? [...kept, guest] : [...kept.slice(0, at + 1), guest, ...kept.slice(at + 1)];
      notes.push(`corrected: "${name}" added to table ${table} (${fix.why})`);
      continue;
    }
    const match = (g) => g.name.toLowerCase() === fix.remove.toLowerCase() && String(g.table) === String(fix.table);
    if (!kept.some(match)) {
      notes.push(`correction for "${fix.remove}" at table ${fix.table} no longer matches; it can be removed`);
      continue;
    }
    kept = kept.filter((g) => !match(g));
    notes.push(`corrected: "${fix.remove}" removed from table ${fix.table} (${fix.why})`);
  }
  const names = new Map();
  for (const g of kept) names.set(g.name.toLowerCase(), [...(names.get(g.name.toLowerCase()) ?? []), g.table]);
  const stillDouble = (note) => {
    const m = note.match(/^"(.+)" is listed at tables /);
    return !m || (names.get(m[1].toLowerCase()) ?? []).length > 1;
  };
  const seen = new Map();
  const result = kept.map((g) => {
    let id = stableId(eventKey, g.name);
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    if (n > 1) id = `${id}-${n}`;
    return { ...g, id };
  });
  // Keep the key order of the published JSON: id first.
  const ordered = result.map(({ id, ...rest }) => ({ id, ...rest }));
  ordered.notes = [...(guests.notes ?? []).filter(stillDouble), ...notes];
  return ordered;
}

/**
 * A workbook can hold several sheets for one event (drafts, a planning list, the
 * final chart). Pick one on purpose instead of letting the last one win:
 *   1. a sheet named with --sheet always wins;
 *   2. otherwise ignore sheets with no guests or no table numbers at all;
 *   3. if more than one is left, take the one whose name says "final";
 *   4. if that still doesn't settle it, change nothing and say why.
 * @param {{ sheet: string, guests: object[] }[]} candidates
 * @returns {{ use?: object, skipped: string[], error?: string }}
 */
export function pickSheet(candidates, forced = []) {
  const named = candidates.filter((c) => forced.some((f) => f.toLowerCase() === c.sheet.toLowerCase()));
  if (named.length === 1) return { use: named[0], skipped: [] };
  if (named.length > 1) return { skipped: [], error: 'more than one --sheet given for this event' };

  const skipped = [];
  const usable = candidates.filter((c) => {
    const seated = c.guests.filter((g) => g.table).length;
    if (!c.guests.length) skipped.push(`"${c.sheet}" (no guests)`);
    else if (!seated) skipped.push(`"${c.sheet}" (no table numbers yet)`);
    return seated > 0;
  });
  if (usable.length === 1) return { use: usable[0], skipped };
  if (!usable.length) return { skipped, error: 'no sheet with table numbers, so it is left unchanged' };
  const final = usable.filter((c) => /\bfinal\b/i.test(c.sheet));
  if (final.length === 1) {
    for (const c of usable) if (c !== final[0]) skipped.push(`"${c.sheet}" (not the final arrangement)`);
    return { use: final[0], skipped };
  }
  const names = usable.map((c) => `"${c.sheet}"`).join(', ');
  return { skipped, error: `several sheets could be it (${names}); rerun with --sheet "<name>". Left unchanged` };
}

async function main() {
  const args = process.argv.slice(2);
  const forced = [];
  const files = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--sheet') forced.push(args[++i] ?? '');
    else if (args[i].startsWith('--sheet=')) forced.push(args[i].slice(8));
    else files.push(args[i]);
  }
  const [file] = files;
  if (!file) {
    console.error('Usage: npm run import-guests -- "/path/to/guest-list.xlsx" [--sheet "Sheet name"]');
    process.exit(1);
  }
  const sheets = await readXlsxFile(file);
  const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'data');
  await mkdir(outDir, { recursive: true });

  const correctionsFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'guest-corrections.json');
  const corrections = JSON.parse(await readFile(correctionsFile, 'utf8').catch(() => '{}'));

  const byEvent = new Map(Object.values(SHEETS).map((key) => [key, []]));
  for (const { sheet, data } of sheets) {
    const eventKey = eventForSheet(clean(sheet));
    if (!eventKey) {
      console.log(`Ignoring sheet "${sheet}" (its name doesn't mention ${Object.keys(SHEETS).join(' or ')})`);
      continue;
    }
    const chart = isSeatingChart(data);
    const guests = chart ? parseChart(data, eventKey) : parseSheet(data, eventKey);
    byEvent.get(eventKey).push({ sheet, chart, guests });
  }

  for (const [eventKey, candidates] of byEvent) {
    if (!candidates.length) {
      console.log(`${eventKey.padEnd(11)} no sheet in this file, left unchanged`);
      continue;
    }
    const { use, skipped, error } = pickSheet(candidates, forced);
    if (error) {
      console.log(`${eventKey.padEnd(11)} ${error}`);
    } else {
      const { sheet, chart } = use;
      const guests = use.chart ? applyCorrections(use.guests, corrections[eventKey], eventKey) : use.guests;
      const seated = guests.filter((g) => g.table).length;
      const json = '[\n' + guests.map((g) => '  ' + JSON.stringify(g)).join(',\n') + '\n]\n';
      await writeFile(path.join(outDir, `${eventKey}.json`), json);
      console.log(
        `${eventKey.padEnd(11)} ${String(guests.length).padStart(4)} parties, ` +
          `${guests.reduce((sum, g) => sum + (g.party ?? 1), 0)} guests, ${seated} with a table` +
          ` (from "${sheet}", ${chart ? 'seating chart' : 'planning sheet'})`,
      );
      for (const note of guests.notes ?? []) console.log(`  ! ${note}`);
    }
    for (const note of skipped) console.log(`  - not used: ${note}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
