/**
 * Storage abstraction. The enrichment pipeline (research + mapping + CLI) only
 * ever depends on this interface, never on a concrete backend. Today the only
 * implementation is `XlsxStore` (a local .xlsx). A `GoogleSheetsStore` can be
 * added later (see store/googleSheetsStore.ts) without touching the rest of the
 * code.
 */

export type WriteValues = Record<string, string | null>;

export interface RawQueueRow {
  targetId: string;
  linkedInUrl: string;
  companyUrl: string;
  additionalSourceUrls: string;
  knownName: string;
  outreachGoal: string;
  preferredChannel: string;
  status: string;
  /** 1-based row number in the Research Queue sheet. */
  rowNumber: number;
}

export interface DuplicateProbe {
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  email: string | null;
  linkedInUrl: string | null;
}

export interface DuplicateMatch {
  reason: "linkedin" | "email" | "name+company";
  rowNumber: number;
  display: string;
}

export interface ResolvedFieldMapping {
  field: string;
  /** Header label found for this field, or null if unmatched. */
  header: string | null;
  /** 1-based column number, or null if unmatched. */
  column: number | null;
}

export interface SheetInspection {
  sheet: string;
  headers: string[];
  resolved: ResolvedFieldMapping[];
  unmatched: string[];
}

export interface SheetStore {
  /** Read the workbook/document into memory. */
  load(): Promise<void>;
  /** Headers + resolved field mapping for each tab (for --inspect and startup warnings). */
  inspect(): SheetInspection[];
  /** All Research Queue rows, mapped to field keys. */
  readQueue(): RawQueueRow[];
  /** Probable-duplicate check against existing Contacts rows. */
  findDuplicateContact(probe: DuplicateProbe): DuplicateMatch | null;
  /** Append one row to Contacts (values keyed by Contacts field keys). */
  appendContact(values: WriteValues): void;
  /** Append one row to Outreach Log (values keyed by Outreach field keys). */
  appendOutreach(values: WriteValues): void;
  /** Set the Status cell for a Research Queue row. */
  setQueueStatus(rowNumber: number, status: string): void;
  /** Create a timestamped snapshot before any write. Returns the snapshot location. */
  backup(): Promise<string>;
  /** Persist all changes. */
  save(): Promise<void>;
}
