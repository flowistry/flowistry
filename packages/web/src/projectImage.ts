import type { FlowistryClient } from "@flowistry/core";

export type ProjectFiles = ReturnType<FlowistryClient["files"]>;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const PROJECT_IMAGE_URL = new RegExp(`/api/orgs/[\\w-]+/projects/[\\w-]+/files/${UUID}`, "gi");
const PROJECT_IMAGE_URL_ONE = new RegExp(`^/api/orgs/[\\w-]+/projects/[\\w-]+/files/${UUID}$`, "i");
const PROJECT_IMAGE_ID = new RegExp(`/files/(${UUID})`, "i");

/** Store image bytes once, and use the authenticated project URL in Markdown or pipeline inputs. */
export async function uploadProjectImage(files: ProjectFiles, file: File) {
  if (file.size > 8 * 1024 * 1024) throw new Error("Images are limited to 8 MiB.");
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.readAsDataURL(file);
  });
  return files.upload({ name: file.name || "image", contentType: file.type, data: dataUrl.slice(dataUrl.indexOf(",") + 1) });
}

export function isProjectImage(src: unknown): src is string {
  return typeof src === "string" && PROJECT_IMAGE_URL_ONE.test(src);
}

export function projectImageId(value: string): string | null {
  return PROJECT_IMAGE_ID.exec(value)?.[1]?.toLowerCase() ?? null;
}

/** Positions of project image URLs inside plain text, used to turn bare links into images in previews. */
export function projectImageReferences(text: string): { url: string; start: number; end: number }[] {
  return [...text.matchAll(PROJECT_IMAGE_URL)].map(match => {
    const start = match.index ?? 0;
    return { url: match[0], start, end: start + match[0].length };
  });
}

/** Every distinct project image URL embedded in the given texts, in order of appearance. */
export function projectImageUrls(...values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    for (const { url } of projectImageReferences(value)) {
      if (seen.has(url)) continue;
      seen.add(url);
      urls.push(url);
    }
  }
  return urls;
}

/**
 * Best-effort cleanup for images removed from saved Markdown. The server only deletes a file when
 * no other saved project content still references it, so shared images stay intact.
 */
export async function cleanupRemovedProjectImages(
  files: ProjectFiles,
  before: readonly (string | null | undefined)[],
  after: readonly (string | null | undefined)[],
): Promise<void> {
  const kept = new Set(projectImageUrls(...after));
  for (const url of projectImageUrls(...before)) {
    if (kept.has(url)) continue;
    const id = projectImageId(url);
    if (id === null) continue;
    try { await files.remove(id); } catch { /* cleanup is best-effort */ }
  }
}
