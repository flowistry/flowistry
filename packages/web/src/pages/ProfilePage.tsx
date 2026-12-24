import type { AuthContext } from "@flowistry/core";
import { paths } from "../router.js";
import PageHeader from "../components/PageHeader.js";
import { UserIcon } from "../components/icons.js";
import UserPanel from "../components/UserPanel.js";

/** The signed-in user's roles and effective permissions, inside the shell. */
export default function ProfilePage({ ctx }: { ctx: AuthContext }) {
  return (
    <>
      <PageHeader
        icon={UserIcon}
        crumbs={[{ label: "Organizations", to: paths.orgs() }, { label: "Profile" }]}
        title="Profile"
        subtitle="Your account on this sync server"
      />
      <div className="px-4 py-6 sm:px-8">
        <UserPanel ctx={ctx} />
      </div>
    </>
  );
}
