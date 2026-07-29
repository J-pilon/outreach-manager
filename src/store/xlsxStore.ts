import { basename, join } from "node:path";
import { copyFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import ExcelJS from "exceljs";

import { SHEETS } from "../config.js";
import {
  CONTACTS_ALIASES,
  OUTREACH_ALIASES,
  QUEUE_ALIASES,
  REQUIRED_QUEUE_FIELDS,
  resolveMapping,
  type ResolvedMapping,
} from "../mapping.js";
import type {
  DuplicateMatch,
  DuplicateProbe,
  RawQueueRow,
  SheetInspection,
  SheetStore,
  WriteValues,
} from "./types.js";

/** Normalize any ExcelJS cell value to a trimmed string. */
function cellToString(value: ExcelJS.CellValue | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    const v = value as unknown as Record<string, unknown>;
    if ("text" in v && typeof v.text === "string") return v.text.trim();
    if ("result" in v && v.result != null) return String(v.result).trim();
    if ("richText" in v && Array.isArray(v.richText)) {
      return v.richText.map((r) => (r as { text?: string }).text ?? "").join("").trim();
    }
    if ("hyperlink" in v && typeof v.hyperlink === "string") return v.hyperlink.trim();
  }
  return String(value).trim();
}

function normalizeLinkedIn(url: string): string {
  let u = url.trim().toLowerCase();
  if (!u) return "";
  u = u.replace(/^https?:\/\//, "").replace(/^www\./, "");
  u = u.replace(/[?#].*$/, ""); // drop query string / fragment
  u = u.replace(/\/+$/, ""); // drop trailing slash
  return u;
}

export class XlsxStore implements SheetStore {
  private wb: ExcelJS.Workbook;
  private readonly path: string;
  private readonly backupDir: string;

  constructor(path: string, backupDir: string) {
    this.path = path;
    this.backupDir = backupDir;
    this.wb = new ExcelJS.Workbook();
  }

  async load(): Promise<void> {
    if (!existsSync(this.path)) {
      throw new Error(
        `Workbook not found at ${this.path}. Run \`npm run seed\` to create a starter workbook, or set WORKBOOK_PATH.`,
      );
    }
    await this.wb.xlsx.readFile(this.path);
  }

  private sheet(name: string): ExcelJS.Worksheet {
    const ws = this.wb.getWorksheet(name);
    if (!ws) {
      const available = this.wb.worksheets.map((w) => w.name).join(", ");
      throw new Error(`Sheet "${name}" not found. Available sheets: ${available || "(none)"}`);
    }
    return ws;
  }

  private headers(ws: ExcelJS.Worksheet): string[] {
    const headerRow = ws.getRow(1);
    const count = ws.columnCount;
    const out: string[] = [];
    for (let c = 1; c <= count; c++) {
      out.push(cellToString(headerRow.getCell(c).value));
    }
    // Trim trailing empty headers.
    while (out.length > 0 && out[out.length - 1] === "") out.pop();
    return out;
  }

  inspect(): SheetInspection[] {
    const specs: { name: string; aliases: Record<string, string[]> }[] = [
      { name: SHEETS.queue, aliases: QUEUE_ALIASES },
      { name: SHEETS.contacts, aliases: CONTACTS_ALIASES },
      { name: SHEETS.outreachLog, aliases: OUTREACH_ALIASES },
    ];
    return specs.map(({ name, aliases }) => {
      const ws = this.sheet(name);
      const headers = this.headers(ws);
      const mapping = resolveMapping(headers, aliases);
      const resolved = Object.entries(mapping.index).map(([field, idx]) => ({
        field,
        header: idx === -1 ? null : headers[idx] ?? null,
        column: idx === -1 ? null : idx + 1,
      }));
      return { sheet: name, headers, resolved, unmatched: mapping.unmatched };
    });
  }

  readQueue(): RawQueueRow[] {
    const ws = this.sheet(SHEETS.queue);
    const headers = this.headers(ws);
    const mapping = resolveMapping(headers, QUEUE_ALIASES);

    const missingRequired = REQUIRED_QUEUE_FIELDS.filter((f) => mapping.index[f] === -1);
    if (missingRequired.length > 0) {
      throw new Error(
        `Research Queue is missing required column(s): ${missingRequired.join(", ")}. ` +
          `Found headers: ${headers.join(" | ")}`,
      );
    }

    const get = (row: ExcelJS.Row, field: string): string => {
      const idx = mapping.index[field];
      if (idx === undefined || idx === -1) return "";
      return cellToString(row.getCell(idx + 1).value);
    };

    const rows: RawQueueRow[] = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const targetId = get(row, "targetId");
      if (targetId === "") continue; // skip blank rows
      rows.push({
        targetId,
        linkedInUrl: get(row, "linkedInUrl"),
        companyUrl: get(row, "companyUrl"),
        additionalSourceUrls: get(row, "additionalSourceUrls"),
        knownName: get(row, "knownName"),
        outreachGoal: get(row, "outreachGoal"),
        preferredChannel: get(row, "preferredChannel"),
        status: get(row, "status"),
        rowNumber: r,
      });
    }
    return rows;
  }

  findDuplicateContact(probe: DuplicateProbe): DuplicateMatch | null {
    const ws = this.sheet(SHEETS.contacts);
    const headers = this.headers(ws);
    const mapping = resolveMapping(headers, CONTACTS_ALIASES);

    const colVal = (row: ExcelJS.Row, field: string): string => {
      const idx = mapping.index[field];
      if (idx === undefined || idx === -1) return "";
      return cellToString(row.getCell(idx + 1).value);
    };

    const probeLinkedIn = normalizeLinkedIn(probe.linkedInUrl ?? "");
    const probeEmail = (probe.email ?? "").trim().toLowerCase();
    const probeName = `${(probe.firstName ?? "").trim().toLowerCase()} ${(probe.lastName ?? "").trim().toLowerCase()}`.trim();
    const probeCompany = (probe.company ?? "").trim().toLowerCase();

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const rowTargetEmpty =
        colVal(row, "firstName") === "" &&
        colVal(row, "lastName") === "" &&
        colVal(row, "email") === "" &&
        colVal(row, "linkedInUrl") === "";
      if (rowTargetEmpty) continue;

      const rowLinkedIn = normalizeLinkedIn(colVal(row, "linkedInUrl"));
      if (probeLinkedIn && rowLinkedIn && rowLinkedIn === probeLinkedIn) {
        return { reason: "linkedin", rowNumber: r, display: colVal(row, "linkedInUrl") };
      }

      const rowEmail = colVal(row, "email").toLowerCase();
      if (probeEmail && rowEmail && rowEmail === probeEmail) {
        return { reason: "email", rowNumber: r, display: rowEmail };
      }

      const rowName = `${colVal(row, "firstName").toLowerCase()} ${colVal(row, "lastName").toLowerCase()}`.trim();
      const rowCompany = colVal(row, "company").toLowerCase();
      if (probeName && probeCompany && rowName === probeName && rowCompany === probeCompany) {
        return { reason: "name+company", rowNumber: r, display: `${rowName} @ ${rowCompany}` };
      }
    }
    return null;
  }

  private appendMapped(
    sheetName: string,
    aliases: Record<string, string[]>,
    values: WriteValues,
  ): { unmappedFields: string[] } {
    const ws = this.sheet(sheetName);
    const headers = this.headers(ws);
    const mapping: ResolvedMapping = resolveMapping(headers, aliases);

    // Build the new enrichment row. Only mapped columns receive values; unmapped columns
    // (e.g. the 7 date columns in Outreach Log) are left as null so any user-entered data
    // in those columns is never touched.
    const rowArray: (string | null)[] = new Array(headers.length).fill(null);
    const unmappedFields: string[] = [];
    const mappedColIndices = new Set<number>();

    for (const [field, value] of Object.entries(values)) {
      const idx = mapping.index[field];
      if (idx === undefined || idx === -1) {
        if (value != null && value !== "") unmappedFields.push(field);
        continue;
      }
      rowArray[idx] = value ?? "";
      mappedColIndices.add(idx);
    }

    // Snapshot existing data rows as plain strings (all values normalised via cellToString,
    // including the outreach date columns which are treated as plain text).
    //
    // We avoid every row-insertion API (spliceRows, insertRow) because they manipulate
    // merge-cell metadata and throw "Cannot merge already merged cells" on workbooks with
    // any merge regions. Instead we overwrite existing slots in place and extend the sheet
    // by one row, using ws.getRow(n) + commit() for every position.
    const lastRowNum = ws.lastRow?.number ?? 1;
    const existingSnapshots: string[][] = [];
    for (let r = 2; r <= lastRowNum; r++) {
      const row = ws.getRow(r);
      const cells: string[] = [];
      let hasContent = false;
      for (let c = 1; c <= headers.length; c++) {
        const v = cellToString(row.getCell(c).value);
        cells.push(v);
        if (v) hasContent = true;
      }
      if (hasContent) existingSnapshots.push(cells);
    }

    // Write: new enrichment row at position 2, existing rows shifted down by one.
    const totalRows = 1 + existingSnapshots.length;
    for (let i = 0; i < totalRows; i++) {
      const row = ws.getRow(i + 2);

      if (i === 0) {
        // New enrichment row: write only mapped columns; leave unmapped columns (e.g. the
        // 7 outreach-date columns) empty so they are ready for manual string entry.
        for (let c = 0; c < headers.length; c++) {
          row.getCell(c + 1).value = mappedColIndices.has(c) ? (rowArray[c] ?? "") : "";
        }
      } else {
        // Existing row shifted down: restore every cell from its string snapshot so that
        // manually entered date strings (and any other text) are never erased.
        const snapshot = existingSnapshots[i - 1] ?? [];
        for (let c = 0; c < headers.length; c++) {
          row.getCell(c + 1).value = snapshot[c] ?? "";
        }
      }

      row.commit();
    }

    return { unmappedFields };
  }

  appendContact(values: WriteValues): void {
    const { unmappedFields } = this.appendMapped(SHEETS.contacts, CONTACTS_ALIASES, values);
    if (unmappedFields.length > 0) {
      console.warn(
        `  ⚠ Contacts has no column for: ${unmappedFields.join(", ")} (data dropped for those fields).`,
      );
    }
  }

  appendOutreach(values: WriteValues): void {
    const { unmappedFields } = this.appendMapped(SHEETS.outreachLog, OUTREACH_ALIASES, values);
    if (unmappedFields.length > 0) {
      console.warn(
        `  ⚠ Outreach Log has no column for: ${unmappedFields.join(", ")} (data dropped for those fields).`,
      );
    }
  }

  setQueueStatus(rowNumber: number, status: string): void {
    const ws = this.sheet(SHEETS.queue);
    const headers = this.headers(ws);
    const mapping = resolveMapping(headers, QUEUE_ALIASES);
    const idx = mapping.index["status"];
    if (idx === undefined || idx === -1) {
      console.warn("  ⚠ Research Queue has no Status column; cannot update queue status.");
      return;
    }
    ws.getRow(rowNumber).getCell(idx + 1).value = status;
  }

  async backup(): Promise<string> {
    await mkdir(this.backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = basename(this.path).replace(/\.xlsx$/i, "");
    const dest = join(this.backupDir, `${base}.${stamp}.xlsx`);
    await copyFile(this.path, dest);
    return dest;
  }

  async save(): Promise<void> {
    await this.wb.xlsx.writeFile(this.path);
  }
}
