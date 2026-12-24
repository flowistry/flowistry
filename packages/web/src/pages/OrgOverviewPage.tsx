import type { FlowistryClient, Organization, Product } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import Link from "../components/Link.js";
import PageHeader from "../components/PageHeader.js";
import {
  BuildingIcon,
  SettingsIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
} from "../components/icons.js";
import { btnSecondary, Loading } from "../components/ui.js";
import Alert from "../components/Alert.js";

interface Props {
  client: FlowistryClient;
  org: Organization;
}

/** Organization home: its products, each with the projects inside it. */
export default function OrgOverviewPage({ client, org }: Props) {
  const products = useResource(() => client.products(org.slug).list(), [org.id]);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Organizations", to: paths.orgs() }, { label: org.name }]}
        title={org.name}
        icon={BuildingIcon}
        subtitle="Organization overview"
        actions={<Link to={paths.org(org.slug, "settings")} className={btnSecondary}>
          <SettingsIcon aria-hidden="true" className="size-4" />Organization settings
        </Link>}
      />
      <div className="grid items-start gap-5 px-4 py-6 sm:px-8 lg:grid-cols-3">
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <h2 className="text-lg font-semibold">Organization details</h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-neutral-300">
            {org.description ?? "No description yet — add one in Settings."}
          </p>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-neutral-400">Slug</dt>
              <dd className="rounded bg-slate-100 dark:bg-neutral-800 px-2 py-0.5 font-mono text-xs text-slate-600 dark:text-neutral-300">{org.slug}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500 dark:text-neutral-400">Created</dt>
              <dd className="text-slate-700 dark:text-neutral-300">
                {new Date(org.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-sm lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-neutral-800 px-6 py-4">
            <div><h2 className="text-lg font-semibold">Products</h2>
              <p className="mt-0.5 text-sm text-slate-500 dark:text-neutral-400">A product groups its projects — frontend, backend, infra.</p></div>
            <Link to={paths.org(org.slug, "projects")} className="inline-flex h-9 items-center rounded-md border border-slate-200 px-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800">
              Manage
            </Link>
          </div>
          {products.error !== null ? <Alert variant="error">{products.error}</Alert> : products.data === undefined ? (
            <Loading label="Loading products…" />
          ) : products.data.items.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <FolderPlusIcon className="mx-auto h-8 w-8 text-slate-300 dark:text-neutral-600" strokeWidth={1.4} />
              <p className="mt-3 text-sm text-slate-500 dark:text-neutral-400">No products yet.</p>
              <Link to={paths.org(org.slug, "projects")}
                className="mt-4 inline-flex h-9 items-center rounded-md border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800">
                Create a product
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {products.data.items.map(product => (
                <li key={product.id}>
                  <Link to={paths.product(org.slug, product.slug)}
                    className="group flex items-center gap-3 px-6 py-3.5 transition-colors hover:bg-slate-50 dark:hover:bg-neutral-800">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 transition-colors group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:bg-neutral-800 dark:text-neutral-400 dark:group-hover:bg-indigo-500/15 dark:group-hover:text-indigo-300">
                      <FolderIcon className="h-[18px] w-[18px]" strokeWidth={1.6} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900 dark:text-neutral-100 group-hover:text-indigo-700 dark:group-hover:text-indigo-300">
                        {product.name}
                      </span>
                      <span className="block truncate text-xs text-slate-500 dark:text-neutral-400">
                        {product.description ?? "No description"}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] tabular-nums text-slate-500 dark:bg-neutral-800 dark:text-neutral-400">
                      {product.projectCount} project{product.projectCount === 1 ? "" : "s"}
                    </span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-slate-300 dark:text-neutral-600 transition-colors group-hover:text-indigo-500" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
