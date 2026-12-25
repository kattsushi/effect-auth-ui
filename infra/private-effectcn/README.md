# Private effectcn pilot (not deployed)

The initial stack references **only** the existing deny-all handler. It does not
upload the example, enable preview URLs, or bind storage. No automatic deployment
is configured. Do not deploy this stack over an active pilot.

For local validation, install the effectcn host as described in
[the example guide](../../apps/EXAMPLES.md#install-the-views-and-server-bindings).
From the repository root:

```sh
pnpm --filter @effect-auth-ui/example-effectcn build
node infra/private-effectcn/build.mjs
node --test infra/private-effectcn/*.test.mjs infra/private-uicontext/*.test.mjs
```

`worker.js` is a separate, **unwired** entry point. Its local asset bundle is
ignored by Git. Neither the bundle nor third-party controls belong in the PR.

Before a separately reviewed activation, verify redistribution permission,
free-tier capacity, the exact host and a dedicated Access application with no
public bypass. Verify anonymous requests cannot reach pages, assets or the API.
Pin its native audience as `ACCESS_AUD`; never take it from a request header.
Use a separate SQLite `Sandbox` (`DB`), unique `THROTTLE` namespace and dedicated
Turnstile and IP settings. The fixed pilot uses runtime `STAGE=main`, not a PR
stage. Never reuse the UiContext data, audience or credentials.
