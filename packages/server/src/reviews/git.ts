import type { ReviewDiff, TicketBranch } from "@flowistry/core";
import { AuthError } from "../auth/service.js";
import { GitSyncError, repositoryMirrorPath, runGit, type GitAuth } from "../repositories/cache.js";

type Snapshot = Pick<TicketBranch, "id" | "ticketId" | "repositoryId" | "head" | "base">;

// Content-addressed refs keep old revisions cloneable, including after run retention.
export function sourceBranch(branch: Snapshot) {
  return `flowistry/tickets/${branch.ticketId}/${branch.id}/${branch.head}`;
}
export function reviewGit(cacheDir: string, repositoryId: string, auth?: GitAuth | null) {
  const git = async (...args: string[]) => {
    try {
      return (await runGit([`--git-dir=${repositoryMirrorPath(cacheDir, repositoryId)}`, ...args],
        { cacheDir, auth, timeoutMs: 90000, maxBuffer: 8 * 1024 * 1024 })).stdout;
    } catch (err) {
      if (err instanceof GitSyncError) throw new AuthError(409, err.message);
      throw err;
    }
  };
  const resolve = async (ref: string) => (await git("rev-parse", "--verify", ref + "^{commit}")).trim();
  const ancestor = async (base: string, head: string) => {
    if ((await git("merge-base", base, head)).trim() !== base)
      throw new AuthError(409, "Branch diverged. Integrate the latest changes first.");
  };
  return {
    resolve, ancestor,
    async pin(branch: Snapshot) {
      await git("update-ref", "refs/heads/" + sourceBranch(branch), branch.head);
    },
    async compare(base: string, head: string): Promise<ReviewDiff> {
      const args = ["-c", "core.quotePath=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--find-renames"];
      const diff = await git(...args, base, head, "--");
      const stat = await git(...args, "--stat", base, head, "--");
      const log = await git("log", "--format=%h %s", base + ".." + head, "--");
      return { diff, stat, commits: log.trimEnd().split("\n").filter(Boolean) };
    },
    async integrate(target: string, head: string) {
      if ((await git("merge-base", target, head)).trim() === target) return head;
      let tree: string;
      try { tree = (await git("merge-tree", "--write-tree", target, head)).trim(); }
      catch { throw new AuthError(409, "Conflict with the target branch. Resolve it in a ticket checkout, commit and push again."); }
      return (await git("-c", "user.name=Flowistry", "-c", "user.email=review@flowistry.local",
        "commit-tree", tree, "-p", target, "-p", head, "-m", "Integrate updated review target")).trim();
    },
    async publish(url: string, target: string, base: string, head: string) {
      // Never use the mutable source ref in a push. Explicit lease also rejects target rewinds.
      await ancestor(base, head);
      const ref = "refs/heads/" + target;
      const remote = (await git("ls-remote", "--heads", url, ref)).split("\t")[0];
      if (remote === head) return; // safe retry after an interrupted response
      if (remote !== base) throw new AuthError(409, "Target changed. Sync the repository and update the review before merging.");
      await git("push", "--porcelain", "--force-with-lease=" + ref + ":" + base, url, head + ":" + ref);
    },
  };
}
