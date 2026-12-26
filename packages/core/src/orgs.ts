import { z } from "zod";

/**
 * Organization, Product and Project — the tenancy spine of Flowistry.
 *
 * An organization owns products; a product groups the projects that make it up
 * (`frontend`, `backend`, `infra`). A project owns a board, pipelines, files and
 * memory. Slugs are URL-safe and stable; ids are opaque uuids.
 */

const slugRegex = /^[a-z0-9][a-z0-9-]*$/;

// ---------- Organization ----------

export const organizationSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type Organization = z.infer<typeof organizationSchema>;

export const createOrganizationRequestSchema = z.object({
  slug: z.string().regex(slugRegex, "lowercase letters, digits and dashes"),
  name: z.string().min(1),
  description: z.string().optional(),
});
export type CreateOrganizationRequest = z.infer<typeof createOrganizationRequestSchema>;

export const updateOrganizationRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateOrganizationRequest = z.infer<typeof updateOrganizationRequestSchema>;

export const organizationListResponseSchema = z.object({
  items: z.array(organizationSchema),
  nextCursor: z.string().nullable(),
});
export type OrganizationListResponse = z.infer<typeof organizationListResponseSchema>;

// ---------- Product ----------

export const productSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** How many projects live inside it; filled by list endpoints. */
  projectCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});
export type Product = z.infer<typeof productSchema>;

export const createProductRequestSchema = z.object({
  slug: z.string().regex(slugRegex, "lowercase letters, digits and dashes"),
  name: z.string().min(1),
  description: z.string().optional(),
});
export type CreateProductRequest = z.infer<typeof createProductRequestSchema>;

export const updateProductRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateProductRequest = z.infer<typeof updateProductRequestSchema>;

export const productListResponseSchema = z.object({
  items: z.array(productSchema),
  nextCursor: z.string().nullable(),
});
export type ProductListResponse = z.infer<typeof productListResponseSchema>;

// ---------- Project ----------

export const MAX_ARTIFACT_VERSIONS = 1000;
const artifactRetention = z.number().int().min(0).max(MAX_ARTIFACT_VERSIONS);

export const projectSchema = z.object({
  id: z.string(),
  orgId: z.string(),
  /** The product this project belongs to; its slug addresses it in URLs. */
  productId: z.string(),
  productSlug: z.string(),
  productName: z.string(),
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** Scheduling pool for this project; null blocks dispatching new runs. */
  agentPoolId: z.string().nullable(),
  /** Latest versions per ticket and artifact key; zero keeps all versions. */
  artifactRetention,
  createdAt: z.iso.datetime(),
});
export type Project = z.infer<typeof projectSchema>;

export const createProjectRequestSchema = z.object({
  slug: z.string().regex(slugRegex, "lowercase letters, digits and dashes"),
  name: z.string().min(1),
  description: z.string().optional(),
});
export type CreateProjectRequest = z.infer<typeof createProjectRequestSchema>;

export const updateProjectRequestSchema = z
  .object({
    name: z.string().min(1).optional(),
    description: z.string().optional(),
    artifactRetention: artifactRetention.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "at least one field required");
export type UpdateProjectRequest = z.infer<typeof updateProjectRequestSchema>;

export const projectListResponseSchema = z.object({
  items: z.array(projectSchema),
  nextCursor: z.string().nullable(),
});
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;
