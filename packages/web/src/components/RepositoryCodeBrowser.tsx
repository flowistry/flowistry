import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  REPOSITORY_PROVIDER_LABELS, type FlowistryClient, type Organization, type Project, type Repository,
  type RepositoryFileResponse, type RepositoryRunBranch, type RepositorySearchMode, type RepositorySearchResponse,
  type RepositoryTreeEntry,
} from "@flowistry/core";
import Alert from "./Alert.js";
import CommentBody from "./CommentBody.js";
import PageHeader from "./PageHeader.js";
import {
  ArrowLeftIcon, CheckIcon, ChevronDownIcon, ChevronRightIcon, CodeIcon, CopyIcon, ErrorIcon,
  EyeIcon, FileCodeIcon, FileIcon, ImageFileIcon, FileTextIcon, FolderIcon, FolderOpenIcon, HistoryIcon,
  JsonFileIcon, LinkIcon, RefreshIcon, RepoIcon, SearchIcon, XIcon,
  RunningIcon,
} from "./icons.js";
import {
  apiErrorMessage, btnPrimary, btnSecondary, formatRelative, inputCls,
} from "./ui.js";
import { paths } from "../router.js";
import { codeLanguage, highlightCodeLines, type CodeToken } from "./codeHighlight.js";

interface Props {
  client: FlowistryClient;
  org: Organization;
  project: Project;
  repo: Repository;
  repos: Repository[];
  canSync: boolean;
  syncing: boolean;
  onSync: () => void;
  onSelectRepository: (repositoryId: string) => void;
  onManage: () => void;
}

type ReposApi = ReturnType<FlowistryClient["repositories"]>;
const PAGE_LINES = 500;
const selectCls = "h-8 w-auto cursor-pointer truncate rounded-md border border-slate-300 bg-white px-2 text-xs text-slate-900 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:cursor-default disabled:opacity-50 dark:border-neutral-600 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:ring-indigo-500/20";

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 ** 2) return `${(size / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KiB`;
  return `${(size / 1024 ** 2).toLocaleString(undefined, { maximumFractionDigits: 1 })} MiB`;
}

function shortSha(sha: string | null | undefined): string {
  return sha === null || sha === undefined ? "—" : sha.slice(0, 8);
}

function branchStorageKey(repoId: string): string {
  return `flowistry:repo-branch:${repoId}`;
}

function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

function syncedBranchesOf(repo: Repository) {
  return repo.branches.filter(branch => branch.syncStatus === "synced" && branch.lastCommitSha !== null);
}

function runBranchesOf(repo: Repository): RepositoryRunBranch[] {
  return repo.runBranches ?? [];
}

function validBranchValue(repo: Repository, value: string): boolean {
  return syncedBranchesOf(repo).some(branch => branch.name === value)
    || runBranchesOf(repo).some(branch => branch.ref === value);
}

function pickInitialBranch(repo: Repository): string {
  const synced = syncedBranchesOf(repo);
  const runBranches = runBranchesOf(repo);
  try {
    const remembered = sessionStorage.getItem(branchStorageKey(repo.id));
    if (remembered !== null && validBranchValue(repo, remembered)) return remembered;
  } catch { /* storage may be unavailable */ }
  const fallback = synced.find(branch => branch.isDefault) ?? synced[0];
  return fallback?.name ?? runBranches[0]?.ref ?? repo.defaultBranch;
}

