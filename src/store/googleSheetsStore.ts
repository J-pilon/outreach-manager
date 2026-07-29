/**
 * DEFERRED: Google Sheets backend.
 *
 * The real destination is an existing Google Sheets document with three tabs
 * (`Contacts`, `Outreach Log`, `Research Queue`). Google Sheets API integration
 * is intentionally NOT implemented yet — the project currently runs against a
 * local .xlsx via `XlsxStore`. This file is a placeholder that documents exactly
 * how the Sheets backend slots into the existing `SheetStore` interface so it can
 * be added later without changing research/mapping/CLI code.
 *
 * To implement (future work):
 *   1. `npm i googleapis`
 *   2. Auth via a service account:
 *        const auth = new google.auth.GoogleAuth({
 *          keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS,
 *          scopes: [
 *            "https://www.googleapis.com/auth/spreadsheets",
 *            "https://www.googleapis.com/auth/drive",   // only if doing Drive-copy backups
 *          ],
 *        });
 *        const sheets = google.sheets({ version: "v4", auth });
 *      Share the spreadsheet with the service-account email (Editor).
 *   3. Map the `SheetStore` methods to the API:
 *        - load()            -> no-op (or prefetch via spreadsheets.get)
 *        - inspect()         -> spreadsheets.values.get(range: "<tab>!1:1"), reuse mapping.ts
 *        - readQueue()       -> spreadsheets.values.get(range: "Research Queue")
 *        - findDuplicate...  -> spreadsheets.values.get(range: "Contacts"), same compare logic
 *        - appendContact()   -> spreadsheets.values.append({
 *                                 range: "Contacts!A1",
 *                                 valueInputOption: "USER_ENTERED",
 *                                 insertDataOption: "INSERT_ROWS",
 *                                 requestBody: { values: [rowArray] } })
 *        - appendOutreach()  -> same against "Outreach Log"
 *        - setQueueStatus()  -> spreadsheets.values.update({ range: "Research Queue!<col><row>" })
 *        - backup()          -> drive.files.copy(...) to a timestamped name, OR an
 *                               in-doc tab duplicate, OR a local export (per chosen policy)
 *        - save()            -> no-op (Sheets writes are immediate)
 *
 * Column access stays header-based via mapping.ts, so the user's real column
 * labels are tolerated.
 *
 * Required env (future): SPREADSHEET_ID, GOOGLE_APPLICATION_CREDENTIALS.
 */

import type { SheetStore } from "./types.js";

export function createGoogleSheetsStore(): SheetStore {
  throw new Error(
    "GoogleSheetsStore is not implemented yet. Set backend to 'xlsx' (default). " +
      "See src/store/googleSheetsStore.ts for the implementation outline.",
  );
}
