import { makeProfile } from "../../../../registry/ui/effect-auth-ui/account/profile.ts"
import { mountAccount } from "../../../../registry/ui/effect-auth-ui/account/mount.ts"
import { classes } from "./styles.ts"
import { mountAdmin } from "../../../../registry/ui/effect-auth-ui/admin/admin-mount.ts"
import { mountOrganizations } from "../../../../registry/ui/effect-auth-ui/organizations/organization-mount.ts"
import { mountExample } from "./mount-example.ts"

mountExample(
  { makeProfile, mountAccount: (options) => mountAccount({ ...options, classes }) },
  mountAdmin,
  mountOrganizations,
)
