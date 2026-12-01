# Architecture

This document describes lifecycle compatibility and the main notification components.

## Agent compatibility

- Pi settles on `agent_settled` and signals idle input on `ui_prompt_start`. The
  latter emits the `question` notification when Pi opens its interactive input
  prompt; after the user answers, settlement emits the completion or error
  notification.
- OMP treats `agent_end` as terminal and emits neither `agent_settled`,
  `agent_before_settle`, nor `ui_prompt_start`. A question-like final assistant
  message therefore produces a `question` notification from `agent_end`; a
  subsequent answer is another agent turn and another `agent_end`.
- OMP plan-mode UI is host-owned rather than a separate notification lifecycle
  event. The extension only reacts to the lifecycle events above, so plan
  presentation itself should not be treated as a dedicated notification trigger.
- The package manifest selects the Pi and OMP entrypoints independently.
- The manual installer bakes `PI_HOOK_AGENT` into each generated bundle.

## Components

- `src/contracts/` defines the `HookApi`, `Scheduler`, and event payload contracts.
- `src/notification_hook_service/` dispatches `question`, `complete`, and `error` notifications.
- `src/reminder_coordinator/` re-sends unhandled notifications on a bounded schedule.
- `src/system_scheduler.ts` adapts the runtime timer to the `Scheduler` port.
- `src/notification_hooks_extension/` registers lifecycle listeners on the Pi extension API.
