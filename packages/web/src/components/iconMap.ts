import type { LucideIcon } from "lucide-react";
import type { IconName } from "@flowistry/core";
import {
  BoardsIcon, BookOpenIcon, BotIcon, CalendarDaysIcon, CalendarIcon, CalendarPlusIcon, CalendarSearchIcon,
  CaseLowerIcon, CaseUpperIcon, CircleXIcon, ClipboardCheckIcon, CombineIcon, CommentAddIcon, CommentIcon,
  DownloadIcon, EditIcon, EraserIcon, ExpressionIcon, EyeIcon, FileCodeIcon, FilePenIcon, FilePlusIcon,
  FilterIcon, FlagIcon, FolderOpenIcon, FolderTreeIcon, GlobeIcon, HourglassIcon, LinkIcon, ListIcon, MergeIcon,
  PackageIcon, PipelineIcon, PlusIcon, RenameIcon, RepoIcon, RunIcon, SaveIcon, ScissorsIcon, SearchIcon, SparklesIcon,
  RouteIcon, SplitIcon, TerminalIcon, TicketIcon, TrashIcon, UploadIcon, WrenchIcon, ZapIcon,
} from "./icons.js";

/** Icon keys from core, resolved to components in one place. */
export const ICON_COMPONENTS: Record<IconName, LucideIcon> = {
  run: RunIcon, plus: PlusIcon, rename: RenameIcon, boards: BoardsIcon, trash: TrashIcon, edit: EditIcon,
  eye: EyeIcon, clipboardCheck: ClipboardCheckIcon, caseUpper: CaseUpperIcon, caseLower: CaseLowerIcon,
  scissors: ScissorsIcon, combine: CombineIcon, split: SplitIcon, route: RouteIcon, merge: MergeIcon, sparkles: SparklesIcon,
  flag: FlagIcon, filter: FilterIcon, zap: ZapIcon, ticket: TicketIcon, braces: ExpressionIcon,
  wrench: WrenchIcon, bot: BotIcon, list: ListIcon, book: BookOpenIcon, package: PackageIcon, error: CircleXIcon,
  globe: GlobeIcon, link: LinkIcon, upload: UploadIcon, download: DownloadIcon, comment: CommentIcon,
  commentAdd: CommentAddIcon, folder: FolderOpenIcon, folderTree: FolderTreeIcon, filePlus: FilePlusIcon,
  filePen: FilePenIcon, fileCode: FileCodeIcon, save: SaveIcon, search: SearchIcon, repo: RepoIcon,
  calendarClock: CalendarIcon, calendarSearch: CalendarSearchIcon, calendarDays: CalendarDaysIcon,
  calendarPlus: CalendarPlusIcon, hourglass: HourglassIcon, terminal: TerminalIcon, eraser: EraserIcon,
  workflow: PipelineIcon,
};

export function iconFor(name: IconName): LucideIcon {
  return ICON_COMPONENTS[name];
}
