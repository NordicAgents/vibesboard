import { type VibeAgent } from "@vibesboard/contracts";
import { isPermittedAgentFileKey } from "@vibesboard/adapter-s3";
import { createRetriever } from "@vibesboard/retrieval";
import {
  buildToolKit,
  type ToolExecutionContext,
  type ToolKit,
} from "./tools/index.ts";
import { injectActionTools } from "./actions/registry.ts";

export interface ContextBuildResult {
  contextText: string;
  toolkit: ToolKit;
  sources: string[];
  hasFileOverflow: boolean;
  dispose: () => Promise<void>;
}

/**
 * Assemble agent context by delegating file retrieval to the automatic file budget,
 * then loading source URLs and building the pruned toolkit.
 */
export async function buildAgentContext(
  agent: VibeAgent,
  toolContext?: ToolExecutionContext,
  query = "",
): Promise<ContextBuildResult> {
  // Defence in depth against a poisoned fileKeys array: never retrieve (and
  // thus never read into the model context) a key not bound to this exact
  // agent. This path is reachable anonymously via public chat, so it is the
  // last line before another agent's document could be exfiltrated.
  const tenantId = agent.tenantId ?? "";
  // Only legacy RAG used the File search switch to gate document access.
  const disabled =
    agent.retrievalStrategy === "rag" &&
    !agent.tools.some((t) => t.type === "builtin:file_search");
  const safeFileKeys = disabled
    ? []
    : (agent.fileKeys ?? []).filter((key) =>
        isPermittedAgentFileKey(key, tenantId, agent.id, agent.userId ?? ""),
      );

  const retriever = createRetriever("direct", {
    agentId: agent.id,
    tenantId,
    fileKeys: safeFileKeys,
    sourceUrls: agent.sourceUrls,
    query,
  });
  await retriever.prepare();
  const result = await retriever.build();

  // Retrieval owns file tools. Never register the legacy executors.
  const tools = agent.tools.filter(
    (tool) =>
      tool.type !== "builtin:file_search" && tool.type !== "builtin:bash",
  );
  const toolkit = buildToolKit(
    { ...agent, tools },
    {
      fileContext: toolContext?.fileContext ?? null,
    },
  );
  for (const tool of result.tools) {
    toolkit.functions.push(tool.function);
    toolkit.executors[tool.function.name] = tool.execute;
  }

  // Inject action module tools (appointments, booking, data, etc.)
  await injectActionTools(agent, toolkit, toolContext?.visitor);

  return {
    contextText: result.contextText,
    toolkit,
    sources: result.sources,
    hasFileOverflow: result.hasOverflow,
    dispose: () => retriever.dispose(),
  };
}
