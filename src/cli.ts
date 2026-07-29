import { parseArgs } from "node:util";

import {
  loadConfig,
  QUEUE_STATUS_READY,
  QUEUE_STATUS_REVIEW,
  REVIEW_STATUS,
} from "./config.js";
import { QueueItemSchema, splitSourceUrls, wordCount, type EnrichmentResult, type QueueItem } from "./schema.js";
import { runResearch } from "./research.js";
import { runOutreach } from "./outreach.js";
import { XlsxStore } from "./store/xlsxStore.js";
import type { DuplicateProbe, SheetStore, WriteValues } from "./store/types.js";

const HELP = `outreach-manager — enrich outreach targets into reviewable draft rows

Usage:
  npm run enrich -- --target R-0001       Research and draft one target
  npm run enrich -- --all-ready           Process every queue row with Status = "${QUEUE_STATUS_READY}"
  npm run enrich -- --inspect             Print discovered headers + field mapping, then exit

Flags:
  --target <id>   Target ID to enrich
  --all-ready     Enrich all rows whose Status is "${QUEUE_STATUS_READY}"
  --force         Append even if a probable duplicate contact exists (never overwrites)
  --inspect       Show header/column mapping for all three tabs and exit
  -h, --help      Show this help

Never sends outreach. Always writes a timestamped backup before modifying the workbook.`;

function nz(s: string | null | undefined): string {
  return s == null ? "" : s;
}

function allWarnings(result: EnrichmentResult): string[] {
  return [...result.research.warnings, ...result.outreach.warnings];
}

function collectSources(item: QueueItem, result: EnrichmentResult): string {
  const r = result.research;
  const urls: string[] = [];
  for (const e of r.evidence) if (e.sourceUrl) urls.push(e.sourceUrl.trim());
  if (r.websiteUrl) urls.push(r.websiteUrl.trim());
  if (r.githubUrl) urls.push(r.githubUrl.trim());
  for (const u of r.otherPublicUrls) if (u) urls.push(u.trim());
  for (const s of splitSourceUrls(item.additionalSourceUrls)) urls.push(s);
  if (item.companyUrl) urls.push(item.companyUrl.trim());
  const seen = new Set<string>();
  const out: string[] = [];
  for (const u of urls) {
    const key = u.toLowerCase();
    if (u && !seen.has(key)) {
      seen.add(key);
      out.push(u);
    }
  }
  return out.join("\n");
}

function buildContactValues(item: QueueItem, result: EnrichmentResult, now: string): WriteValues {
  const r = result.research;
  return {
    targetId: item.targetId,
    firstName: nz(r.firstName),
    lastName: nz(r.lastName),
    jobTitle: nz(r.jobTitle),
    roleType: nz(r.roleType),
    company: nz(r.company),
    industry: nz(r.industry),
    location: nz(r.location),
    email: nz(r.email),
    // Preserve the supplied LinkedIn URL when present.
    linkedInUrl: item.linkedInUrl || nz(r.linkedInUrl),
    whyThisPerson: r.whyThisPerson,
    personalizationNotes: r.suggestedPersonalizationAngles.join("; "),
    identityConfidence: r.identityConfidence,
    emailConfidence: r.emailConfidence,
    warnings: allWarnings(result).join("; "),
    draftMessage: result.outreach.message,
    researchSources: collectSources(item, result),
    reviewStatus: REVIEW_STATUS,
    enrichedAt: now,
  };
}

function buildOutreachValues(item: QueueItem, result: EnrichmentResult, now: string): WriteValues {
  const o = result.outreach;
  return {
    targetId: item.targetId,
    channel: item.preferredChannel || o.preferredChannel,
    purpose: o.outreachPurpose,
    subject: o.subjectOrTopic,
    topic: o.subjectOrTopic,
    variant: o.messageVariant,
    personalizationUsed: o.personalizationUsed,
    callToAction: o.callToAction,
    message: o.message,
    draftMessage: o.message,
    researchSources: collectSources(item, result),
    reviewStatus: REVIEW_STATUS,
    createdAt: now,
  };
}

function probeFrom(item: QueueItem, result: EnrichmentResult): DuplicateProbe {
  const r = result.research;
  return {
    firstName: r.firstName,
    lastName: r.lastName,
    company: r.company,
    email: r.email,
    linkedInUrl: item.linkedInUrl || r.linkedInUrl,
  };
}

function printInspection(store: SheetStore): void {
  console.log("Header / column mapping:\n");
  for (const sheet of store.inspect()) {
    console.log(`▸ ${sheet.sheet}`);
    console.log(`  headers: ${sheet.headers.length ? sheet.headers.join(" | ") : "(none)"}`);
    for (const r of sheet.resolved) {
      const where = r.column ? `col ${r.column} ("${r.header}")` : "— NO MATCHING COLUMN —";
      console.log(`    ${r.field.padEnd(22)} → ${where}`);
    }
    if (sheet.unmatched.length) {
      console.log(`  ⚠ unmatched fields: ${sheet.unmatched.join(", ")}`);
    }
    console.log("");
  }
}

