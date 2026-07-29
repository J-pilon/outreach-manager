/**
 * Column mapping: the CLI never hard-codes column positions. At runtime it reads
 * each tab's header row and resolves output fields -> column index by header name
 * using the editable alias tables below. This is what lets the same code work
 * against the seeded local .xlsx today and the user's real (Google) sheet later,
 * even if their column labels differ slightly.
 *
 * To support a different header label, just add it to the relevant alias list.
 */

export type FieldKey = string;

/** Aliases accepted for each Research Queue field (read side). */
export const QUEUE_ALIASES: Record<FieldKey, string[]> = {
  targetId: ["Target ID", "TargetID", "ID", "Target"],
  linkedInUrl: ["LinkedIn URL", "LinkedIn", "LinkedIn Profile", "LinkedIn Link"],
  companyUrl: ["Company URL", "Company Website", "Website", "Company Site"],
  additionalSourceUrls: ["Additional Source URLs", "Source URLs", "Sources", "Other URLs", "Additional Sources"],
  knownName: ["Known Name", "Name", "Full Name", "Contact Name"],
  outreachGoal: ["Outreach Goal", "Goal", "Objective"],
  preferredChannel: ["Preferred Channel", "Channel", "Outreach Channel"],
  status: ["Status", "Queue Status", "State"],
};

/** Aliases accepted for each Contacts field (write side). */
export const CONTACTS_ALIASES: Record<FieldKey, string[]> = {
  targetId: ["Target ID", "TargetID", "ID", "Target"],
  firstName: ["First Name", "FirstName", "Given Name", "First"],
  lastName: ["Last Name", "LastName", "Surname", "Family Name", "Last"],
  jobTitle: ["Job Title", "Title", "Position", "Role"],
  roleType: ["Role Type", "RoleType", "Function", "Seniority", "Persona"],
  company: ["Company", "Organization", "Employer", "Org"],
  industry: ["Industry", "Sector", "Vertical"],
  location: ["Location", "City", "Region", "Geo"],
  email: ["Email", "Email Address", "E-mail"],
  linkedInUrl: ["LinkedIn URL", "LinkedIn", "LinkedIn Profile", "LinkedIn Link"],
  whyThisPerson: ["Why This Person", "Why", "Relevance", "Rationale"],
  personalizationNotes: ["Personalization Notes", "Personalization", "Hooks"],
  identityConfidence: ["Identity Confidence", "Identity Conf", "ID Confidence"],
  jobInfoConfidence: ["Job Info Confidence", "Job Confidence", "Role Confidence"],
  emailConfidence: ["Email Confidence", "Email Conf"],
  warnings: ["Warnings", "Caveats", "Flags"],
  draftMessage: ["Draft Message", "Draft", "Message Draft"],
  researchSources: ["Research Sources", "Sources", "Source URLs", "Evidence URLs"],
  reviewStatus: ["Review Status", "Review", "QA Status"],
  enrichedAt: ["Enriched At", "Enriched", "Updated At", "Timestamp", "Created At"],
};

/** Aliases accepted for each Outreach Log field (write side). */
export const OUTREACH_ALIASES: Record<FieldKey, string[]> = {
  targetId: ["Target ID", "TargetID", "ID", "Target"],
  channel: ["Channel", "Preferred Channel", "Outreach Channel"],
  purpose: ["Purpose", "Goal", "Objective"],
  subject: ["Subject", "Subject Line"],
  topic: ["Topic", "Angle", "Theme"],
  variant: ["Variant", "Version", "Draft Variant"],
  personalizationUsed: ["Personalization Used", "Personalization", "Hook Used"],
  callToAction: ["Call To Action", "CTA", "Ask"],
  message: ["Message", "Body", "Outreach Message"],
  draftMessage: ["Draft Message", "Draft", "Message Draft"],
  researchSources: ["Research Sources", "Sources", "Source URLs", "Evidence URLs"],
  reviewStatus: ["Review Status", "Review", "QA Status"],
  createdAt: ["Created At", "Created", "Timestamp", "Logged At", "Date"],
};

/** Required read columns per sheet — missing these is an error, not a warning. */
export const REQUIRED_QUEUE_FIELDS: FieldKey[] = ["targetId", "status"];

export function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export interface ResolvedMapping {
  /** fieldKey -> 0-based column index, or -1 if no matching header was found. */
  index: Record<FieldKey, number>;
  /** fieldKeys that had no matching header. */
  unmatched: FieldKey[];
}

/**
 * Resolve fieldKey -> column index for a given header row and alias table.
 */
export function resolveMapping(headers: string[], aliases: Record<FieldKey, string[]>): ResolvedMapping {
  const normalizedHeaders = headers.map(normalizeHeader);
  const index: Record<FieldKey, number> = {};
  const unmatched: FieldKey[] = [];

  for (const [field, candidates] of Object.entries(aliases)) {
    let found = -1;
    for (const candidate of candidates) {
      const target = normalizeHeader(candidate);
      const at = normalizedHeaders.indexOf(target);
      if (at !== -1) {
        found = at;
        break;
      }
    }
    index[field] = found;
    if (found === -1) unmatched.push(field);
  }

  return { index, unmatched };
}
