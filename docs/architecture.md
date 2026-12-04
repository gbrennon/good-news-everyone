# Architecture

This document describes lifecycle compatibility and the main notification components.

## Agent compatibility

- Pi settles on `agent_settled` and signals idle input on `ui_prompt_start`. The
  latter emits the `question` notification when Pi opens its interactive input
  prompt; after the user answers, settlement emits the completion or error
  notification.
- OMP emits `question` when its built-in `ask` tool is invoked through
  `tool_call`. It uses `agent_end` for completion or error, with a final
  assistant question-like message as a fallback when no `ask` call occurred.
- OMP does not expose Pi's `ui_prompt_start`, and Pi does not assume OMP's
  built-in `ask` tool. The package keeps each host's documented waiting
  boundary separate.
- The package manifest selects the Pi and OMP entrypoints independently.
- The manual installer bakes `PI_HOOK_AGENT` into each generated bundle.

## Components

- `src/contracts/` defines the `HookApi`, `Scheduler`, and event payload contracts.
- `src/notification_hook_service/` dispatches `question`, `complete`, and `error` notifications.
- `src/reminder_coordinator/` re-sends unhandled notifications on a bounded schedule.
- `src/system_scheduler.ts` adapts the runtime timer to the `Scheduler` port.
- `src/notification_hooks_extension/` registers lifecycle listeners on the Pi extension API.