function printSummary(item: QueueItem, result: EnrichmentResult, opts: { wrote: boolean; dupNote?: string }): void {
  const r = result.research;
  const name =
    [r.firstName, r.lastName].filter(Boolean).join(" ") || r.fullName || item.knownName || "(name unresolved)";
  const words = wordCount(result.outreach.message);
  console.log(`  Person:      ${name}${r.jobTitle ? ` — ${r.jobTitle}` : ""}${r.company ? ` @ ${r.company}` : ""}`);
  console.log(
    `  Confidence:  identity=${r.identityConfidence}  email=${r.emailConfidence}`,
  );
  console.log(`  Email:       ${r.email ?? "(none — not inventing one)"}`);
  console.log(`  Evidence:    ${r.evidence.length} source-backed claim(s)`);
  const warnings = allWarnings(result);
  if (warnings.length) {
    console.log(`  Warnings:`);
    for (const w of warnings) console.log(`    - ${w}`);
  }
  console.log(`  Draft (${words}w): ${result.outreach.message.replace(/\s+/g, " ").slice(0, 160)}${result.outreach.message.length > 160 ? "…" : ""}`);
  if (opts.dupNote) console.log(`  Duplicate:   ${opts.dupNote}`);
  console.log(`  Written:     ${opts.wrote ? "Contacts + Outreach Log (Review Status = Needs Review)" : "NO (skipped)"}`);
}

async function enrichOne(
  store: SheetStore,
  config: ReturnType<typeof loadConfig>,
  raw: QueueItem,
  force: boolean,
): Promise<boolean> {
  console.log(`\n=== ${raw.targetId}${raw.knownName ? ` (${raw.knownName})` : ""} ===`);
  console.log(`  Step 1/2 · Researching… (model + web search; this can take a minute)`);

  const research = await runResearch(raw, config);

  console.log(`  Step 2/2 · Writing personalized outreach draft…`);
  const outreach = await runOutreach(raw, research, config);

  const result: EnrichmentResult = { research, outreach };

  const dup = store.findDuplicateContact(probeFrom(raw, result));
  if (dup && !force) {
    printSummary(raw, result, {
      wrote: false,
      dupNote: `probable match on ${dup.reason} (Contacts row ${dup.rowNumber}: ${dup.display}). Re-run with --force to append anyway.`,
    });
    return false;
  }

  const now = new Date().toISOString();
  store.appendContact(buildContactValues(raw, result, now));
  store.appendOutreach(buildOutreachValues(raw, result, now));
  store.setQueueStatus(raw.rowNumber, QUEUE_STATUS_REVIEW);
  await store.save();

  printSummary(raw, result, {
    wrote: true,
    dupNote: dup ? `forced append despite match on ${dup.reason} (row ${dup.rowNumber})` : undefined,
  });
  return true;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      "all-ready": { type: "boolean", default: false },
      force: { type: "boolean", default: false },
      inspect: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    console.log(HELP);
    return;
  }

  const config = loadConfig();
  const store = new XlsxStore(config.workbookPath, config.backupDir);
  await store.load();

  if (values.inspect) {
    printInspection(store);
    return;
  }

  const queue = store.readQueue();

  // Resolve which rows to process.
  let targets: QueueItem[];
  if (values.target) {
    const found = queue.filter((r) => r.targetId === values.target);
    if (found.length === 0) {
      throw new Error(`Target "${values.target}" not found in Research Queue.`);
    }
    targets = found.map((r) => QueueItemSchema.parse(r));
  } else if (values["all-ready"]) {
    targets = queue
      .filter((r) => r.status.trim().toLowerCase() === QUEUE_STATUS_READY.toLowerCase())
      .map((r) => QueueItemSchema.parse(r));
    if (targets.length === 0) {
      console.log(`No queue rows with Status = "${QUEUE_STATUS_READY}".`);
      return;
    }
  } else {
    console.log(HELP);
    throw new Error("Specify --target <id>, --all-ready, or --inspect.");
  }

  // Always snapshot before any modification.
  const backupPath = await store.backup();
  console.log(`Backup written: ${backupPath}`);

  let wrote = 0;
  let skipped = 0;
  let failed = 0;

  for (const item of targets) {
    try {
      const didWrite = await enrichOne(store, config, item, Boolean(values.force));
      if (didWrite) wrote++;
      else skipped++;
    } catch (err) {
      failed++;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`  ✗ ${item.targetId} failed: ${msg}`);
      if (targets.length === 1) throw err; // single-target run: surface the failure
    }
  }

  console.log(`\nDone. Wrote ${wrote}, skipped ${skipped}, failed ${failed}.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`\nError: ${msg}`);
  process.exitCode = 1;
});
