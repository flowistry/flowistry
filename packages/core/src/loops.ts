import type { Graph, GraphEdge } from "./pipelines.js";

/**
 * Graph loops are explicit controllers:
 * - A For each node's `each` flow branch starts its body. Every node reachable from that branch
 *   belongs to the loop body and runs once per item; the body ends at a For each output node.
 * - The For each `items` flow branch continues after the loop with the collected JSON array.
 * - A nested For each inside another loop's body runs as part of the outer body; its own `each`
 *   branch belongs to the inner loop, while its `items` branch continues the outer body.
 * - Older While loops and legacy saved graphs still use `loopId` to assign a body.
 */
export const loopKinds = ["loop.for", "loop.while"] as const;
export type LoopKind = (typeof loopKinds)[number];

export const LOOP_FEEDBACK_INPUT = "next";
export const FOR_EACH_ITEM_BRANCH = "each";
export const FOR_EACH_ITEMS_BRANCH = "items";
export const FOR_EACH_LEGACY_RESULTS_BRANCH = "results";
export const FOR_EACH_BRANCHES = [FOR_EACH_ITEMS_BRANCH, FOR_EACH_ITEM_BRANCH] as const;
export const FOR_EACH_OUTPUT_KIND = "loop.result";

export function isLoopKind(kind: string): kind is LoopKind {
  return (loopKinds as readonly string[]).includes(kind);
}

export function isLoopFeedbackEdge(targetKind: string | undefined, edge: Pick<GraphEdge, "toPort">): boolean {
  return edge.toPort === LOOP_FEEDBACK_INPUT && targetKind !== undefined && isLoopKind(targetKind);
}

export interface LoopAnalysis {
  /** Nodes owned by each loop's body. */
  bodies: Map<string, Set<string>>;
  /** The loop that owns each node's scope, or null for top-level nodes. */
  owners: Map<string, string | null>;
  /** Legacy feedback wire map, kept so old runs and While graphs stay readable. */
  feedback: Map<string, GraphEdge | undefined>;
}

export function analyzeLoops(graph: Graph): LoopAnalysis {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]));
  const bodies = new Map<string, Set<string>>();
  for (const node of graph.nodes)
    if (isLoopKind(node.kind)) bodies.set(node.id, new Set<string>());
  const owners = new Map<string, string | null>();
  for (const node of graph.nodes) {
    owners.set(node.id, node.loopId ?? null);
    if (node.loopId !== undefined) bodies.get(node.loopId)?.add(node.id);
  }

  const wiredForEach = graph.nodes.filter(node => node.kind === "loop.for"
    && graph.edges.some(edge => edge.from === node.id
      && (edge.fromPort === FOR_EACH_ITEM_BRANCH || edge.fromPort === FOR_EACH_ITEMS_BRANCH
        || edge.fromPort === FOR_EACH_LEGACY_RESULTS_BRANCH)));
  for (const loop of wiredForEach) {
    const body = bodies.get(loop.id)!;
    const queue = graph.edges
      .filter(edge => edge.from === loop.id && edge.fromPort === FOR_EACH_ITEM_BRANCH)
      .map(edge => edge.to);
    const visited = new Set<string>();
    while (queue.length > 0) {
      const id = queue.shift()!;
      if (id === loop.id || visited.has(id)) continue;
      visited.add(id);
      const node = nodeById.get(id);
      if (node === undefined) continue;
      const existing = owners.get(id);
      if (existing !== null && existing !== undefined && existing !== loop.id)
        throw new Error(`Node “${node.label}” is inside more than one loop.`);
      owners.set(id, loop.id);
      body.add(id);
      for (const edge of graph.edges) {
        if (edge.from !== id) continue;
        if (edge.to === loop.id && edge.toPort === LOOP_FEEDBACK_INPUT) continue;
        // A nested For each's Each item branch belongs to that nested loop, not this one.
        // Its Items branch continues this loop's body after the nested loop finishes.
        if (node.kind === "loop.for" && edge.fromPort === FOR_EACH_ITEM_BRANCH) continue;
        if (!visited.has(edge.to)) queue.push(edge.to);
      }
    }
  }

  const feedback = new Map<string, GraphEdge | undefined>();
  for (const edge of graph.edges) {
    const targetKind = nodeById.get(edge.to)?.kind;
    if (!isLoopFeedbackEdge(targetKind, edge)) continue;
    if (!feedback.has(edge.to)) feedback.set(edge.to, edge);
  }
  for (const node of graph.nodes)
    if (isLoopKind(node.kind) && !feedback.has(node.id)) feedback.set(node.id, undefined);
  return { bodies, owners, feedback };
}
