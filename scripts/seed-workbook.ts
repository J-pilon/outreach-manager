/**
 * Creates a local outreach.xlsx that mirrors the user's Google Sheet tabs
 * (Contacts, Outreach Log, Research Queue) and seeds two fabricated queue rows
 * for end-to-end testing:
 *   - R-0001: a real, well-documented public professional (proves real, cited research).
 *   - R-0002: a fully fictional person with .example.com URLs (proves the never-guess path).
 *
 * Header rows are styled so we can confirm formatting survives the enrich round-trip.
 */
import { resolve } from "node:path";
import ExcelJS from "exceljs";

import { SHEETS } from "../src/config.js";

const QUEUE_HEADERS = [
  "Target ID",
  "LinkedIn URL",
  "Company URL",
  "Additional Source URLs",
  "Known Name",
  "Outreach Goal",
  "Preferred Channel",
  "Status",
];

const CONTACTS_HEADERS = [
  "Target ID",
  "First Name",
  "Last Name",
  "Job Title",
  "Role Type",
  "Company",
  "Industry",
  "Location",
  "Email",
  "LinkedIn URL",
  "Why This Person",
  "Personalization Notes",
  "Identity Confidence",
  "Job Info Confidence",
  "Email Confidence",
  "Warnings",
  "Draft Message",
  "Research Sources",
  "Review Status",
  "Enriched At",
];

const OUTREACH_HEADERS = [
  "Target ID",
  "Channel",
  "Purpose",
  "Subject",
  "Topic",
  "Variant",
  "Personalization Used",
  "Call To Action",
  "Message",
  "Draft Message",
  "Research Sources",
  "Review Status",
  "Created At",
  "1st Outreach Date",
  "2nd Outreach Date",
  "3rd Outreach Date",
  "4th Outreach Date",
  "5th Outreach Date",
  "6th Outreach Date",
  "7th Outreach Date",
];

const QUEUE_ROWS: string[][] = [
  [
    "R-0001",
    "", // LinkedIn URL intentionally blank → forces non-LinkedIn public research
    "https://vercel.com",
    "https://rauchg.com\nhttps://github.com/rauchg",
    "Guillermo Rauch",
    "Open a conversation about a possible design-partner / integration relationship between our developer tooling and Vercel.",
    "Email",
    "Ready",
  ],
  [
    "R-0002",
    "https://www.linkedin.com/in/jordan-pemberton-quayle-9f3a2b",
    "https://www.nimbusfraytech.example.com",
    "https://www.nimbusfraytech.example.com/team/jordan",
    "Jordan Pemberton-Quayle",
    "Discuss a pilot of our analytics platform with their data team.",
    "LinkedIn",
    "Ready",
  ],
];

function styleHeader(ws: ExcelJS.Worksheet, headers: string[]): void {
  ws.addRow(headers);
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
  headerRow.alignment = { vertical: "middle" };
  headerRow.height = 18;
  headers.forEach((h, i) => {
    ws.getColumn(i + 1).width = Math.min(Math.max(h.length + 4, 14), 48);
  });
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

async function main(): Promise<void> {
  const out = resolve(process.cwd(), process.env.WORKBOOK_PATH ?? "./outreach.xlsx");
  const wb = new ExcelJS.Workbook();
  wb.creator = "outreach-manager seed";
  wb.created = new Date(0); // deterministic; avoids noisy diffs

  const queue = wb.addWorksheet(SHEETS.queue);
  styleHeader(queue, QUEUE_HEADERS);
  for (const row of QUEUE_ROWS) queue.addRow(row);

  const contacts = wb.addWorksheet(SHEETS.contacts);
  styleHeader(contacts, CONTACTS_HEADERS);

  const outreach = wb.addWorksheet(SHEETS.outreachLog);
  styleHeader(outreach, OUTREACH_HEADERS);

  await wb.xlsx.writeFile(out);
  console.log(`Seeded workbook: ${out}`);
  console.log(`  Tabs: ${SHEETS.queue}, ${SHEETS.contacts}, ${SHEETS.outreachLog}`);
  console.log(`  Queue rows: R-0001 (real public figure), R-0002 (fictional)`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
