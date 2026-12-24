import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import {
  chatCompletionReply, llmProviderInputSchema, llmSettingsInputSchema, updateLlmProviderSchema, z,
} from "@flowistry/core";
import { requirePermission } from "../auth/middleware.js";
import { AuthError } from "../auth/service.js";
import type { LlmProviders } from "./llm-providers.js";
import { providerModelFetch } from "./model-transport.js";

const presetId = z.object({ id: z.uuid() });
const presetRevision = z.object({ revision: z.number().int().positive() });
const legacyInput = llmSettingsInputSchema.extend({ baseUrl: llmProviderInputSchema.shape.baseUrl });

export function registerSettingsRoutes(app: FastifyInstance, providers: LlmProviders): void {
  const read = { preHandler: requirePermission("settings:read") };
  const write = { preHandler: requirePermission("settings:write") };
  const base = "/api/settings/llm/providers";

  async function testConnection(id?: string) {
    const cfg = await providers.resolve(id);
    try {
      const { text } = await chatCompletionReply(cfg, "Reply with the single word: OK", {
        timeoutMs: 20_000,
        fetchImpl: providerModelFetch(cfg.kind, randomUUID()),
      });
      const reply = cfg.apiKey === "" ? text : text.replaceAll(cfg.apiKey, "[redacted]");
      return { reply: reply.trim().slice(0, 200) };
    } catch (err) {
      throw new AuthError(502, err instanceof Error ? err.message : "Could not reach the LLM provider.");
    }
  }

  app.get("/api/settings/llm", read, () => providers.getLegacy());
  app.put("/api/settings/llm", write, req => providers.updateLegacy(legacyInput.parse(req.body)));
  app.post("/api/settings/llm/test", write, () => testConnection());

  app.get(base, read, () => providers.list());
  app.post(base, write, async (req, reply) => {
    const settings = await providers.create(llmProviderInputSchema.parse(req.body));
    return reply.code(201).send(settings);
  });
  app.patch(base + "/:id", write, req =>
    providers.update(presetId.parse(req.params).id, updateLlmProviderSchema.parse(req.body)));
  app.delete(base + "/:id", write, req =>
    providers.remove(presetId.parse(req.params).id, presetRevision.parse(req.body).revision));
  app.post(base + "/:id/default", write, req => providers.setDefault(presetId.parse(req.params).id));
  app.post(base + "/:id/test", write, req => testConnection(presetId.parse(req.params).id));

  app.get("/api/llm/providers", { preHandler: requirePermission("project:read") }, () => providers.catalog());
}
