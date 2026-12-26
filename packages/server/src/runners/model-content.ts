import { and, eq } from "drizzle-orm";
import type { ChatContent, ChatContentPart } from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import type { Db } from "../db/client.js";
import { files } from "../db/schema/index.js";

export type ContentBlock = { type: "text"; text: string } | { type: "image"; imageId: string };

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const imagePath = `/api/orgs/[^/\\s)"'<>]+/projects/[^/\\s)"'<>]+/files/(${UUID})`;
// A Markdown image, a Markdown link to an image, or a bare URL. Remove entire constructs so no orphan syntax remains.
const IMAGE_REFERENCE = [
  `!\\[[^\\n]*?\\]\\(\\s*<?${imagePath}>?(?:\\s+(?:"[^"\\n]*"|'[^'\\n]*'|\\([^)\\n]*\\)))?\\s*\\)`,
  `\\[[^\\n]*?\\]\\(\\s*<?${imagePath}>?(?:\\s+(?:"[^"\\n]*"|'[^'\\n]*'|\\([^)\\n]*\\)))?\\s*\\)`,
  imagePath,
].join("|");

/**
 * Split rendered prompt text into prose and project-image references in their original order.
 * Whitespace bordering removed reference syntax is trimmed so prompts do not keep dangling gaps.
 */
export function parseImageContent(text: string): ContentBlock[] {
  const matches = [...text.matchAll(new RegExp(IMAGE_REFERENCE, "gi"))];
  if (matches.length === 0) return text === "" ? [] : [{ type: "text", text }];
  const blocks: ContentBlock[] = [];
  let cursor = 0;
  for (const match of matches) {
    const start = match.index;
    const imageId = (match[1] ?? match[2] ?? match[3])!.toLowerCase();
    const chunk = text.slice(cursor, start);
    // The first chunk keeps its leading whitespace. Everything touching a removed image is trimmed.
    const prose = cursor === 0 ? chunk.trimEnd() : chunk.trim();
    if (prose !== "") blocks.push({ type: "text", text: prose });
    blocks.push({ type: "image", imageId });
    cursor = start + match[0].length;
  }
  const tail = text.slice(cursor).trimStart();
  if (tail !== "") blocks.push({ type: "text", text: tail });
  return blocks;
}

/** System and tool messages cannot contain image_url parts on many providers, so keep only prose. */
export function textContent(blocks: readonly ContentBlock[]): string {
  return blocks.filter(block => block.type === "text").map(block => block.text).join("\n\n");
}

async function imagePart(
  db: Db, projectId: string, imageId: string, cache: Map<string, ChatContentPart>,
): Promise<ChatContentPart> {
  const cached = cache.get(imageId);
  if (cached !== undefined) return cached;
  const [row] = await db.select({ contentType: files.contentType, data: files.data }).from(files)
    .where(and(eq(files.id, imageId), eq(files.projectId, projectId))).limit(1);
  if (row === undefined) throw new AuthError(400, `Image ${imageId} was not found in this project.`);
  const part: ChatContentPart = {
    type: "image_url", image_url: { url: `data:${row.contentType};base64,${row.data}` },
  };
  cache.set(imageId, part);
  return part;
}

/** Replace project image references with inline image parts at exactly the same positions. */
export async function modelContent(
  db: Db, projectId: string, blocks: readonly ContentBlock[], cache: Map<string, ChatContentPart>,
): Promise<ChatContent> {
  if (!blocks.some(block => block.type === "image")) return textContent(blocks);
  const parts: ChatContentPart[] = [];
  for (const block of blocks) {
    if (block.type === "text") parts.push({ type: "text", text: block.text });
    else parts.push(await imagePart(db, projectId, block.imageId, cache));
  }
  return parts;
}
