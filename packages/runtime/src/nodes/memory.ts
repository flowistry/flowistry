import { DEFAULT_MEMORY_REQUIREMENTS, type MemoryBundle } from "@flowistry/core";
import { missingMemory, type NodeContext, type Ports } from "./types.js";

/**
 * Resolves the project memory this node asks for. A required entry that is absent, empty or past
 * its TTL fails the node: a pipeline should stop and say what it needs, not invent a test command.
 */
export async function memory({ node, data, trace }: NodeContext): Promise<Ports> {
  const requirements = node.memoryRequirements ?? [...DEFAULT_MEMORY_REQUIREMENTS];
  const bundle: MemoryBundle = await (data.readMemory ?? missingMemory)(requirements);
  if (bundle.missing.length > 0)
    throw new Error(`Project memory is missing ${bundle.missing.map(key => `“${key}”`).join(", ")}. Fill it in the project's Memory page.`);
  if (bundle.stale.length > 0)
    throw new Error(`Project memory is stale: ${bundle.stale.map(key => `“${key}”`).join(", ")}. Open the Memory page and verify ${
      bundle.stale.length === 1 ? "it" : "them"} still true.`);
  trace.context = [
    ...Object.entries(bundle.facts).map(([key, fact]) => ({ key, verifiedAt: fact.verifiedAt })),
    ...bundle.pages.map(page => ({ key: page.key, verifiedAt: page.verifiedAt })),
    ...bundle.episodes.map(episode => ({ key: episode.key, verifiedAt: episode.updatedAt })),
  ];
  return { json: JSON.stringify(bundle), text: bundle.text };
}
