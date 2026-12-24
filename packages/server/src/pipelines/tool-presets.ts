import { asc, eq } from "drizzle-orm";
import {
  manualInputNodes, migrateGraph, pipelineToolIcon, pipelineToolInputFields, pipelineToolKey, pipelineToolParameters,
  PIPELINE_TOOL_NAME_RE, PIPELINE_TOOL_PRESETS_LIMIT, PIPELINE_TOOL_SETTINGS, toolDefinitions, triggerFields,
  type Graph, type PipelineToolDefinition, type PipelineToolPreset,
} from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { pipelines } from "../db/schema/index.js";

interface ToolPresetRow {
  id: string;
  name: string;
  state: string;
  graph: Graph;
  toolPresets: PipelineToolPreset[];
}

export function buildPipelineToolDefinition(
  row: Pick<ToolPresetRow, "id" | "name" | "graph">,
  preset: PipelineToolPreset,
): PipelineToolDefinition | null {
  const graph = migrateGraph(row.graph);
  const input = manualInputNodes(graph).find(node => node.id === preset.inputNodeId);
  if (input === undefined) return null;
  const fields = triggerFields(input);
  return {
    id: preset.id,
    key: pipelineToolKey(preset.id),
    name: preset.name,
    label: row.name,
    description: preset.description,
    icon: pipelineToolIcon(preset.icon),
    pipelineId: row.id,
    pipelineName: row.name,
    inputNodeId: input.id,
    inputNodeLabel: input.label,
    inputFields: pipelineToolInputFields(fields),
    parameters: pipelineToolParameters(fields),
    settings: PIPELINE_TOOL_SETTINGS,
  };
}

/** Every pipeline tool preset in a project, available regardless of pipeline state, or the frozen ids of a run. */
export async function listPipelineToolDefinitions(
  db: Db,
  projectId: string,
  options: { ids?: readonly string[] | undefined } = {},
): Promise<PipelineToolDefinition[]> {
  const rows = await db.select({
    id: pipelines.id, name: pipelines.name,
    graph: pipelines.graph, toolPresets: pipelines.toolPresets,
  }).from(pipelines).where(eq(pipelines.projectId, projectId))
    .orderBy(asc(pipelines.name), asc(pipelines.id));
  const ids = options.ids === undefined ? undefined : new Set(options.ids);
  const result: PipelineToolDefinition[] = [];
  for (const row of rows) {
    for (const preset of row.toolPresets ?? []) {
      if (ids !== undefined && !ids.has(preset.id)) continue;
      const definition = buildPipelineToolDefinition(row, preset);
      if (definition !== null) result.push(definition);
    }
  }
  return result;
}

/**
 * Validates presets for a save that changes either the graph or the presets. Tool function names
 * are unique per project and cannot shadow built-in tools; every preset starts at a Pipeline input.
 */
export async function validatePipelineToolPresets(
  db: Db,
  projectId: string,
  graph: Graph,
  presets: readonly PipelineToolPreset[],
  selfPipelineId: string,
): Promise<void> {
  if (presets.length > PIPELINE_TOOL_PRESETS_LIMIT) {
    throw new AuthError(400, `A pipeline can expose at most ${PIPELINE_TOOL_PRESETS_LIMIT} tool presets.`);
  }
  const inputNodes = new Set(manualInputNodes(graph).map(node => node.id));
  const builtIn = new Set(["update_checklist", ...toolDefinitions.map(tool => tool.name)]);
  const names = new Set<string>();
  for (const preset of presets) {
    if (!PIPELINE_TOOL_NAME_RE.test(preset.name)) {
      throw new AuthError(400, `Tool name “${preset.name}” must be 3–64 lowercase letters, digits or underscores and start with a letter.`);
    }
    if (names.has(preset.name)) {
      throw new AuthError(400, `Tool name “${preset.name}” is used by another preset of this pipeline.`);
    }
    names.add(preset.name);
    if (builtIn.has(preset.name)) {
      throw new AuthError(400, `Tool name “${preset.name}” is reserved by a built-in tool.`);
    }
    if (!inputNodes.has(preset.inputNodeId)) {
      throw new AuthError(400, `Tool preset “${preset.name}” must start at a Pipeline input node.`);
    }
    if (preset.description.trim() === "") {
      throw new AuthError(400, `Add a description for tool preset “${preset.name}”.`);
    }
  }
  const others = await db.select({
    id: pipelines.id, name: pipelines.name, toolPresets: pipelines.toolPresets,
  }).from(pipelines).where(eq(pipelines.projectId, projectId));
  for (const row of others) {
    if (row.id === selfPipelineId) continue;
    for (const preset of row.toolPresets ?? []) {
      if (names.has(preset.name)) {
        throw new AuthError(400, `Tool name “${preset.name}” is already used by pipeline “${row.name}”.`);
      }
    }
  }
}
