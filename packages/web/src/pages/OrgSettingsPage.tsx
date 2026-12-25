import MarkdownEditor from "../components/MarkdownEditor.js";
import { useState } from "react";
import type { FormEvent } from "react";
import { grants, type AuthContext, type FlowistryClient, type Organization } from "@flowistry/core";
import { paths } from "../router.js";
import { useResource } from "../useResource.js";
import PageHeader from "../components/PageHeader.js";
import { SettingsIcon } from "../components/icons.js";
import DeleteConfirmModal from "../components/DeleteConfirmModal.js";
import { apiErrorMessage, btnDanger, btnPrimary, inputCls } from "../components/ui.js";
import Alert from "../components/Alert.js";
import SecretsPanel from "../components/SecretsPanel.js";

interface Props {
  client: FlowistryClient;
  ctx: AuthContext;
  org: Organization;
  /** After a successful rename: refresh the org + switcher lists. */
  onSaved: () => void;
  /** After deletion: leave the org. */
  onDeleted: () => void;
}

/** Organization settings: edit details, danger-zone deletion. */
export default function OrgSettingsPage({ client, ctx, org, onSaved, onDeleted }: Props) {
  const canWrite = grants(ctx.permissions, "org:write");
  const canReadSecrets = grants(ctx.permissions, "secret:read");
  const projects = useResource(() => client.listProjects(org.slug), [org.id]);
  const projectCount = projects.data?.items.length ?? 0;

  const [name, setName] = useState(org.name);
  const [description, setDescription] = useState(org.description ?? "");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const [deleting, setDeleting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const dirty = name.trim() !== org.name || description.trim() !== (org.description ?? "");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaveError(null);
    setSaved(false);
    try {
      await client.updateOrg(org.slug, {
        name: name.trim(),
        description: description.trim(),
      });
      onSaved();
      setSaved(true);
      window.setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setSaveError(apiErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await client.deleteOrg(org.slug);
      onDeleted();
    } catch (err) {
      setDeleteError(apiErrorMessage(err));
      setDeleting(false);
    }
  };

  return (
    <>
      <PageHeader
        icon={SettingsIcon}
        crumbs={[
          { label: "Organizations", to: paths.orgs() },
          { label: org.name, to: paths.org(org.slug) },
          { label: "Settings" },
        ]}
        title="Org Settings"
        subtitle={`${org.name} — organization details`}
      />
      <div className="space-y-6 px-4 py-6 sm:px-8">
        <form
          onSubmit={submit}
          className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 p-6 shadow-sm"
        >
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-neutral-500">Details</h2>

          <label className="mt-4 block text-sm font-medium text-slate-700 dark:text-neutral-300">
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canWrite}
              required
              className={`${inputCls} mt-1 disabled:bg-slate-50 dark:disabled:bg-neutral-800/60 disabled:text-slate-500 dark:disabled:text-neutral-400`}
            />
          </label>

          <div className="mt-4 text-sm font-medium text-slate-700 dark:text-neutral-300">
            Description
            <div className="mt-1"><MarkdownEditor label="Description" body={description} onChange={setDescription}
              busy={!canWrite} placeholder="What this organization builds" /></div>
          </div>

          <div className="mt-4 flex items-center justify-between rounded-lg bg-slate-50 dark:bg-neutral-800/60 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-neutral-300">
                Slug <span className="ml-1 font-mono text-indigo-600 dark:text-indigo-400">{org.slug}</span>
              </p>
              <p className="text-xs text-slate-500 dark:text-neutral-400">Used in URLs — stable for the organization's lifetime.</p>
            </div>
            <p className="text-xs text-slate-400 dark:text-neutral-500">
              Created {new Date(org.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
            </p>
          </div>

          {saveError !== null && <Alert variant="error" className="mt-4">{saveError}</Alert>}
          {!canWrite && (
            <p className="mt-4 text-sm text-slate-500 dark:text-neutral-400">You have read-only access to this organization.</p>
          )}

          <div className="mt-5 flex items-center gap-3">
            <button type="submit" className={btnPrimary} disabled={!canWrite || !dirty || busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
            {saved && <span className="text-sm font-medium text-green-600 dark:text-green-400">Saved ✓</span>}
          </div>
        </form>

        {canReadSecrets && (
          <SecretsPanel
            client={client}
            org={org.slug}
            canWrite={grants(ctx.permissions, "secret:write")}
            scopeLabel="organization"
          />
        )}

        {canWrite && (
          <section className="rounded-xl border border-red-200 dark:border-red-500/30 bg-white dark:bg-neutral-900 p-6 shadow-sm">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-red-500 dark:text-red-400">Danger zone</h2>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-neutral-200">Delete this organization</p>
                <p className="text-sm text-slate-500 dark:text-neutral-400">
                  Cascades: its projects and their history are deleted with it.
                </p>
              </div>
              <button
                className={btnDanger}
                onClick={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
                disabled={deleting}
              >
                Delete organization
              </button>
            </div>
          </section>
        )}
      </div>

      {deleteOpen && (
        <DeleteConfirmModal
          title="Delete organization"
          entitySlug={org.slug}
          description={`“${org.name}” and everything inside it disappear for good.`}
          warning={
            projectCount > 0
              ? `This also deletes ${projectCount} project${projectCount === 1 ? "" : "s"} and their history.`
              : undefined
          }
          confirmLabel={`Delete “${org.name}”`}
          busy={deleting}
          error={deleteError}
          onConfirm={remove}
          onClose={() => setDeleteOpen(false)}
        />
      )}
    </>
  );
}