function fileKind(name: string, type: RepositoryTreeEntry["type"]): { Icon: LucideIcon; cls: string; label: string } {
  if (type === "directory") return { Icon: FolderIcon, cls: "text-amber-500", label: "Folder" };
  if (type === "symlink") return { Icon: LinkIcon, cls: "text-slate-500", label: "Symlink" };
  if (type === "submodule") return { Icon: FolderIcon, cls: "text-slate-500", label: "Submodule" };
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const label = ext === "" ? "File" : ext.toUpperCase();
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "cs", "cpp", "c", "h", "rb", "php", "sh", "sql"].includes(ext)) {
    return { Icon: FileCodeIcon, cls: "text-sky-500 dark:text-sky-400", label };
  }
  if (["json", "jsonc"].includes(ext)) return { Icon: JsonFileIcon, cls: "text-amber-500 dark:text-amber-400", label };
  if (["css", "scss", "sass", "less", "html", "svg", "vue", "svelte"].includes(ext)) {
    return { Icon: FileCodeIcon, cls: "text-pink-500 dark:text-pink-400", label };
  }
  if (["png", "jpg", "jpeg", "gif", "webp", "ico", "avif"].includes(ext)) {
    return { Icon: ImageFileIcon, cls: "text-violet-500 dark:text-violet-400", label };
  }
  if (["md", "txt", "rst", "csv", "pdf"].includes(ext)) return { Icon: FileTextIcon, cls: "text-slate-500", label };
  if (["yml", "yaml", "toml", "ini", "xml", "config", "lock", "env"].includes(ext) || /^(dockerfile|\.gitignore|\.npmrc|\.env)/i.test(name)) {
    return { Icon: FileCodeIcon, cls: "text-slate-500", label };
  }
  return { Icon: FileIcon, cls: "text-slate-500", label };
}

function FileKindIcon({ name, type, open, className = "size-4 shrink-0" }: {
  name: string; type: RepositoryTreeEntry["type"]; open?: boolean; className?: string;
}) {
  if (type === "directory") {
    const Icon = open === true ? FolderOpenIcon : FolderIcon;
    return <Icon aria-hidden="true" className={`${className} text-amber-500`} />;
  }
  const kind = fileKind(name, type);
  return <kind.Icon aria-hidden="true" className={`${className} ${kind.cls}`} />;
}

/**
 * Read-only repository code browser over the local bare cache: branch switcher, file tree,
 * filename/content search and a line-numbered file viewer. Mirrors are already kept up to date by
 * the repository sync loop, so browsing only reads local Git objects and never touches the remote.
 */
