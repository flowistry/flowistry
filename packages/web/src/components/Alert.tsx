import type { ReactNode } from "react";
import { ErrorIcon, SuccessIcon, WarningIcon, InfoIcon } from "./icons.js";

type Variant = "error" | "warning" | "success" | "info";

const styles: Record<Variant, { box: string; icon: string; Icon: typeof ErrorIcon }> = {
  error: {
    box: "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300",
    icon: "text-red-500 dark:text-red-400",
    Icon: ErrorIcon,
  },
  warning: {
    box: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
    icon: "text-amber-500 dark:text-amber-400",
    Icon: WarningIcon,
  },
  success: {
    box: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300",
    icon: "text-emerald-600 dark:text-emerald-400",
    Icon: SuccessIcon,
  },
  info: {
    box: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300",
    icon: "text-sky-500 dark:text-sky-400",
    Icon: InfoIcon,
  },
};

interface Props {
  variant?: Variant;
  /** Optional bold first line, e.g. "Could not save". */
  title?: string;
  /** Message body — always a human-readable sentence (see apiErrorMessage). */
  children: ReactNode;
  className?: string;
}

/**
 * Inline status banner: tinted card with a leading icon. Use `error` for
 * failures, `warning` for proactive cautions, `success` for confirmations,
 * `info` for neutral notes.
 */
export default function Alert({ variant = "info", title, children, className = "" }: Props) {
  const { box, icon, Icon } = styles[variant];
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm ${box} ${className}`}
    >
      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${icon}`} />
      <div className="min-w-0">
        {title !== undefined && <p className="font-semibold">{title}</p>}
        <div className={title !== undefined ? "mt-0.5" : ""}>{children}</div>
      </div>
    </div>
  );
}
