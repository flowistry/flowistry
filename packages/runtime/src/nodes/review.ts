import { reviewOperation } from "@flowistry/core";
import type { NodeContext, Ports } from "./types.js";

/** Keep the checkout token in the run, never in agent-controlled text. */
export async function review({ node, inputs, data, run }: NodeContext): Promise<Ports> {
  if (!data.review || !run) throw new Error("Code reviews are unavailable in this runtime.");
  const operation = reviewOperation.parse(node.kind.slice("review.".length));
  const args = Object.fromEntries(Object.entries(inputs).filter(([, value]) => value !== ""));
  if (operation === "checkout_branch" || operation === "checkout") {
    if (!data.cloneRepository) throw new Error("Git checkout unavailable.");
    const meta = await data.review(operation, args);
    const clone = await data.cloneRepository({ repository: meta.repository, sourceBranch: meta.sourceBranch, directory: inputs.destination });
    if (clone.commit !== meta.head) throw new Error("Checkout does not match the pinned commit.");
    if (operation === "checkout_branch") run.ticketBranch = meta;
    return { ...meta, directory: clone.directory };
  }
  if (operation === "publish") {
    const branch = run.ticketBranch;
    if (!branch || !data.pushBranch) throw new Error("Checkout the ticket branch before pushing.");
    const pushed = await data.pushBranch({ repository: branch.repository });
    const result = await data.review(operation, { ...args, branchId: branch.branchId!, head: branch.head!,
      ref: pushed.ref, commit: pushed.commit });
    run.ticketBranch = result;
    return result;
  }
  if (operation === "create" && run.ticketBranch)
    return data.review(operation, { branchId: run.ticketBranch.branchId!, head: run.ticketBranch.head!, ...args });
  return data.review(operation, args);
}
