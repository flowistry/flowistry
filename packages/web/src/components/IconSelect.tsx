import type { TicketStatusColor, TicketStatusIcon } from "@flowistry/core";
import { Select } from "./Select.js";
import { StatusIcon } from "./StatusIcon.js";

/** One choice in an `IconSelect`; icon + color come from the board vocabulary. */
export interface IconOption {
  value: string;
  label: string;
  icon: TicketStatusIcon;
  color: TicketStatusColor;
}

/** Searchable select whose options carry board icons, backed by the shared `Select`. */
export function IconSelect({ value, options, onChange, disabled = false, label, idleClassName }: {
  value: string; options: IconOption[]; onChange: (value: string) => void; disabled?: boolean; label: string;
  /** Inline editing: show a plain value until focused/opened. */
  idleClassName?: string;
}) {
  return <Select label={label} value={value} options={options.map(option => ({
    value: option.value,
    label: option.label,
    leading: <StatusIcon name={option.icon} color={option.color} className="size-4 shrink-0" />,
  }))} onChange={onChange} disabled={disabled} buttonClassName={idleClassName} />;
}
