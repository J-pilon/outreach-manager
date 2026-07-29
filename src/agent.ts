import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import type { ZodRawShape } from "zod";

import type { Config } from "./config.js";

/** Tools every step may use: web-only research + that step's structured-submit tool. */
const BASE_ALLOWED_TOOLS = ["WebSearch", "WebFetch"];

/** Hard block on anything that could touch the local filesystem or shell. */
const DISALLOWED_TOOLS = [
  "Bash",
  "Read",
  "Write",
  "Edit",
  "MultiEdit",
  "NotebookEdit",
  "Glob",
  "Grep",
  "Task",
  "TodoWrite",
];

function truncate(s: string, n = 80): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

export interface StructuredAgentStep {
  /** Human label for logs, e.g. "Research" or "Outreach". */
  label: string;
  /** System prompt (the step's safety/judgment boundary). */
  systemPrompt: string;
  /** The per-target user prompt for this step. */
  userPrompt: string;
  /** Name of the in-process submit tool that captures the deliverable. */
  submitToolName: string;
  /** Description shown to the model for the submit tool. */
  submitToolDescription: string;
  /** Zod raw shape defining the submit tool's input schema (== the step output). */
  submitToolShape: ZodRawShape;
}

/**
 * Run one structured agent step. The agent gathers evidence with
 * WebSearch/WebFetch and MUST finish by calling the in-process submit tool,
 * whose input schema IS the step's output shape. We capture that payload and
 * return it raw for the caller to validate.
 */
export async function runStructuredAgentStep(step: StructuredAgentStep, config: Config): Promise<unknown> {
  let captured: unknown = null;

  const fqSubmitTool = `mcp__enrichment__${step.submitToolName}`;

  const submitTool = tool(
    step.submitToolName,
    step.submitToolDescription,
    step.submitToolShape,
    async (args) => {
      captured = args;
      return { content: [{ type: "text", text: `${step.label} result recorded.` }] };
    },
  );

  const server = createSdkMcpServer({
    name: "enrichment",
    version: "1.0.0",
    tools: [submitTool],
  });

  const response = query({
    prompt: step.userPrompt,
    options: {
      model: config.model,
      systemPrompt: step.systemPrompt,
      allowedTools: [...BASE_ALLOWED_TOOLS, fqSubmitTool],
      disallowedTools: DISALLOWED_TOOLS,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      mcpServers: { enrichment: server },
      maxTurns: config.maxTurns,
      settingSources: [], // isolate from the user's CLAUDE.md / project settings
      cwd: process.cwd(),
    },
  });

  let resultSubtype = "";
  for await (const message of response) {
    if (message.type === "assistant") {
      logToolActivity(step, message.message);
    } else if (message.type === "result") {
      resultSubtype = message.subtype;
    }
  }

  if (captured === null) {
    throw new Error(
      `${step.label} agent finished without calling ${step.submitToolName} (result: ${resultSubtype || "unknown"}). ` +
        `Try raising MAX_TURNS, or check authentication / network.`,
    );
  }

  return captured;
}

/** Print concise progress so a (potentially slow) agent step is observable. */
function logToolActivity(step: StructuredAgentStep, message: { content?: unknown }): void {
  const content = message.content;
  if (!Array.isArray(content)) return;
  for (const block of content) {
    const b = block as { type?: string; name?: string; input?: Record<string, unknown> };
    if (b.type !== "tool_use") continue;
    if (b.name === "WebSearch") {
      const q = typeof b.input?.query === "string" ? b.input.query : "";
      console.error(`  · WebSearch: "${truncate(q)}"`);
    } else if (b.name === "WebFetch") {
      const u = typeof b.input?.url === "string" ? b.input.url : "";
      console.error(`  · WebFetch: ${truncate(u)}`);
    } else if (b.name?.endsWith(step.submitToolName) || b.name === step.submitToolName) {
      console.error(`  · ${step.submitToolName}`);
    }
  }
}
