import { runStructuredAgentStep } from "./agent.js";
import type { Config } from "./config.js";
import { buildResearchPrompt, RESEARCH_SYSTEM_PROMPT } from "./prompts.js";
import {
  researchToolShape,
  ResearchResultSchema,
  type QueueItem,
  type ResearchResult,
} from "./schema.js";

const SUBMIT_TOOL_NAME = "submit_research";

/**
 * Step 1 — run the research agent for one target. The agent gathers evidence
 * with WebSearch/WebFetch and MUST finish by calling `submit_research`, whose
 * input schema IS our ResearchResult shape. We re-validate the captured payload
 * before returning it for the outreach-writing step.
 */
export async function runResearch(item: QueueItem, config: Config): Promise<ResearchResult> {
  const captured = await runStructuredAgentStep(
    {
      label: "Research",
      systemPrompt: RESEARCH_SYSTEM_PROMPT,
      userPrompt: buildResearchPrompt(item),
      submitToolName: SUBMIT_TOOL_NAME,
      submitToolDescription:
        "Submit the final structured research result about the target. Call this exactly once when research is complete. This tool call is the deliverable. Do NOT draft an outreach message.",
      submitToolShape: researchToolShape,
    },
    config,
  );

  const parsed = ResearchResultSchema.safeParse(captured);
  if (!parsed.success) {
    throw new Error(`Research output failed validation:\n${parsed.error.message}`);
  }

  return parsed.data;
}
