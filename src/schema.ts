import { z } from "zod";

/**
 * Zod schemas are the single source of truth for the two-step enrichment
 * pipeline. Each step's agent is forced to submit an object matching one of
 * these shapes (via an in-process MCP tool whose input schema IS the shape),
 * and we re-validate the captured payload before it flows to the next step or
 * touches the workbook.
 *
 * Step 1 (research) produces a `ResearchResult`. Step 2 (outreach writing)
 * consumes that research and produces an `OutreachResult`. The CLI combines
 * both into an `EnrichmentResult` for writing.
 *
 * Uncertain fields are `.nullable()` on purpose: the agent must leave a field
 * `null` rather than guess. `email` is nullable for the same reason — never
 * invent an address.
 */

export const ConfidenceSchema = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof ConfidenceSchema>;

/** A single factual claim backed by a source. */
export const EvidenceSchema = z.object({
  claim: z.string().describe("A concrete factual claim used in the research data."),
  sourceUrl: z.string().describe("Public URL that supports this claim."),
  sourceTitle: z.string().describe("Human-readable title of the source page."),
});
export type Evidence = z.infer<typeof EvidenceSchema>;

/**
 * Step 1 output — structured research about ONE target, produced by the
 * career-outreach research assistant. No outreach message is drafted here.
 */
export const ResearchResultSchema = z.object({
  firstName: z.string().nullable().describe("Given name. null if not confidently known."),
  lastName: z.string().nullable().describe("Family name. null if not confidently known."),
  fullName: z.string().nullable().describe("Full name as it appears on public sources. null if unknown."),
  jobTitle: z.string().nullable().describe("Current job title. null if not confidently known."),
  roleType: z
    .string()
    .nullable()
    .describe(
      "Role bucket, e.g. 'Senior Software Engineer', 'Engineering Manager', 'Technical Founder', 'CEO', 'CTO', 'VP of Engineering', 'Product Lead'. null if unknown.",
    ),
  company: z.string().nullable().describe("Current employer/organization. null if unknown."),
  industry: z.string().nullable().describe("Industry/sector. null if unknown."),
  location: z.string().nullable().describe("City/region. null if unknown. Do NOT infer a precise address."),
  email: z
    .string()
    .nullable()
    .describe(
      "Verified, publicly-listed professional email found on a first-party public source. null unless found. NEVER guess or construct one.",
    ),
  emailConfidence: ConfidenceSchema.describe("Confidence in the email. Use 'low' when email is null."),
  linkedInUrl: z.string().nullable().describe("LinkedIn profile URL. Preserve the supplied URL verbatim when given."),
  websiteUrl: z.string().nullable().describe("Personal or primary website URL. null if none found."),
  githubUrl: z.string().nullable().describe("GitHub profile URL. null if none found."),
  otherPublicUrls: z
    .array(z.string())
    .describe("Other relevant first-party public URLs (talks, interviews, posts, articles, repos)."),
  identityConfidence: ConfidenceSchema.describe("Confidence that all sources refer to the same person as the target."),
  companySummary: z
    .string()
    .nullable()
    .describe("Concise summary of the company's product, industry, customers, and technical focus. null if unknown."),
  targetProfessionalSummary: z
    .string()
    .nullable()
    .describe("Concise summary of the target's current role, responsibilities, and public professional work."),
  relevantCompanySignals: z
    .array(z.string())
    .describe("Evidence-backed signals about the company (product, industry, customers, milestones)."),
  relevantTechnicalSignals: z
    .array(z.string())
    .describe("Evidence-backed technical signals (technologies, frameworks, architecture, engineering challenges)."),
  relevantHiringOrGrowthSignals: z
    .array(z.string())
    .describe("Evidence-backed hiring or growth signals (open roles, funding, expansion, partnerships)."),
  whyThisPerson: z
    .string()
    .describe(
      "Why this person is a good outreach target for a software developer seeking work. Specific, professional, not generic.",
    ),
  suggestedPersonalizationAngles: z
    .array(z.string())
    .describe("Concise, factual, evidence-backed angles the outreach writer can use for personalization."),
  warnings: z
    .array(z.string())
    .describe("Caveats, ambiguities, conflicting sources, or fields left null and why."),
  evidence: z
    .array(EvidenceSchema)
    .describe("Source-backed evidence for every important factual claim about the person."),
});
export type ResearchResult = z.infer<typeof ResearchResultSchema>;

/**
 * Step 2 output — a personalized outreach draft produced by the outreach
 * writer from the structured research result.
 */
export const OutreachResultSchema = z.object({
  fullName: z.string().nullable().describe("Full name of the target. null if unknown."),
  jobTitle: z.string().nullable().describe("Current job title of the target. null if unknown."),
  company: z.string().nullable().describe("Target's company. null if unknown."),
  preferredChannel: z
    .string()
    .describe("The channel the draft is written for, e.g. 'Email', 'LinkedIn'. Matches available contact info."),
  outreachPurpose: z.string().describe("The concrete purpose of this outreach, tied to the outreach goal."),
  subjectOrTopic: z
    .string()
    .describe("A short subject line (for email) or the single topic/angle the message centers on."),
  messageVariant: z.string().describe("A short label for this draft variant, e.g. 'warm-intro-v1'."),
  personalizationUsed: z
    .string()
    .describe("The specific, evidence-backed personalization detail actually used in the message."),
  message: z
    .string()
    .describe("The full outreach draft. MUST be under 130 words, factual, with exactly ONE low-friction call to action."),
  callToAction: z.string().describe("The single, clear, low-friction call to action. Must match the message."),
  warnings: z
    .array(z.string())
    .describe("Caveats about the draft, e.g. missing channel info, uncertainty, or length."),
});
export type OutreachResult = z.infer<typeof OutreachResultSchema>;

/**
 * The raw shapes (objects of Zod types) passed to the Agent SDK `tool()`
 * helper. Keep these as literal shapes so the SDK can derive each tool's JSON
 * schema.
 */
export const researchToolShape = ResearchResultSchema.shape;
export const outreachToolShape = OutreachResultSchema.shape;

/** Combined result the CLI writes to the workbook (research + outreach draft). */
export interface EnrichmentResult {
  research: ResearchResult;
  outreach: OutreachResult;
}

/**
 * A queue row as read from the sheet (already mapped from headers to field
 * keys, values are raw strings). Validated before research runs.
 */
export const QueueItemSchema = z.object({
  targetId: z.string().min(1, "Target ID is required"),
  linkedInUrl: z.string().default(""),
  companyUrl: z.string().default(""),
  additionalSourceUrls: z.string().default(""),
  knownName: z.string().default(""),
  outreachGoal: z.string().default(""),
  preferredChannel: z.string().default(""),
  status: z.string().default(""),
  /** 1-based row number in the Research Queue sheet, for status updates. */
  rowNumber: z.number().int().positive(),
});
export type QueueItem = z.infer<typeof QueueItemSchema>;

/** Split a free-text "additional source URLs" cell into individual URLs. */
export function splitSourceUrls(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter((s) => /^https?:\/\//i.test(s));
}

/** Count words in the outreach message (for the <130-word check). */
export function wordCount(text: string): number {
  const t = text.trim();
  return t.length === 0 ? 0 : t.split(/\s+/).length;
}
