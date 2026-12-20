# Effect Auth UI

**Authentication flows, built for Effect.**

Install editable **Sign In**, **Sign Up** and **Session** views for Effect UI.
Choose UiContext with StyleX or effectcn with Tailwind CSS. The views emit your
messages; your app owns credentials, requests and session state.

## Start a project

Run `pnpm docs:dev` after installing dependencies. In the docs, choose
**Get started** for your library. Start with Vite or use the
[Stack Effect Builder](https://stack-effect.lloydrichards.dev/builder) or
[CLI](https://stack-effect.lloydrichards.dev/reference/cli).
Follow **Connect Yielded Auth** for a working local HTTPS example with SQLite.

For a local registry, see the [registry guide](registry/README.md).
To run both installed variants, follow the [example apps](apps/EXAMPLES.md).
Effect Auth UI is an independent community project.

## Compose authentication and authorization

Use the [standalone guide](registry/greenfield.md) to pack four local packages
and install editable client and server files with shadcn. Choose a full feature
or [install individual panels and server operations](registry/README.md).

| Local package                                                       | What it provides                                    |
| ------------------------------------------------------------------- | --------------------------------------------------- |
| [`@effect-auth-ui/core`](packages/core/README.md)                   | Identity, permission checks and transaction guards  |
| [`@effect-auth-ui/account`](packages/account/README.md)             | Profile validation and client outcome mapping       |
| [`@effect-auth-ui/admin`](packages/admin/README.md)                 | Directory, session operations and global privileges |
| [`@effect-auth-ui/organizations`](packages/organizations/README.md) | Membership, invitations, search and role editing    |

The four npm packages require only Effect and other packages in this workspace.
Install provider integrations as editable source through the shadcn registry.
The installed Account files call `AuthContract.make`, `Client.make` and
`Auth.make` from `@yielded/auth`. Share the [profile](registry/README.md#share-a-profile-between-the-account-panel-and-server)
between browser and server. The installed Admin and Organizations server files
use `@qadi/core` directly to resolve roles and check permissions. Keep policy
checks on the server and bind them to the current session.

**Upgrading a preview?** Compare the installed files with your local edits.
Keep the existing session namespace. Import `fields` from `src/ui/auth/account/profile.ts`
instead of `Account.defaults`. Use `src/auth/account/mail.ts` and `mutation-http.ts`
instead of the Account server subpaths. Import HTTP modules under `src/auth/admin/`
and `src/auth/organizations/`, and invitation mail from `src/auth/organizations/invitation-mail.ts`.
Use `sessionSource` from `src/auth/admin/sessions.ts` to adapt Yielded persistence.
Do not overwrite customized controls.

## Run locally

Use Node.js 24.11+ (24.x) or 26 and pnpm 11.20.0.

```sh
pnpm install
pnpm playground
```

Open `https://127.0.0.1:4173`. The local demo uses a self-signed certificate.
Use disposable details only. Create an account with a password of at least 15
characters, then sign in separately. Reload to check the session and sign out.

See the [playground guide](apps/playground/README.md) for data storage and tests.
Run `pnpm check` for project checks or `pnpm docs:dev` for the docs.

## License

Original Effect Auth UI code is licensed under the [MIT License](LICENSE).
Keep the copyright and permission notice with copies or substantial portions
of the code, including views copied into your app.

Third-party controls have separate terms. See the [third-party notices](THIRD_PARTY_NOTICES.md)
for UiContext attribution and the redistribution limits on effectcn previews and demos.
