import type { LucideIcon } from "lucide-react";
import { nodeDefinitions, nodeGroups, type NodeKind } from "@flowistry/core";
import { MenuPanel, type ContextMenuItem, type MenuSearch } from "./ContextMenu.js";
import { iconFor } from "./iconMap.js";

export const NODE_ICONS = Object.fromEntries(
  nodeDefinitions.map(definition => [definition.kind, iconFor(definition.icon)]),
) as Record<NodeKind, LucideIcon>;


type NodeDefinitionEntry = (typeof nodeDefinitions)[number];
const subgroupOf = (definition: NodeDefinitionEntry): string | undefined =>
  "subgroup" in definition ? definition.subgroup : undefined;

function nodeItem(definition: NodeDefinitionEntry, onPick: (kind: NodeKind) => void): ContextMenuItem {
  return {
    label: definition.label,
    icon: NODE_ICONS[definition.kind]!,
    onClick: () => onPick(definition.kind),
  };
}

/** The Add-node menu, grouped in the order core declares, with optional subgroups as a third level. */
export function nodeMenu(onPick: (kind: NodeKind) => void): ContextMenuItem[] {
  return nodeGroups.map(group => {
    const definitions = nodeDefinitions.filter(definition => definition.group === group.id);
    if (!group.subgroups?.length) {
      return { label: group.label, icon: iconFor(group.icon), submenu: definitions.map(definition => nodeItem(definition, onPick)) };
    }
    const known = new Set(group.subgroups.map(subgroup => subgroup.id));
    const items: ContextMenuItem[] = group.subgroups.map(subgroup => ({
      label: subgroup.label,
      icon: iconFor(subgroup.icon),
      submenu: definitions.filter(definition => subgroupOf(definition) === subgroup.id).map(definition => nodeItem(definition, onPick)),
    })).filter(item => item.submenu!.length > 0);
    for (const definition of definitions) {
      const subgroup = subgroupOf(definition);
      if (subgroup === undefined || !known.has(subgroup)) items.push(nodeItem(definition, onPick));
    }
    return { label: group.label, icon: iconFor(group.icon), submenu: items };
  });
}

/** Flat node results shown while searching the Add-node menu. */
export function nodeSearch(onPick: (kind: NodeKind) => void): MenuSearch {
  return {
    placeholder: "Search nodes…",
    items: nodeDefinitions.map(definition => {
      const group = nodeGroups.find(entry => entry.id === definition.group);
      const subgroup = group?.subgroups?.find(entry => entry.id === subgroupOf(definition));
      return {
        ...nodeItem(definition, onPick),
        description: `${group?.label ?? definition.group}${subgroup ? ` — ${subgroup.label}` : ""}`,
        keywords: `${definition.hint} ${definition.kind}`,
      };
    }),
  };
}

export default function NodePicker({ onPick, onClose }: { onPick: (kind: NodeKind) => void; onClose: () => void }) {
  return <div className="absolute right-0 top-full z-30 w-72 pt-1">
    <MenuPanel label="Add node" items={nodeMenu(onPick)} search={nodeSearch(onPick)} onClose={onClose}
      originClassName="origin-top-right" />
  </div>;
}
