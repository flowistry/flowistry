import type { FlowistryClient } from "@flowistry/core";

export type ProjectFiles = ReturnType<FlowistryClient["files"]>;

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
  return typeof src === "string" && /^\/api\/orgs\/[\w-]+\/projects\/[\w-]+\/files\/[a-f0-9-]{36}$/i.test(src);
}
