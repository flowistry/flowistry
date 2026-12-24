import type { LucideIcon } from "lucide-react";
import type { Organization } from "@flowistry/core";
import { paths } from "../router.js";
import PageHeader from "../components/PageHeader.js";
import EmptyState from "../components/EmptyState.js";
import { SettingsIcon, UsersIcon } from "../components/icons.js";

const ORG_SECTION_META: Record<string, { label: string; icon: LucideIcon; blurb: string }> = {
  members: {
    label: "Members",
    icon: UsersIcon,
    blurb: "Per-organization membership and role assignments arrive when roles grow scopes.",
  },
  settings: {
    label: "Settings",
    icon: SettingsIcon,
    blurb: "Organization settings (name, description, policies) arrive with the M1 CRUD pass.",
  },
};

interface Props {
  org: Organization;
  section: "members" | "settings";
}

/** Blank placeholder pages for organization sub-sections. */
export default function OrgSectionPage({ org, section }: Props) {
  const meta = ORG_SECTION_META[section] ?? ORG_SECTION_META.settings!;
  return (
    <>
      <PageHeader
        crumbs={[
          { label: "Organizations", to: paths.orgs() },
          { label: org.name, to: paths.org(org.slug) },
          { label: meta.label },
        ]}
        title={meta.label}
        icon={meta.icon}
        subtitle={`${org.name} · ${meta.label.toLowerCase()}`}
      />
      <div className="px-4 py-6 sm:px-8">
        <EmptyState icon={meta.icon} title={`${meta.label} is empty`} description={meta.blurb} />
      </div>
    </>
  );
}
