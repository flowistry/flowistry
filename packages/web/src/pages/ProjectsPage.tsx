import MarkdownEditor from "../components/MarkdownEditor.js";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { FlowistryClient, Organization, Product, Project } from "@flowistry/core";
import Link from "../components/Link.js";
import { navigate, paths } from "../router.js";
import { useResource } from "../useResource.js";
import EmptyState from "../components/EmptyState.js";
import PageHeader from "../components/PageHeader.js";
import { ChevronRightIcon, FolderIcon, PackageIcon, PlusIcon } from "../components/icons.js";
import Modal from "../components/Modal.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";
import Alert from "../components/Alert.js";
import { slugify } from "./OrgsPage.js";

interface Props {
  client: FlowistryClient;
  org: Organization;
  /** Refresh header-level caches after a product is created. */
  onCreated?: (() => void) | undefined;
}

/**
 * Product directory for one organization. Projects live inside products, so this page stays at
 * the product level; opening a product shows its projects and lets you go deep from there.
 */
export default function ProjectsPage({ client, org, onCreated }: Props) {
  const productsApi = useMemo(() => client.products(org.slug), [client, org.slug]);
  const products = useResource(() => productsApi.list(), [productsApi, org.slug]);
  const projects = useResource(() => client.listProjects(org.slug), [client, org.slug]);
  const [productOpen, setProductOpen] = useState(false);
  const [productName, setProductName] = useState("");
  const [productCode, setProductCode] = useState("");
  const [productDescription, setProductDescription] = useState("");
  const [productError, setProductError] = useState("");

  async function createProduct(e: FormEvent) {
    e.preventDefault();
    setProductError("");
    try {
      const created = await productsApi.create({
        slug: slugify(productCode !== "" ? productCode : productName),
        name: productName.trim(),
        description: productDescription.trim() || undefined,
      });
      setProductOpen(false);
      setProductName(""); setProductCode(""); setProductDescription("");
      products.reload();
      onCreated?.();
      navigate(paths.product(org.slug, created.slug));
    } catch (err) { setProductError(apiErrorMessage(err)); }
  }

  const productList = products.data?.items ?? [];
  const projectList = projects.data?.items ?? [];
  const loadError = products.error ?? projects.error;

  return (
    <>
      <PageHeader
        crumbs={[
          { label: "Organizations", to: paths.orgs() },
          { label: org.name, to: paths.org(org.slug) },
          { label: "Products" },
        ]}
        title="Products"
        icon={PackageIcon}
        subtitle={`Products group the projects that make up ${org.name}. Open a product to see and manage its projects.`}
        actions={
          <button className={btnPrimary} onClick={() => { setProductError(""); setProductOpen(true); }}>
            <PlusIcon className="h-4 w-4" />
            New product
          </button>
        }
      />
      <div className="px-4 py-6 sm:px-8">
        {loadError !== null && <Alert variant="error" className="mb-4">{loadError}</Alert>}
        {products.data === undefined && products.error === null ? (
          <Loading label="Loading products…" />
        ) : productList.length === 0 ? (
          <EmptyState icon={PackageIcon} title="No products yet"
            description={`Create the first product in ${org.name} — a product groups its projects such as frontend, backend and infra.`} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {productList.map(product => <ProductCard key={product.id} org={org} product={product}
              projects={projectList.filter(project => project.productId === product.id)} />)}
          </div>
        )}
      </div>

      {productOpen && <Modal title="New product" onClose={() => setProductOpen(false)} width="max-w-2xl"
        footer={<><button className={btnSecondary} onClick={() => setProductOpen(false)}>Cancel</button>
          <button className={btnPrimary} disabled={productName.trim() === ""} onClick={e => void createProduct(e as unknown as FormEvent)}>
            Create product</button></>}>
        <form onSubmit={createProduct} className="space-y-3">
          <label className="block text-sm">Name
            <input className={`${inputCls} mt-1`} autoFocus maxLength={80} value={productName} onChange={e => setProductName(e.target.value)} /></label>
          <label className="block text-sm">Slug
            <input className={`${inputCls} mt-1 font-mono text-xs`} maxLength={80} placeholder={slugify(productName)} value={productCode} onChange={e => setProductCode(e.target.value)} /></label>
          <div className="text-sm">Description
            <div className="mt-1"><MarkdownEditor label="Description" limit={600} body={productDescription} onChange={setProductDescription} /></div></div>
          {productError !== "" && <Alert variant="error">{productError}</Alert>}
        </form>
      </Modal>}
    </>
  );
}

/** One product card: clearly a product, with a preview of the projects inside it. */
function ProductCard({ org, product, projects }: {
  org: Organization; product: Product; projects: Project[];
}) {
  const preview = projects.slice(0, 4);
  return <Link to={paths.product(org.slug, product.slug)}
    className="group flex min-w-0 flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-colors hover:border-indigo-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-indigo-400/60">
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-inset ring-indigo-100 transition-colors group-hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/25">
        <PackageIcon aria-hidden="true" className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-base font-semibold leading-tight text-slate-950 dark:text-neutral-100">{product.name}</h2>
        <span className="mt-0.5 block truncate font-mono text-xs text-slate-400 dark:text-neutral-500">{product.slug}</span>
      </div>
      <ChevronRightIcon aria-hidden="true" className="mt-1 size-4 shrink-0 text-slate-300 transition-colors group-hover:text-indigo-500 dark:text-neutral-600" />
    </div>
    <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
      {product.description || "No description yet."}
    </p>
    <div className="mt-auto pt-4">
      {preview.length > 0 && <div className="mb-3 flex flex-wrap gap-1.5">
        {preview.map(project => <span key={project.id}
          className="inline-flex max-w-full items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-neutral-800 dark:text-neutral-300">
          <FolderIcon aria-hidden="true" className="size-3 shrink-0 text-slate-400 dark:text-neutral-500" />
          <span className="truncate">{project.name}</span>
        </span>)}
        {projects.length > preview.length && <span className="px-1 py-0.5 text-[11px] text-slate-400 dark:text-neutral-500">
          +{projects.length - preview.length} more
        </span>}
      </div>}
      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
        <span>{product.projectCount} project{product.projectCount === 1 ? "" : "s"}</span>
        <span className="font-medium text-indigo-600 group-hover:underline dark:text-indigo-400">Open product →</span>
      </div>
    </div>
  </Link>;
}
