import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import {
  LLM_SETTINGS_KEY, MAX_LLM_PROVIDERS, OPENCODE_GO_BASE_URL, llmProviderKindSchema, llmSettingsInputSchema, z,
  type LlmProviderCatalog, type LlmProviderInput, type LlmProviderKind, type LlmProviderPreset, type LlmProviderSettings,
  type LlmSecrets, type LlmSettings, type LlmSettingsInput, type UpdateLlmProviderInput,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelineRuns, pipelines, settings } from "../db/schema/index.js";
import type { SecretAad, SecretCipher } from "../secrets/crypto.js";

const LEGACY_PROVIDER_ID = "00000000-0000-4000-8000-000000000001";
const DEFAULT_PROVIDER_NAME = "Default provider";
type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

const providerSchema = z.object({
  id: z.uuid(),
  kind: llmProviderKindSchema.default("openai-compatible"),
  name: z.string(),
  baseUrl: z.string(),
  models: z.array(z.string()).min(1),
  revision: z.number().int().positive(),
  credential: z.object({
    valueCiphertext: z.string(), valueIv: z.string(), valueTag: z.string(),
    wrappedDek: z.string(), wrappedDekIv: z.string(), wrappedDekTag: z.string(), kekId: z.string(),
  }).nullable(),
});

const registrySchema = z.object({
  version: z.literal(2),
  defaultProviderId: z.uuid().nullable(),
  providers: z.array(providerSchema),
});
const legacySchema = z.union([
  llmSettingsInputSchema.extend({ apiKey: z.string() }),
  z.object({ baseUrl: z.string(), model: z.string(), apiKey: z.string() })
    .transform(({ baseUrl, model, apiKey }) => ({ baseUrl, models: [model], apiKey })),
]);

type Provider = z.infer<typeof providerSchema>;
type Registry = z.infer<typeof registrySchema>;
type LlmConnection = LlmSecrets & { kind: LlmProviderKind };

function emptyRegistry(): Registry {
  return { version: 2, defaultProviderId: null, providers: [] };
}

function decodeRegistry(value: unknown): { registry: Registry; legacyKey?: string } {
  if (value === undefined) return { registry: emptyRegistry() };
  const saved = registrySchema.safeParse(value);
  if (saved.success) return { registry: saved.data };

  const legacy = legacySchema.safeParse(value);
  if (!legacy.success) throw new AuthError(500, "The stored LLM provider configuration is invalid.");
  const { apiKey, ...connection } = legacy.data;
  return {
    registry: {
      version: 2,
      defaultProviderId: LEGACY_PROVIDER_ID,
      providers: [{ ...connection, id: LEGACY_PROVIDER_ID, kind: "openai-compatible", name: DEFAULT_PROVIDER_NAME, revision: 1, credential: null }],
    },
    legacyKey: apiKey,
  };
}

function providerAad(id: string): SecretAad {
  return { secretId: id, version: 1, orgId: "global-llm-providers", projectId: null };
}

function findProvider(registry: Registry, id: string): Provider {
  const provider = registry.providers.find(preset => preset.id === id);
  if (provider === undefined) throw new AuthError(404, "LLM provider preset is unavailable. Select a configured preset.");
  return provider;
}

function publicRegistry(registry: Registry, legacyKey?: string): LlmProviderSettings {
  return {
    defaultProviderId: registry.defaultProviderId,
    providers: registry.providers.map(({ id, kind, name, baseUrl, models, revision, credential }): LlmProviderPreset => ({
      id, kind, name, baseUrl, models, revision,
      hasKey: credential !== null || (id === LEGACY_PROVIDER_ID && !!legacyKey),
    })),
  };
}

function legacyPublic({ baseUrl, models, apiKey }: LlmSecrets): LlmSettings {
  return { baseUrl, models, hasKey: apiKey !== "", keyHint: apiKey === "" ? null : "…" + apiKey.slice(-4) };
}

function sameOrigin(before: string, after: string): boolean {
  return URL.canParse(before) && new URL(before).origin === new URL(after).origin;
}

export class LlmProviders {
  constructor(private readonly db: Db, private readonly cipher: SecretCipher) {}

  private async read() {
    const [row] = await this.db.select({ value: settings.value }).from(settings).where(eq(settings.key, LLM_SETTINGS_KEY));
    return decodeRegistry(row?.value);
  }

  private connection(provider: Provider, legacyKey?: string): LlmConnection {
    const { kind, baseUrl, models, credential, id } = provider;
    const apiKey = credential === null
      ? (id === LEGACY_PROVIDER_ID ? legacyKey ?? "" : "")
      : this.cipher.decrypt(credential, providerAad(id));
    return { kind, baseUrl, models, apiKey };
  }

  async list(): Promise<LlmProviderSettings> {
    const { registry, legacyKey } = await this.read();
    return publicRegistry(registry, legacyKey);
  }

  async catalog(): Promise<LlmProviderCatalog> {
    const { registry } = await this.read();
    return {
      defaultProviderId: registry.defaultProviderId,
      providers: registry.providers.map(({ id, name, models }) => ({ id, name, models })),
    };
  }

