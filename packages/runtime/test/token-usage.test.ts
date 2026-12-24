import assert from "node:assert/strict";
import test from "node:test";
import {
  chatCompletionReply, chatMessages, providerTokenUsage, runTokenUsage, type Graph, type NodeResult,
} from "@flowistry/core";
import { Cancellation } from "../src/cancellation.js";
import { execute } from "../src/execute.js";
import { createRemoteLlmClient, JobClient } from "../src/job-client.js";

test("a run counts loop iterations and tool turns once, keeping cached reads inside input", async t => {
  const graph: Graph = {
    version: 1,
    nodes: [
      { id: "loop", kind: "loop.for", label: "Items", x: 0, y: 0, inputValues: { items: "[1,2]" } },
      { id: "call", kind: "llm", label: "Call", x: 0, y: 0, prompt: "Summarize", loopId: "loop" },
      { id: "agent", kind: "agent", label: "Agent", x: 0, y: 0, prompt: "Check time", tools: ["datetime.now"] },
    ],
    edges: [{ id: "next", from: "loop", to: "agent" }],
  };
  const cfg = { baseUrl: "https://example.test", models: ["test"], apiKey: "test" };
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    const message = calls === 3
      ? { tool_calls: [{ id: "time", function: { name: "get_current_datetime", arguments: "{}" } }] }
      : { content: "OK" };
    return Response.json({
      choices: [{ message }],
      usage: { prompt_tokens: 100, completion_tokens: calls, prompt_tokens_details: { cached_tokens: 20 } },
    });
  });
  const job = new JobClient({
    serverUrl: "https://example.test", runId: "test", leaseToken: "test",
    fetchImpl: async (url, init) => {
      const body = JSON.parse(String(init?.body));
      return Response.json(String(url).endsWith("/llm/chat")
        ? await chatMessages(cfg, body.messages)
        : await chatCompletionReply(cfg, body.prompt));
    },
  });
  const reported: NodeResult[] = [];
  const result = await execute(graph, {}, createRemoteLlmClient(job, new Cancellation()), {
    finished(step) { reported.push(step); },
  });
  assert.equal(result.error, null);
  assert.deepEqual(reported.filter(s => s.nodeId === "call").map(s => s.usage), [
    { inputTokens: 100, outputTokens: 1, cachedReadTokens: 20 },
    { inputTokens: 200, outputTokens: 3, cachedReadTokens: 40 },
  ]);
  assert.equal(result.results.find(s => s.nodeId === "loop")?.usage, undefined);
  assert.deepEqual(result.results.find(s => s.nodeId === "agent")?.usage,
    { inputTokens: 200, outputTokens: 7, cachedReadTokens: 40 });
  assert.deepEqual(result.usage, { inputTokens: 400, outputTokens: 10, cachedReadTokens: 80 });
});

test("failed structured output includes every attempt and flags incomplete cache counts", async () => {
  const graph: Graph = {
    version: 1, edges: [],
    nodes: [{
      id: "call", kind: "llm", label: "Call", x: 0, y: 0, prompt: "Answer", retries: 1,
      jsonFields: [{ id: "answer", name: "answer", type: "text" }],
    }],
  };
  let attempts = 0;
  const result = await execute(graph, {}, {
    async complete() {
      const usage = providerTokenUsage({
        prompt_tokens: 25, completion_tokens: 3, prompt_cache_hit_tokens: attempts++ === 0 ? 0 : undefined,
      });
      return { text: "invalid", usage };
    },
    async chat() { throw new Error("Unexpected chat"); },
  });
  assert.match(result.error ?? "", /after 2 attempts/);
  assert.deepEqual(result.results[0]?.usage, { inputTokens: 50, outputTokens: 6, cachedReadTokens: 0, partial: true });
  assert.deepEqual(result.usage, result.results[0]?.usage);
});

test("missing usage, invalid counters and separate cache billing stay distinguishable", () => {
  assert.equal(runTokenUsage([{}]), undefined);
  assert.deepEqual(providerTokenUsage({ prompt_tokens: -1, completion_tokens: "3" }),
    { inputTokens: null, outputTokens: null, cachedReadTokens: null });
  assert.deepEqual(providerTokenUsage({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 20, cache_creation_input_tokens: 3 }),
    { inputTokens: 33, outputTokens: 5, cachedReadTokens: 20 });
  assert.deepEqual(runTokenUsage([{ usage: providerTokenUsage(undefined) }, {
    usage: providerTokenUsage({ input_tokens: 100, output_tokens: 0, input_tokens_details: { cached_tokens: 90 } }),
  }]), { inputTokens: 100, outputTokens: 0, cachedReadTokens: 90, partial: true });
});
