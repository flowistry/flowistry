import { useCallback, useEffect, useState } from "react";
import type { Organization, Project } from "@flowistry/core";
import { isProjectImage, uploadProjectImage, type ProjectFiles } from "../projectImage.js";

export const DESCRIPTION_LIMIT = 20_000;
export type ImageSource = (url: string) => string | null;

interface DraftImage {
  file: File;
  preview: string;
  uploaded?: string;
}

/**
 * Keep pasted files in the tab until save. Draft references have the same length as
 * persisted URLs, so inserting an image cannot silently exceed the limit on save.
 * Existing files can be shared by other tickets, approvals and runs; removed links are
 * cleaned up after save only when no other saved content still references the file.
 */
export function useDescriptionImages(files: ProjectFiles, org: Organization, project: Project) {
  const [images] = useState(() => new Map<string, DraftImage>());
  const [progress, setProgress] = useState("");
  const base = `/api/orgs/${encodeURIComponent(org.slug)}/projects/${project.id}/files/`;
  const clear = useCallback(() => {
    for (const image of images.values()) URL.revokeObjectURL(image.preview);
    images.clear();
  }, [images]);
  useEffect(() => clear, [clear]);

  const resolve = useCallback<ImageSource>(url => {
    if (!isProjectImage(url)) return null;
    const [, , , owner, , repo] = url.split("/");
    if ((owner !== org.slug && owner !== org.id) || (repo !== project.id && repo !== project.slug)) return null;
    return images.get(url)?.preview ?? url;
  }, [images, org.slug, org.id, project.id, project.slug]);

  function stage(file: File) {
    if (!["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"].includes(file.type))
      throw new Error("Choose a PNG, JPEG, WebP, GIF or AVIF image.");
    if (!file.size || file.size > 8 * 1024 * 1024) throw new Error("Choose a non-empty image up to 8 MiB.");
    const key = base + crypto.randomUUID();
    images.set(key, { file, preview: URL.createObjectURL(file) });
    return key;
  }

  async function upload(body: string) {
    const used = [...images].filter(([key]) => body.includes(key));
    try {
      for (const [index, [key, image]] of used.entries()) {
        setProgress(`Uploading image ${index + 1} of ${used.length}…`);
        // Reuse successful uploads if a later file or the ticket request fails.
        image.uploaded ??= (await uploadProjectImage(files, image.file)).url;
        body = body.replaceAll(key, image.uploaded);
      }
      return body;
    } finally {
      setProgress("");
    }
  }

  return { stage, resolve, upload, progress, clear };
}
