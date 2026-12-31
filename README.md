# Good News, Everyone!

Native TypeScript lifecycle notification hook for the Pi and OMP coding agents.
It announces your agent's state changes, both the good and the not-so-good.

> [!NOTE]
> If you are viewing this repository elsewhere, please be aware that it may be
> a read-only mirror. The original repository lives on Codeberg:
> <https://codeberg.org/gbrennon/good-news-everyone>.

## About the name

The project's name and its connection to the notification behavior are explained in
[`docs/name.md`](docs/name.md).

## Notification details

See [`docs/notifications.md`](docs/notifications.md) for taglines and reminder behavior.

### Screenshots

#### Question notification

![Question notification](docs/assets/notifications/question-notification.png)

Shown when the agent needs input before it can continue.

#### Completion notification

![Completion notification](docs/assets/notifications/complete-notification.png)

Shown when the agent completes its work successfully.

#### Error notification

![Error notification](docs/assets/notifications/error-notification.png)

Shown when the agent fails or is aborted.

## Installation

### From npm

Install the latest published package with the host package manager:

```bash
pi install npm:@gbrennon/good-news-everyone
omp plugin install @gbrennon/good-news-everyone
```

Omit the version suffix to resolve the npm `latest` release. To pin a specific
release, append `@X.Y.Z` to the package name.

Pi loads `src/index.ts`; OMP loads the dedicated `src/omp.ts` entrypoint.
Restart the host after installing or updating the package.

### From this checkout

Use the installer script when installing from a repository checkout:

```bash
./scripts/install.sh pi
./scripts/install.sh omp
```

Omit the agent name to install for both hosts:

```bash
./scripts/install.sh
```

The script installs the current checkout path through the Pi or OMP package
manager, so it uses the entrypoints and command code in this checkout rather
than a potentially stale published version. It also removes known legacy
manually copied notification hooks. It requires `pi` and/or `omp` on `PATH`.

## Overview

- Pi dispatches notifications on `ui_prompt_start` (input needed) and
  `agent_settled` (complete/error).
- OMP dispatches `question` on `tool_call` for its built-in `ask` tool, then
  uses `agent_end` for completion/error and final assistant-text question
  fallback.
- Both hosts dispatch notifications through `notify-send`.
- Tracks the latest turn outcome per workspace directory.
- Re-sends unhandled `question` (input needed) notifications on a fixed interval until the user
responds, the session shuts down, or a reminder cap is reached.

## Architecture

See [`docs/architecture.md`](docs/architecture.md) for compatibility and component details.

## Automated releases

See [`docs/releases.md`](docs/releases.md) for the release process and required repository secrets.

## Verification

```bash
bun test
```
