# outreach-manager

A small local CLI that enriches outreach targets. You drop a target into a
`Research Queue` sheet; the tool researches the person from **public** web
sources, generates structured contact + outreach data, and appends **reviewable
draft rows** to `Contacts` and `Outreach Log`.

It **never sends outreach**, **never guesses** missing facts, and **never invents
an email address**. Everything it writes is a draft marked `Needs Review`.

## How it works

```
Research Queue row ──► research agent (WebSearch + WebFetch) ──► validated result
                                                                      │
                          backup ──► dedup check ──► append Contacts + Outreach Log
                                                       set queue Status = Review
```

- **Research** runs through the **Claude Agent SDK** (`@anthropic-ai/claude-agent-sdk`).
  The agent uses the built-in `WebSearch`/`WebFetch` tools and is forced to finish by
  calling an in-process tool whose schema *is* the required output object — so the
  result is always structured and schema-valid (re-validated with Zod before any write).
- The **system prompt** ([src/prompts.ts](src/prompts.ts)) is the safety boundary:
  confirm same-person identity, prefer first-party/recent sources, record evidence
  (claim + source URL + title) for every important claim, leave uncertain fields
  `null`, never invent an email, never derive private/sensitive data, keep the draft
  under 130 words with one low-friction call to action, and never scrape authenticated
  LinkedIn pages (the supplied LinkedIn URL is preserved verbatim).
- **Storage today is a local `.xlsx`** ([src/store/xlsxStore.ts](src/store/xlsxStore.ts)).
  See [Google Sheets (deferred)](#google-sheets-deferred) below.

## Setup

```bash
npm install
cp .env.example .env        # optional; defaults work out of the box
npm run seed                # creates outreach.xlsx with the 3 tabs + 2 test rows
```

### Authentication (for the research agent)

The Agent SDK reuses your local Claude Code session automatically — if you are
logged into Claude Code, **no API key is needed**. Otherwise set an API key:

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

## Usage

```bash
npm run enrich -- --target R-0001     # research + draft one target
npm run enrich -- --all-ready         # process every queue row with Status = "Ready"
npm run enrich -- --inspect           # show discovered headers + field mapping, then exit
npm run enrich -- --target R-0001 --force   # append even if a probable duplicate exists
npm run enrich -- --help
```

Per target the tool: writes a **timestamped backup** to `backups/`, researches,
checks for a **probable duplicate** contact, and (if clear) appends one row to
`Contacts` and one to `Outreach Log`, sets `Review Status = Needs Review`, puts the
full message in `Draft Message`, all source URLs in `Research Sources`, and sets the
queue row's `Status` to `Review`.

### Duplicate handling

Before appending, the tool checks existing `Contacts` for a probable match on
**LinkedIn URL**, **email**, or **name + company**. If one is found it **skips and
reports** rather than overwriting. Re-run with `--force` to append anyway. The tool
never overwrites an existing contact.

## Column mapping (works with your column layout)

Columns are resolved **by header name at runtime**, never by fixed position. The
field → header mapping (with aliases) lives in [src/mapping.ts](src/mapping.ts) and
is easy to edit. Run `--inspect` to see exactly how each field resolves against your
current headers; any field with no matching column is reported (and its data is
skipped) rather than crashing.

## Configuration

Set in `.env` or the environment (see [.env.example](.env.example)):

| Var | Default | Meaning |
|---|---|---|
| `WORKBOOK_PATH` | `./outreach.xlsx` | Local workbook to read/write |
| `OUTREACH_MODEL` | `claude-sonnet-4-6` | Research model (`claude-opus-4-8`, `claude-haiku-4-5`, …) |
| `MAX_TURNS` | `24` | Max agent turns (web round-trips) before cutoff |

## Test data

`npm run seed` writes two fabricated queue rows:

- **R-0001** — a real, well-documented public professional → real, source-backed
  research (email typically left `null` because no first-party address is public).
- **R-0002** — a fully fictional person with reserved `.example.com` URLs →
  demonstrates the never-guess path: `null` fields, `low` confidence, explicit
  warnings, no invented email.

## <a name="google-sheets-deferred"></a>Google Sheets (deferred)

The real destination is an existing **Google Sheets** document with the same three
tabs. The Sheets API integration is **intentionally deferred** — the project runs
against a local `.xlsx` for now so it can be developed and tested without Google
credentials. The storage layer sits behind a `SheetStore` interface
([src/store/types.ts](src/store/types.ts)); adding Google support means implementing
[src/store/googleSheetsStore.ts](src/store/googleSheetsStore.ts) (service-account
auth, `spreadsheets.values.get/append/update`, optional Drive-copy backups) and
selecting it in [src/config.ts](src/config.ts) — no changes to the research, mapping,
or CLI code. Because columns are resolved by header name, your real Sheet's layout is
tolerated as-is.

## Limitations

- Local prototype: no database, no web UI, **no auto-send** (drafts only).
- Research quality depends on public availability; the agent leaves fields `null`
  rather than guessing.
- ExcelJS preserves common styles/formulas on round-trip, but not every advanced
  feature (pivots/charts/macros may not survive perfectly).
- Drafts may contain bracketed placeholders (e.g. `[your product]`) when the queue's
  outreach goal omits a concrete detail — by design, the agent will not invent it.
  Richer `Outreach Goal` text yields more complete drafts.
