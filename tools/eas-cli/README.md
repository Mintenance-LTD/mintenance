# EAS command-line tooling

This isolated lockfile keeps CI tooling separate from app dependencies. Install with
`npm ci --prefix tools/eas-cli --ignore-scripts --engine-strict` and add
`tools/eas-cli/node_modules/.bin` to PATH.

EAS 25.3.0 uses the Node version pinned in `.nvmrc`. The archive dependency is
pinned to a patched `tar` 8 release, which requires Node 22.

Supply `EXPO_TOKEN` only to authenticated EAS command steps, never dependency
installation. The workflows use the app-local Expo package for app exports.