export default function RepositoryCodeBrowser({
  client, org, project, repo, repos, canSync, syncing, onSync, onSelectRepository, onManage,
}: Props) {
  const api = useMemo(() => client.repositories(org.slug, project.id), [client, org.slug, project.id]);
  const [selectedBranch, setSelectedBranch] = useState(() => pickInitialBranch(repo));
  const [filePath, setFilePath] = useState<string | null>(null);
  const [file, setFile] = useState<RepositoryFileResponse | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [targetLine, setTargetLine] = useState<number | null>(null);
  const [fileView, setFileView] = useState<"preview" | "source">("preview");
  const [filePage, setFilePage] = useState(0);
  const [copied, setCopied] = useState(false);
  const [highlightedLines, setHighlightedLines] = useState<CodeToken[][] | null>(null);
  const fileReq = useRef(0);
  const codeScroll = useRef<HTMLDivElement>(null);

  const [searchMode, setSearchMode] = useState<RepositorySearchMode>("name");
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<RepositorySearchResponse | null>(null);
  const searchSeq = useRef(0);
  const searchWrap = useRef<HTMLDivElement>(null);

  const runBranches = runBranchesOf(repo);
  const trackedBranch = repo.branches.find(branch => branch.name === selectedBranch);
  const runBranch = runBranches.find(branch => branch.ref === selectedBranch);
  const branchRow = trackedBranch;
  const branchReady = trackedBranch !== undefined
    ? trackedBranch.syncStatus === "synced" && trackedBranch.lastCommitSha !== null
    : runBranch !== undefined && runBranch.commitSha !== "";
  const branchCommitSha = trackedBranch?.lastCommitSha ?? runBranch?.commitSha ?? null;
  const branchLabel = runBranch !== undefined ? runBranch.name : selectedBranch;
  const orgRepoPath = paths.project(org.slug, project.productSlug, project.slug, "repos");

  // Keep the selection valid when a branch becomes available or disappears after a sync/edit.
  useEffect(() => {
    if (validBranchValue(repo, selectedBranch)) return;
    const next = pickInitialBranch(repo);
    if (next !== selectedBranch) setSelectedBranch(next);
  }, [repo, selectedBranch]);

  useEffect(() => {
    try { sessionStorage.setItem(branchStorageKey(repo.id), selectedBranch); } catch { /* optional */ }
  }, [repo.id, selectedBranch]);

  useEffect(() => {
    fileReq.current++;
    setFilePath(null);
    setFile(null);
    setFileError(null);
    setFileLoading(false);
    setTargetLine(null);
    setFileView("preview");
    setFilePage(0);
    setQuery("");
    setSearchResults(null);
    setSearchError(null);
    setSearchOpen(false);
  }, [selectedBranch]);

  const openFile = useCallback(async (path: string, line?: number) => {
    const req = ++fileReq.current;
    setFilePath(path);
    setFile(null);
    setFileError(null);
    setFileLoading(true);
    setTargetLine(line ?? null);
    // Markdown opens rendered; a content-search match opens at its source line instead.
    setFileView(line !== undefined && line > 0 ? "source" : "preview");
    setFilePage(line !== undefined && line > 0 ? Math.floor((line - 1) / PAGE_LINES) : 0);
    setCopied(false);
    try {
      const result = await api.file(repo.id, { branch: selectedBranch, path });
      if (req !== fileReq.current) return;
      setFile(result);
      if (line !== undefined && line > 0) setFilePage(Math.floor((line - 1) / PAGE_LINES));
    } catch (err) {
      if (req === fileReq.current) setFileError(apiErrorMessage(err));
    } finally {
      if (req === fileReq.current) setFileLoading(false);
    }
  }, [api, repo.id, selectedBranch]);

  useEffect(() => {
    const q = query.trim();
    if (q === "" || !branchReady) {
      searchSeq.current++;
      setSearchResults(null);
      setSearchError(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    setSearchOpen(true);
    const seq = ++searchSeq.current;
    const timer = window.setTimeout(() => {
      void api.search(repo.id, { branch: selectedBranch, query: q, mode: searchMode }).then(
        result => {
          if (seq !== searchSeq.current) return;
          setSearchResults(result);
          setSearchError(null);
          setSearching(false);
        },
        (err: unknown) => {
          if (seq !== searchSeq.current) return;
          setSearchResults(null);
          setSearchError(apiErrorMessage(err));
          setSearching(false);
        },
      );
    }, 320);
    return () => window.clearTimeout(timer);
  }, [api, repo.id, selectedBranch, branchReady, query, searchMode]);

  const searchHighlighted = useMemo(() => {
    if (searchResults === null || searchResults.mode !== "content") return [];
    return searchResults.results.map(result => {
      if (result.text === null) return null;
      const line = result.text.trim();
      if (line === "") return null;
      try {
        return highlightCodeLines(line, codeLanguage(result.path))[0] ?? null;
      } catch {
        return null;
      }
    });
  }, [searchResults]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (searchWrap.current !== null && !searchWrap.current.contains(event.target as Node)) setSearchOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  const lines = file?.text !== null && file?.text !== undefined ? file.text.split("\n") : [];
  const markdownFile = filePath !== null && isMarkdownPath(filePath);
  const canPreviewMarkdown = markdownFile && file !== null && file.text !== null && !file.symlink && !file.lfs;
  const markdownPreview = canPreviewMarkdown && fileView === "preview";
  const totalPages = Math.max(1, Math.ceil(lines.length / PAGE_LINES));
  const safePage = Math.min(filePage, totalPages - 1);
  const pageStart = safePage * PAGE_LINES;
  const pageLines = lines.slice(pageStart, pageStart + PAGE_LINES);

  useEffect(() => {
    setHighlightedLines(null);
    if (filePath === null || file?.text === null || file?.text === undefined) return;
    const language = codeLanguage(filePath);
    if (language === "plaintext" || file.text.length > 120_000) return;
    // Tokenize off the immediate paint path. Workers cannot host lowlight's browser bundle
    // (its entity decoder expects a DOM document), so this runs on the main thread after paint.
    let live = true;
    const timer = window.setTimeout(() => {
      if (!live) return;
      try {
        setHighlightedLines(highlightCodeLines(file.text!, language));
      } catch {
        setHighlightedLines(null);
      }
    }, 0);
    return () => { live = false; window.clearTimeout(timer); };
  }, [file, filePath]);

  useEffect(() => {
    const scroller = codeScroll.current;
    if (scroller === null) return;
    const target = scroller.querySelector<HTMLElement>('[data-target="true"]');
    if (target !== null) scroller.scrollTop = Math.max(0, target.offsetTop - scroller.clientHeight / 2);
    else scroller.scrollTop = 0;
  }, [file, filePage, fileView, targetLine]);

  function chooseBranch(value: string) {
    if (validBranchValue(repo, value)) setSelectedBranch(value);
  }

  async function copyPath() {
    if (filePath === null) return;
    try {
      await navigator.clipboard.writeText(filePath);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard may be blocked */ }
  }

  function resetFile() {
    fileReq.current++;
    setFilePath(null);
    setFile(null);
    setFileError(null);
    setFileLoading(false);
    setTargetLine(null);
    setFileView("preview");
  }

  const syncedCount = syncedBranchesOf(repo).length;
  const runBranchCount = runBranches.length;

  return <>
    <PageHeader icon={RepoIcon}
      crumbs={[
        { label: org.name, to: paths.org(org.slug) },
        { label: project.productName, to: paths.product(org.slug, project.productSlug) },
        { label: project.name, to: paths.project(org.slug, project.productSlug, project.slug) },
        { label: "Repos", to: orgRepoPath },
        { label: repo.name },
      ]}
      title={repo.name}
      subtitle={`${REPOSITORY_PROVIDER_LABELS[repo.provider]} · code browser over the local read-only cache`}
      actions={<>
        <button className={btnSecondary} onClick={onManage}>
          <ArrowLeftIcon aria-hidden="true" className="size-4" />Manage repos
        </button>
        {canSync && <button className={btnPrimary} disabled={syncing} onClick={onSync}>
          <RefreshIcon aria-hidden="true" className={`size-4 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing…" : "Sync now"}
        </button>}
      </>}
    />

    <div className="space-y-4 px-4 py-5 sm:px-8">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
            <RepoIcon aria-hidden="true" className="size-4 shrink-0" />
            <span>Repo</span>
            <select className={`${selectCls} w-[10.5rem] max-w-[38vw]`} value={repo.id}
              disabled={repos.length <= 1} title={repo.name}
              aria-label="Repository"
              onChange={event => onSelectRepository(event.target.value)}>
              {repos.map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
            <span>Branch</span>
            <select className={`${selectCls} w-[14rem] max-w-[42vw] font-mono`} value={selectedBranch}
              disabled={repo.branches.length === 0 && runBranchCount === 0} title={branchLabel} aria-label="Branch"
              onChange={event => chooseBranch(event.target.value)}>
              {repo.branches.length === 0 && runBranchCount === 0 && <option value="">No branches</option>}
              {repo.branches.length > 0 && <optgroup label="Tracked branches">
                {repo.branches.map(branch => <option key={branch.id} value={branch.name}
                  disabled={branch.syncStatus !== "synced" || branch.lastCommitSha === null}>
                  {branch.name}{branch.isDefault ? " (default)" : ""}{branch.syncStatus !== "synced" ? " — not synced" : ""}
                </option>)}
              </optgroup>}
              {runBranches.length > 0 && <optgroup label="Run branches">
                {runBranches.map(branch => <option key={branch.ref} value={branch.ref}>
                  {branch.name} · {branch.runId.slice(0, 8)}
                </option>)}
              </optgroup>}
            </select>
          </label>

          <div className="relative min-w-[16rem] flex-1" ref={searchWrap}>
            <div className="flex items-center gap-2">
              <div className="flex shrink-0 rounded-md border border-slate-300 p-0.5 dark:border-neutral-700" role="group" aria-label="Search mode">
                {(["name", "content"] as const).map(mode => <button key={mode} type="button"
                  aria-pressed={searchMode === mode}
                  disabled={!branchReady}
                  onClick={() => { setSearchMode(mode); setSearchResults(null); setSearchError(null); }}
                  className={`h-8 cursor-pointer rounded px-2 text-xs font-medium transition-colors disabled:cursor-default disabled:opacity-40 ${
                    searchMode === mode
                      ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                      : "text-slate-500 hover:text-slate-700 dark:text-neutral-400 dark:hover:text-neutral-200"}`}>
                  {mode === "name" ? "Path" : "Content"}
                </button>)}
              </div>
              <div className="relative min-w-0 flex-1">
                <SearchIcon aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <input className={`${inputCls} pl-8 pr-8`} value={query} disabled={!branchReady}
                  placeholder={searchMode === "name" ? "Search file paths…" : "Search text in files…"}
                  maxLength={200}
                  onChange={event => setQuery(event.target.value)}
                  onFocus={() => { if (query.trim() !== "" && branchReady) setSearchOpen(true); }}
                  onKeyDown={event => { if (event.key === "Escape") setSearchOpen(false); }} />
                {searching && <RunningIcon aria-hidden="true" className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-slate-400" />}
                {!searching && query !== "" && <button type="button" aria-label="Clear search"
                  onClick={() => { setQuery(""); setSearchOpen(false); }}
                  className="absolute right-2 top-1/2 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-neutral-800">
                  <XIcon aria-hidden="true" className="size-3.5" /></button>}
              </div>
            </div>

            {searchOpen && query.trim() !== "" && <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-[26rem] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-neutral-700 dark:bg-neutral-900">
              {searchError !== null ? <div className="p-2"><Alert variant="error">{searchError}</Alert></div>
                : searching && searchResults === null ? <div className="flex items-center gap-2 px-2 py-3 text-sm text-slate-500 dark:text-neutral-400">
                  <RunningIcon aria-hidden="true" className="size-4 animate-spin" />Searching cached snapshot…
                </div>
                : searchResults !== null && searchResults.results.length === 0 ? <p className="px-2 py-3 text-sm text-slate-500 dark:text-neutral-400">No matches.</p>
                : searchResults !== null && <>
                  <p className="px-2 py-1.5 text-xs text-slate-500 dark:text-neutral-400">
                    {searchResults.total} match{searchResults.total === 1 ? "" : "es"}
                    {searchResults.more ? ` · showing first ${searchResults.results.length}` : ""}
                  </p>
                  <ul>
                    {searchResults.results.map((result, index) => {
                      const slash = result.path.lastIndexOf("/");
                      const base = slash >= 0 ? result.path.slice(slash + 1) : result.path;
                      const dir = slash >= 0 ? result.path.slice(0, slash) : "";
                      return <li key={`${result.path}:${result.line ?? 0}:${index}`}>
                        <button type="button"
                          className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-50 dark:hover:bg-neutral-800"
                          onClick={() => { setSearchOpen(false); void openFile(result.path, result.line ?? undefined); }}>
                          <FileKindIcon name={base} type="file" className="mt-0.5 size-4 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-baseline gap-x-2">
                              <span className="truncate text-sm font-medium text-slate-900 dark:text-neutral-100">{base}</span>
                              {result.line !== null && <span className="text-[11px] text-slate-400 dark:text-neutral-500">line {result.line}</span>}
                            </span>
                            {dir !== "" && <span className="block truncate text-xs text-slate-400 dark:text-neutral-500">{dir}</span>}
                            {result.text !== null && <code className="code-highlight mt-0.5 block truncate text-xs text-slate-600 dark:text-neutral-300">
                              {searchHighlighted[index]?.length
                                ? searchHighlighted[index]!.map((token, tokenIndex) => (
                                  <span key={tokenIndex} className={token.className}>{token.text}</span>
                                ))
                                : (result.text.trim() || " ")}
                            </code>}
                          </span>
                        </button>
                      </li>;
                    })}
                  </ul>
                </>}
            </div>}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-neutral-400">
          <span className="inline-flex items-center gap-1.5">
            <HistoryIcon aria-hidden="true" className="size-3.5" />
            {branchReady
              ? <>{runBranch !== undefined ? "Run branch snapshot" : "Cached snapshot"} <code className="font-mono text-slate-700 dark:text-neutral-300" title={branchCommitSha ?? undefined}>{shortSha(branchCommitSha)}</code></>
              : "No synced branch selected"}
          </span>
          {branchReady && trackedBranch !== undefined && trackedBranch.lastSyncedAt !== null && <span title={new Date(trackedBranch.lastSyncedAt).toLocaleString()}>
            Synced {formatRelative(trackedBranch.lastSyncedAt)}
          </span>}
          {runBranch !== undefined && <span title={runBranch.ref}>
            Pushed by run <code className="font-mono text-slate-700 dark:text-neutral-300">{runBranch.runId.slice(0, 8)}</code>
          </span>}
          {repo.url !== "" && <a href={repo.url} target="_blank" rel="noreferrer" className="max-w-[30rem] truncate font-mono text-indigo-600 hover:underline dark:text-indigo-400">{repo.url}</a>}
          <span>Read-only · {syncedCount} synced branch{syncedCount === 1 ? "" : "es"}{runBranchCount > 0 ? ` · ${runBranchCount} run branch${runBranchCount === 1 ? "" : "es"}` : ""}</span>
        </div>
      </section>

      {!branchReady && <Alert variant="warning" title="This branch is not synced">
        {runBranch !== undefined
          ? "The run branch is no longer available in the local repository cache."
          : branchRow?.syncError ?? "Select a synced tracked branch, or run Sync now. Branch errors are shown in Repositories."}
      </Alert>}

      {branchReady && <div className="grid items-start gap-4 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <aside className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2.5 dark:border-neutral-800">
            <h2 className="text-sm font-semibold">Files</h2>
            <span className="truncate font-mono text-[11px] text-slate-400 dark:text-neutral-500" title={branchCommitSha ?? undefined}>
              {branchLabel}
            </span>
          </div>
          <div className="max-h-[calc(100dvh-17rem)] min-h-[22rem] overflow-y-auto p-1.5">
            <DirectoryList key={`${selectedBranch}:${branchCommitSha}`} api={api} repoId={repo.id}
              branch={selectedBranch} commitSha={branchCommitSha!} path="" depth={0}
              selectedPath={filePath} onOpenFile={path => void openFile(path)} />
          </div>
        </aside>

        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-neutral-800">
            {filePath !== null
              ? <>
                <FileKindIcon name={filePath.split("/").pop() ?? filePath} type="file" className="size-4 shrink-0" />
                <code className="min-w-0 flex-1 truncate font-mono text-xs font-medium text-slate-800 dark:text-neutral-200" title={filePath}>{filePath}</code>
                {file !== null && <span className="text-xs text-slate-400 dark:text-neutral-500">
                  {formatBytes(file.size)} · {shortSha(file.commitSha)}
                </span>}
                {canPreviewMarkdown && <div className="flex shrink-0 rounded-md border border-slate-300 p-0.5 dark:border-neutral-700" role="group" aria-label="Markdown view">
                  {(["preview", "source"] as const).map(mode => <button key={mode} type="button"
                    aria-pressed={fileView === mode} onClick={() => setFileView(mode)}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded px-2 text-xs font-medium transition-colors ${
                      fileView === mode
                        ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
                        : "text-slate-500 hover:text-slate-700 dark:text-neutral-400 dark:hover:text-neutral-200"}`}>
                    {mode === "preview"
                      ? <><EyeIcon aria-hidden="true" className="size-3.5" />Preview</>
                      : <><CodeIcon aria-hidden="true" className="size-3.5" />Raw</>}
                  </button>)}
                </div>}
                <button type="button" className="grid size-7 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                  title={copied ? "Copied" : "Copy path"} aria-label="Copy path" onClick={() => void copyPath()}>
                  {copied ? <CheckIcon aria-hidden="true" className="size-4 text-emerald-500" /> : <CopyIcon aria-hidden="true" className="size-4" />}
                </button>
                <button type="button" className="grid size-7 cursor-pointer place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
                  title="Close file" aria-label="Close file" onClick={resetFile}>
                  <XIcon aria-hidden="true" className="size-4" />
                </button>
              </>
              : <>
                <CodeIcon aria-hidden="true" className="size-4 text-slate-400" />
                <h2 className="text-sm font-semibold">Code viewer</h2>
              </>}
          </div>

          {filePath === null && <div className="flex min-h-[24rem] flex-col items-center justify-center gap-2 p-8 text-center">
            <CodeIcon aria-hidden="true" className="size-9 text-slate-300 dark:text-neutral-600" />
            <p className="text-sm font-medium text-slate-700 dark:text-neutral-200">Select a file to view its code</p>
            <p className="max-w-sm text-sm text-slate-500 dark:text-neutral-400">
              Expand folders in the tree or search by path/content. Everything is read from the local cached mirror.
            </p>
          </div>}

          {filePath !== null && fileLoading && <div className="flex min-h-[24rem] flex-col items-center justify-center gap-2 p-8 text-center">
            <RunningIcon aria-hidden="true" className="size-6 animate-spin text-indigo-500" />
            <p className="text-sm text-slate-500 dark:text-neutral-400">Loading {filePath}…</p>
          </div>}

          {filePath !== null && !fileLoading && fileError !== null && <div className="p-4">
            <Alert variant="error" title={`Could not open ${filePath}`}>{fileError}</Alert>
          </div>}

          {filePath !== null && !fileLoading && fileError === null && file !== null && <>
            {(file.symlink || file.lfs) && <div className="border-b border-slate-100 px-4 py-2 text-xs text-amber-700 dark:border-neutral-800 dark:text-amber-400">
              {file.symlink ? "Symbolic link: the target path is shown below; following the link is disabled." : "Git LFS pointer: the large object is not downloaded."}
            </div>}
            {file.text === null
              ? <div className="p-4"><Alert variant="info">{file.unavailable ?? "Preview is not available for this file."}</Alert></div>
              : markdownPreview
                ? <div className="max-h-[calc(100dvh-15rem)] min-h-[22rem] overflow-y-auto">
                    <article aria-label={`Rendered ${file.path}`} className="mx-auto max-w-3xl px-5 py-6 sm:px-7">
                      {file.text.trim() === ""
                        ? <p className="text-sm text-slate-400 dark:text-neutral-500">Empty file</p>
                        : <CommentBody text={file.text} />}
                    </article>
                  </div>
                : <>
                  {totalPages > 1 && <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-neutral-800 dark:text-neutral-400">
                    <button type="button" className={btnSecondary} disabled={safePage === 0}
                      onClick={() => { setFilePage(page => Math.max(0, page - 1)); setTargetLine(null); }}>← Previous</button>
                    <span className="tabular-nums">Lines {pageStart + 1}–{Math.min(pageStart + PAGE_LINES, lines.length)} of {lines.length}</span>
                    <button type="button" className={btnSecondary} disabled={safePage + 1 >= totalPages}
                      onClick={() => { setFilePage(page => Math.min(totalPages - 1, page + 1)); setTargetLine(null); }}>Next →</button>
                  </div>}
                  <div ref={codeScroll} className="max-h-[calc(100dvh-15rem)] min-h-[22rem] overflow-auto bg-slate-50/50 dark:bg-neutral-950/40">
                    <pre className="code-highlight min-w-max py-2 font-mono text-xs leading-5">
                      {lines.length === 0
                        ? <span className="block px-4 py-3 text-slate-400 dark:text-neutral-500">Empty file</span>
                        : pageLines.map((text, index) => {
                          const lineNumber = pageStart + index + 1;
                          const isTarget = targetLine !== null && lineNumber === targetLine;
                          return <div key={lineNumber} data-target={isTarget ? "true" : undefined}
                            className={`flex min-h-[1.25rem] ${isTarget ? "bg-indigo-50 dark:bg-indigo-500/15" : "hover:bg-slate-100/70 dark:hover:bg-neutral-800/50"}`}>
                            <span className={`sticky left-0 w-12 shrink-0 select-none border-r border-slate-200 bg-slate-50 pr-2 text-right text-slate-400 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-500 ${isTarget ? "font-semibold text-indigo-600 dark:text-indigo-300" : ""}`}>
                              {lineNumber}
                            </span>
                            <code className={`block whitespace-pre pl-3 pr-4 text-slate-800 dark:text-neutral-200 ${isTarget ? "font-medium" : ""}`}>
                              {text === ""
                                ? " "
                                : highlightedLines?.[lineNumber - 1]?.length
                                  ? highlightedLines[lineNumber - 1]!.map((token, tokenIndex) => (
                                    <span key={tokenIndex} className={token.className}>{token.text}</span>
                                  ))
                                  : text}
                            </code>
                          </div>;
                        })}
                    </pre>
                  </div>
                </>}
          </>}
        </section>
      </div>}
    </div>
  </>;
}

