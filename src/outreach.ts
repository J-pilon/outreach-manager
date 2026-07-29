import { runStructuredAgentStep } from "./agent.js";
import type { Config } from "./config.js";
import { buildOutreachPrompt, OUTREACH_SYSTEM_PROMPT } from "./prompts.js";
import {
  outreachToolShape,
  OutreachResultSchema,
  wordCount,
  type OutreachResult,
  type QueueItem,
  type ResearchResult,
} from "./schema.js";

const SUBMIT_TOOL_NAME = "submit_enrichment";

/**
 * Step 2 — run the outreach-writing agent for one target. It receives the
 * structured research from step 1 and MUST finish by calling `submit_enrichment`,
 * whose input schema IS our OutreachResult shape. We re-validate the captured
 * payload before returning it to the CLI.
 */
export async function runOutreach(
  item: QueueItem,
  research: ResearchResult,
  config: Config,
): Promise<OutreachResult> {
  const captured = await runStructuredAgentStep(
    {
      label: "Outreach",
      systemPrompt: OUTREACH_SYSTEM_PROMPT,
      userPrompt: buildOutreachPrompt(item, research),
      submitToolName: SUBMIT_TOOL_NAME,
      submitToolDescription:
        "Submit the final structured outreach draft. Call this exactly once when the draft is complete. This tool call is the deliverable.",
      submitToolShape: outreachToolShape,
    },
    config,
  );

  const parsed = OutreachResultSchema.safeParse(captured);
  if (!parsed.success) {
    throw new Error(`Outreach output failed validation:\n${parsed.error.message}`);
  }

  // Enforce the <130-word draft as a non-fatal warning (the human reviews drafts).
  const words = wordCount(parsed.data.message);
  if (words >= 130) {
    parsed.data.warnings.push(
      `Outreach draft is ${words} words (target: under 130). Trim before sending.`,
    );
  }

  return parsed.data;
}
