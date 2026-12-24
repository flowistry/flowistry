import { useState } from "react";
import type { ReactNode } from "react";
import Modal from "./Modal.js";
import Alert from "./Alert.js";
import { ArrowLeftIcon } from "./icons.js";
import { btnDangerSolid, btnSecondary, inputCls } from "./ui.js";

interface Props {
  /** Dialog title, e.g. "Delete organization". */
  title: string;
  /** Exact slug the user must type to unlock the confirm button. */
  entitySlug: string;
  /** Extra context under the title. */
  description?: ReactNode;
  /** Amber caution banner (e.g. "this also deletes 3 projects"). */
  warning?: string | undefined;
  confirmLabel?: string;
  busy?: boolean;
  /** Server-side failure shown under the input; parent owns it. */
  error?: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

/**
 * GitHub-style destructive-action confirm, two popups:
 * 1. type the entity's exact slug to unlock the delete button;
 * 2. pressing it opens a second "Are you sure?" popup on top, with a Back
 *    button that returns to step 1 keeping the typed slug.
 * A server error closes the second popup and shows the message in the first.
 */
export default function DeleteConfirmModal({
  title,
  entitySlug,
  description,
  warning,
  confirmLabel = "Delete",
  busy = false,
  error = null,
  onConfirm,
  onClose,
}: Props) {
  const [value, setValue] = useState("");
  const [sureOpen, setSureOpen] = useState(false);
  const matches = value.trim() === entitySlug;

  return (
    <>
      <Modal
        title={title}
        description={description}
        onClose={onClose}
        footer={
          <>
            <button className={btnSecondary} onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button className={btnDangerSolid} onClick={() => setSureOpen(true)} disabled={!matches || busy}>
              {confirmLabel}
            </button>
          </>
        }
      >
        {warning !== undefined && <Alert variant="warning">{warning}</Alert>}
        <label className={`${warning !== undefined ? "mt-4 " : ""}block text-sm font-medium text-slate-700 dark:text-neutral-300`}>
          Type{" "}
          <span className="rounded bg-slate-100 dark:bg-neutral-800 px-1.5 py-0.5 font-mono text-[13px] font-semibold text-slate-900 dark:text-neutral-100">
            {entitySlug}
          </span>{" "}
          to confirm
          <input
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={entitySlug}
            spellCheck={false}
            autoComplete="off"
            className={`${inputCls} mt-2 font-mono`}
          />
        </label>
        {error !== null && <Alert variant="error" className="mt-3">{error}</Alert>}
      </Modal>

      {/* Error bounces back to the first popup, so don't stack over it. */}
      {sureOpen && error === null && (
        <Modal
          title="Are you sure?"
          onClose={onClose}
          width="max-w-sm"
          footer={
            <>
              <button className={btnSecondary} onClick={() => setSureOpen(false)} disabled={busy}>
                <ArrowLeftIcon className="h-4 w-4" />
                Back
              </button>
              <button className={btnDangerSolid} onClick={onConfirm} disabled={busy} autoFocus>
                {busy ? "Deleting…" : "Yes, delete"}
              </button>
            </>
          }
        >
          <p className="text-sm text-slate-600 dark:text-neutral-300">
            This action is permanent and cannot be undone.
          </p>
        </Modal>
      )}
    </>
  );
}