function DirectoryList({ api, repoId, branch, commitSha, path, depth, selectedPath, onOpenFile }: {
  api: ReposApi;
  repoId: string;
  branch: string;
  commitSha: string;
  path: string;
  depth: number;
  selectedPath: string | null;
  onOpenFile: (path: string) => void;
}) {
  const [entries, setEntries] = useState<RepositoryTreeEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const requestSeq = useRef(0);

  const load = useCallback(async (offset: number, append: boolean) => {
    const seq = ++requestSeq.current;
    if (append) setLoadingMore(true);
    else { setLoading(true); setEntries([]); }
    setError(null);
    try {
      const result = await api.tree(repoId, { branch, path: path === "" ? undefined : path, offset });
      if (seq !== requestSeq.current) return;
      setEntries(prev => append ? [...prev, ...result.entries] : result.entries);
      setTotal(result.total);
      setMore(result.more);
    } catch (err) {
      if (seq === requestSeq.current) setError(apiErrorMessage(err));
    } finally {
      if (seq === requestSeq.current) { setLoading(false); setLoadingMore(false); }
    }
  }, [api, repoId, branch, path]);

  useEffect(() => {
    void load(0, false);
    return () => { requestSeq.current++; };
  }, [load, commitSha]);

  function toggleDirectory(fullPath: string) {
    setExpanded(prev => {
      const next = new Set(prev);
      if (next.has(fullPath)) next.delete(fullPath);
      else next.add(fullPath);
      return next;
    });
  }

  return <div>
    {entries.map(entry => {
      const isDirectory = entry.type === "directory";
      const isOpen = isDirectory && expanded.has(entry.path);
      const selected = !isDirectory && selectedPath === entry.path;
      return <div key={entry.path}>
        <button type="button"
          className={`flex w-full cursor-pointer items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs transition-colors ${
            selected
              ? "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"
              : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800"}`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          title={entry.path}
          aria-expanded={isDirectory ? isOpen : undefined}
          onClick={() => {
            if (isDirectory) toggleDirectory(entry.path);
            else onOpenFile(entry.path);
          }}>
          {isDirectory
            ? <span className="grid size-3.5 shrink-0 place-items-center text-slate-400 dark:text-neutral-500">
                {isOpen ? <ChevronDownIcon aria-hidden="true" className="size-3" /> : <ChevronRightIcon aria-hidden="true" className="size-3" />}
              </span>
            : <span className="size-3.5 shrink-0" />}
          <FileKindIcon name={entry.name} type={entry.type} open={isOpen} className="size-4 shrink-0" />
          <span className="min-w-0 flex-1 truncate font-mono">{entry.name}</span>
          {!isDirectory && entry.size !== null && <span className="shrink-0 text-[10px] tabular-nums text-slate-400 dark:text-neutral-500">{formatBytes(entry.size)}</span>}
        </button>
        {isOpen && <DirectoryList api={api} repoId={repoId} branch={branch} commitSha={commitSha}
          path={entry.path} depth={depth + 1} selectedPath={selectedPath} onOpenFile={onOpenFile} />}
      </div>;
    })}
    {loading && <p className="px-2 py-2 text-xs text-slate-400 dark:text-neutral-500">Loading…</p>}
    {error !== null && <div className="px-2 py-2 text-xs text-red-700 dark:text-red-400">
      <span className="flex items-start gap-1.5"><ErrorIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />{error}</span>
      <button type="button" className="mt-1 cursor-pointer underline" onClick={() => void load(entries.length, entries.length > 0)}>Retry</button>
    </div>}
    {!loading && error === null && entries.length === 0 && <p className="px-2 py-2 text-xs text-slate-400 dark:text-neutral-500">Empty folder</p>}
    {more && !loading && error === null && <button type="button" disabled={loadingMore}
      className="mt-1 cursor-pointer px-2 py-1 text-xs font-medium text-indigo-600 hover:underline disabled:cursor-default disabled:opacity-50 dark:text-indigo-400"
      onClick={() => void load(entries.length, true)}>
      {loadingMore ? "Loading…" : `Load more (${total - entries.length} remaining)`}
    </button>}
  </div>;
}