  /** Resolves node selections here so project defaults can be layered in at this boundary. */
  async resolve(providerId?: string, model?: string): Promise<LlmConnection> {
    const { registry, legacyKey } = await this.read();
    const id = providerId ?? registry.defaultProviderId;
    if (id === null) throw new AuthError(400, "Add an LLM provider in Flowistry Settings → LLM.");
    const preset = findProvider(registry, id);
    if (model !== undefined && !preset.models.includes(model)) {
      throw new AuthError(400, "Model “" + model + "” is unavailable on provider “" + preset.name + "”.");
    }
    return this.connection(preset, legacyKey);
  }

  async getLegacy(): Promise<LlmSettings | null> {
    const { registry, legacyKey } = await this.read();
    return registry.defaultProviderId === null ? null
      : legacyPublic(this.connection(findProvider(registry, registry.defaultProviderId), legacyKey));
  }

  async updateLegacy(input: LlmSettingsInput): Promise<LlmSettings> {
    return this.change(registry => {
      const current = registry.defaultProviderId === null ? undefined : findProvider(registry, registry.defaultProviderId);
      const preset = this.save(registry, { ...input, name: current?.name ?? DEFAULT_PROVIDER_NAME }, current);
      return legacyPublic(this.connection(preset));
    });
  }

  async create(input: LlmProviderInput): Promise<LlmProviderSettings> {
    return this.change(registry => {
      this.save(registry, input);
      return publicRegistry(registry);
    });
  }

  async update(id: string, input: UpdateLlmProviderInput): Promise<LlmProviderSettings> {
    return this.change(registry => {
      const current = findProvider(registry, id);
      this.checkRevision(current, input.revision);
      this.save(registry, input, current);
      return publicRegistry(registry);
    });
  }

  async setDefault(id: string): Promise<LlmProviderSettings> {
    return this.change(registry => {
      registry.defaultProviderId = findProvider(registry, id).id;
      return publicRegistry(registry);
    });
  }

  async remove(id: string, revision: number): Promise<LlmProviderSettings> {
    return this.change(async (registry, tx) => {
      this.checkRevision(findProvider(registry, id), revision);
      if (registry.defaultProviderId === id && registry.providers.length > 1) {
        throw new AuthError(409, "Set another provider as the instance default before removing this preset.");
      }
      const reference = JSON.stringify({ nodes: [{ providerId: id }] });
      const [saved] = await tx.select({ id: pipelines.id }).from(pipelines)
        .where(sql`${pipelines.graph} @> ${reference}::jsonb`).limit(1);
      const [active] = await tx.select({ id: pipelineRuns.id }).from(pipelineRuns)
        .where(and(inArray(pipelineRuns.status, ["queued", "running"]),
          sql`${pipelineRuns.graph} @> ${reference}::jsonb`)).limit(1);
      if (saved || active) throw new AuthError(409, "This preset is selected in a saved pipeline or active run.");

      registry.providers = registry.providers.filter(provider => provider.id !== id);
      if (registry.defaultProviderId === id) registry.defaultProviderId = null;
      return publicRegistry(registry);
    });
  }

  private checkRevision(provider: Provider, revision: number): void {
    if (provider.revision !== revision) throw new AuthError(409, "This preset was edited elsewhere. Reload and try again.");
  }

  private save(registry: Registry, input: LlmProviderInput, current?: Provider): Provider {
    if (current === undefined && registry.providers.length >= MAX_LLM_PROVIDERS) {
      throw new AuthError(409, "The instance has reached its LLM provider limit.");
    }
    if (registry.providers.some(provider => provider.id !== current?.id && provider.name.toLowerCase() === input.name.toLowerCase())) {
      throw new AuthError(409, "An LLM provider with this name already exists.");
    }

    const { name, models, apiKey } = input;
    const kind = input.kind ?? current?.kind ?? "openai-compatible";
    const baseUrl = kind === "opencode-go" ? OPENCODE_GO_BASE_URL : input.baseUrl;
    const id = current?.id ?? randomUUID();
    let credential = current?.credential ?? null;
    if (apiKey) {
      credential = this.cipher.encrypt(apiKey, providerAad(id));
    } else if (apiKey === null || (current !== undefined && !sameOrigin(current.baseUrl, baseUrl))) {
      credential = null;
    }
    if (kind === "opencode-go" && credential === null) {
      throw new AuthError(400, "Save an API key from your OpenCode Go workspace.");
    }
    const provider = { id, kind, name, baseUrl, models, credential, revision: (current?.revision ?? 0) + 1 };
    registry.providers = current === undefined ? [...registry.providers, provider]
      : registry.providers.map(saved => saved.id === id ? provider : saved);
    registry.defaultProviderId ??= id;
    return provider;
  }

  private async change<T>(update: (registry: Registry, tx: Transaction) => T | Promise<T>): Promise<T> {
    return this.db.transaction(async tx => {
      await tx.insert(settings).values({ key: LLM_SETTINGS_KEY, value: emptyRegistry() }).onConflictDoNothing();
      const [row] = await tx.select({ value: settings.value }).from(settings)
        .where(eq(settings.key, LLM_SETTINGS_KEY)).for("update");
      const { registry, legacyKey } = decodeRegistry(row?.value);
      if (legacyKey) {
        const legacy = findProvider(registry, LEGACY_PROVIDER_ID);
        legacy.credential = this.cipher.encrypt(legacyKey, providerAad(legacy.id));
      }
      const result = await update(registry, tx);
      await tx.update(settings).set({ value: registry, updatedAt: new Date().toISOString() })
        .where(eq(settings.key, LLM_SETTINGS_KEY));
      return result;
    });
  }
}
