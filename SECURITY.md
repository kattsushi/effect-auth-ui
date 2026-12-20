# Security policy

**Do not report suspected vulnerabilities in public issues, discussions or
pull requests.** This includes patches, screenshots and logs that could
reveal a vulnerability.

## Report privately

Use [GitHub Private Vulnerability Reporting](https://github.com/kattsushi/effect-auth-ui/security/advisories/new)
to send a report to the maintainers. You can also open **Security → Advisories**
and select **Report a vulnerability**. If the form is unavailable, keep the
details private. Do not use a public issue as a fallback.

## What to include

- The affected component or example, commit or registry item, and UI variant.
- The relevant runtime, browser and dependency versions.
- Expected and observed behavior, potential impact and a minimal reproduction
  using synthetic data in a local environment you control.

Never include real passwords, cookies, session tokens, private keys, account
records or database files. Remove sensitive data from any supporting material.

## Scope

Identify whether the issue affects a distributed view, the registry or catalog,
the documentation, or the example authentication server. If you installed a
view into your app, note any changes you made to the installed source.

The playground and examples demonstrate local authentication. They are not
production deployments. Use disposable accounts and do not test against
other people's services or data.
