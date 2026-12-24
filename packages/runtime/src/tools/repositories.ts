import { missingRepository } from "../nodes/types.js";
import { optionalString, stringArg, type ToolContext } from "./types.js";

/** Reads cached files from a tracked branch of a connected project repository. */
export async function repositoryListFiles({ arguments: args, data }: ToolContext) {
  const repository = optionalString(args, "repository");
  const branch = optionalString(args, "branch");
  const path = optionalString(args, "path");
  return (data.readRepository ?? missingRepository).listFiles({ repository, branch, path });
}

export async function repositoryReadFile({ arguments: args, data }: ToolContext) {
  const repository = optionalString(args, "repository");
  const branch = optionalString(args, "branch");
  const path = stringArg(args, "path", "read_repository_file");
  return (data.readRepository ?? missingRepository).readFile({ repository, branch, path });
}

export async function repositorySearch({ arguments: args, data }: ToolContext) {
  const repository = optionalString(args, "repository");
  const branch = optionalString(args, "branch");
  const query = stringArg(args, "query", "search_repository");
  const path = optionalString(args, "path");
  return (data.readRepository ?? missingRepository).search({ repository, branch, query, path });
}
