import { useState } from "react";
import type { FormEvent } from "react";
import type { FlowistryClient, Organization } from "@flowistry/core";
import { navigate, paths } from "../router.js";
import DirectoryCard from "../components/DirectoryCard.js";
import EmptyState from "../components/EmptyState.js";
import PageHeader from "../components/PageHeader.js";
import { BuildingIcon, PlusIcon } from "../components/icons.js";
import { apiErrorMessage, btnPrimary, btnSecondary, inputCls, Loading } from "../components/ui.js";
import Alert from "../components/Alert.js";

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

interface Props {
  client: FlowistryClient;
  orgs: Organization[];
  error: string | null;
  loading: boolean;
  onCreated: () => void;
}

/** Landing page: pick an organization or create one (Azure DevOps style). */
export default function OrgsPage({ client, orgs, error, loading, onCreated }: Props) {
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setCreateError(null);
    const finalSlug = slugify(slug !== "" ? slug : name);
    try {
      await client.createOrg({ slug: finalSlug, name: name.trim(), description: description.trim() || undefined });
      onCreated();
      navigate(paths.org(finalSlug));
    } catch (err) {
      setCreateError(apiErrorMessage(err));
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Organizations" }]}
        title="Organizations"
        icon={BuildingIcon}
        subtitle="Choose a workspace to open its projects and pipelines."
        actions={
          <button className={btnPrimary} onClick={() => setFormOpen((o) => !o)}>
            <PlusIcon className="h-4 w-4" />
            New organization
          </button>
        }
      />
      <div className="px-4 py-6 sm:px-8">
        {error !== null && <Alert variant="error" className="mb-4">{error}</Alert>}

        {formOpen && (
          <form
            onSubmit={submit}
            className="mb-6 rounded-xl border border-indigo-200 dark:border-indigo-500/30 bg-white dark:bg-neutral-900 p-5 shadow-sm"
          >
            <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">New organization</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-700 dark:text-neutral-300">
                Name
                <input
                  autoFocus
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Corp"
                  className={`${inputCls} mt-1`}
                />
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-neutral-300">
                Slug
                <input
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  placeholder={slugify(name) || "acme-corp"}
                  pattern="[a-z0-9][a-z0-9-]*"
                  title="Lowercase letters, digits and dashes"
                  className={`${inputCls} mt-1 font-mono`}
                />
              </label>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-700 dark:text-neutral-300">
              Description
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this organization builds"
                className={`${inputCls} mt-1`}
              />
            </label>
            {createError !== null && <Alert variant="error" className="mt-4">{createError}</Alert>}
            <div className="mt-5 flex gap-2">
              <button type="submit" className={btnPrimary} disabled={busy}>
                {busy ? "Creating…" : "Create"}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setFormOpen(false)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {error ? null : loading ? (
          <Loading label="Loading organizations…" />
        ) : orgs.length === 0 && error === null ? (
          <EmptyState icon={BuildingIcon} title="Your workspace starts here" description="Create an organization to group projects and their pipelines." />
        ) : (
          <div>
            <h2 className="mb-3 text-sm font-semibold">Organization directory <span className="ml-1 text-slate-500 dark:text-neutral-400">({orgs.length})</span></h2>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {orgs.map(org => <DirectoryCard key={org.id} entity={org} kind="Organization" to={paths.org(org.slug)} />)}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
