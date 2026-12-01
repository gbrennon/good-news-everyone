import { expect, test } from "bun:test";
import { join } from "node:path";
import {
  MENU_ACTIONS,
  NotificationCommand,
  NotificationCommandContext,
  NotificationCommandHostApi,
  NotificationSettingsStore,
  parseCommand,
  registerNotificationCommand,
} from "../src/notification_command";
import {
  NotificationHookService,
  NotificationHooksExtension,
  NotificationTaglineSelector,
  RandomSource,
  type HookEventContext,
  type SettleEvent,
} from "../src/index";

function tempConfigPath(suffix = "settings"): string {
  return join(process.env.HOME ?? "/tmp", `.good-news-command-test-${suffix}.toml`);
}

function makeStore(suffix = "settings"): NotificationSettingsStore {
  return new NotificationSettingsStore({ configPath: tempConfigPath(suffix) });
}
function silentCommandContext(): NotificationCommandContext {
  return { ui: { notify: () => undefined } };
}

function makeApi(): NotificationCommandHostApi & {
  registered: { name: string; options: unknown }[];
  lastHandlerArgs: string | undefined;
} {
  const registered: { name: string; options: unknown }[] = [];
  let lastHandlerArgs: string | undefined;
  const api: NotificationCommandHostApi & {
    registered: { name: string; options: unknown }[];
    lastHandlerArgs: string | undefined;
  } = {
    registered,
    lastHandlerArgs,
    registerCommand(_name: string, options: unknown): void {
      registered.push({ name: "good-news", options });
      if (options && typeof options === "object") {
        const o = options as { handler?: (args: string) => void | Promise<void> };
        if (o.handler) {
          lastHandlerArgs = undefined;
        }
      }
    },
  };
  return api;
}

test("parseCommand opens the menu with no args", () => {
  expect(parseCommand("")).toEqual({ kind: "menu" });
  expect(parseCommand("show")).toEqual({ kind: "show" });
});

test("parseCommand menu", () => {
  expect(parseCommand("menu")).toEqual({ kind: "menu" });
});

test("parseCommand set mode valid values", () => {
  for (const value of ["per-subagent", "all-complete", "parent-only"]) {
    expect(parseCommand(`set mode ${value}`)).toEqual({
      kind: "set",
      key: "mode",
      value,
    });
  }
});

test("parseCommand set completeKind valid values", () => {
  for (const value of ["complete", "error", "question"]) {
    expect(parseCommand(`set completeKind ${value}`)).toEqual({
      kind: "set",
      key: "completeKind",
      value,
    });
  }
});

test("parseCommand reset", () => {
  expect(parseCommand("reset")).toEqual({ kind: "reset" });
  expect(parseCommand("reset mode")).toEqual({ kind: "reset", key: "mode" });
  expect(parseCommand("reset completeKind")).toEqual({
    kind: "reset",
    key: "completeKind",
  });
});

test("parseCommand rejects unknown key", () => {
  expect(() => parseCommand("set bogus x")).toThrow("Unknown setting key");
});

test("parseCommand rejects invalid mode", () => {
  expect(() => parseCommand("set mode not-a-mode")).toThrow("Invalid mode");
});

test("parseCommand rejects invalid completeKind", () => {
  expect(() => parseCommand("set completeKind not-a-kind")).toThrow(
    "Invalid completeKind",
  );
});

test("parseCommand rejects unknown command", () => {
  expect(() => parseCommand("frobnicate")).toThrow("Unknown command");
});

test("MENU_ACTIONS lists five actions", () => {
  expect(MENU_ACTIONS).toHaveLength(5);
});

test("registerNotificationCommand registers good-news and handler applies settings", async () => {
  const store = makeStore("reg");
  const notifications: string[] = [];
  const context: NotificationCommandContext = {
    ui: {
      notify(message: string): void {
        notifications.push(message);
      },
    },
  };
  const api = makeApi();
  let capturedHandler:
    | ((args: string, context: NotificationCommandContext) => void | Promise<void>)
    | undefined;
  api.registerCommand = (name, options) => {
    api.registered.push({ name, options });
    if (options && typeof options === "object") {
      const o = options as {
        handler?: (
          args: string,
          context: NotificationCommandContext,
        ) => void | Promise<void>;
      };
      if (o.handler) {
        capturedHandler = o.handler;
      }
    }
  };

  registerNotificationCommand(api, store);

  expect(api.registered).toHaveLength(1);
  expect(api.registered[0].name).toBe("good-news");
  expect(capturedHandler).toBeDefined();

  await capturedHandler!("set mode all-complete", context);
  expect(notifications[notifications.length - 1]).toContain("mode=all-complete");
  expect(store.load().mode).toBe("all-complete");

  await capturedHandler!("show", context);
  expect(notifications[notifications.length - 1]).toContain("mode = all-complete");
  expect(notifications[notifications.length - 1]).toContain(
    "completeKind = complete",
  );

  await capturedHandler!("reset", context);
  expect(store.load()).toEqual({
    mode: "per-subagent",
    completeKind: "complete",
  });
});
test("menu uses agent UI selection and notification context", async () => {
  const api = makeApi();
  const store = makeStore("agent-menu");
  const agentNotifications: string[] = [];
  const selections: { title: string; options: string[] }[] = [];
  let capturedHandler:
    | ((args: string, context: NotificationCommandContext) => void | Promise<void>)
    | undefined;
  api.registerCommand = (name, options) => {
    api.registered.push({ name, options });
    if (options && typeof options === "object") {
      const handler = (options as {
        handler?: (
          args: string,
          context: NotificationCommandContext,
        ) => void | Promise<void>;
      }).handler;
      if (handler) capturedHandler = handler;
    }
  };

  registerNotificationCommand(api, store);

  const context: NotificationCommandContext = {
    ui: {
      notify(message: string): void {
        agentNotifications.push(message);
      },
      async select(title: string, options: string[]): Promise<string | undefined> {
        selections.push({ title, options });
        return title === "Good news settings"
          ? "Set notification mode"
          : "all-complete";
      },
    },
  };

  await capturedHandler!("menu", context);

  expect(selections[0]).toEqual({
    title: "Good news settings",
    options: [...MENU_ACTIONS],
  });
  expect(agentNotifications).toHaveLength(1);
  expect(agentNotifications[0]).toContain("mode = all-complete");
});

test("command completions use host autocomplete item objects", () => {
  const api = makeApi();
  registerNotificationCommand(api, makeStore("completion-items"));
  const options = api.registered[0].options as {
    getArgumentCompletions?: (
      prefix: string,
    ) => readonly { value: string; label: string }[] | null;
  };
  const completions = options.getArgumentCompletions;

  expect(completions).toBeDefined();
  expect(completions!("set mode a")).toEqual([
    { value: "all-complete", label: "all-complete" },
  ]);
  expect(completions!("reset ")).toEqual([
    { value: "mode", label: "mode" },
    { value: "completeKind", label: "completeKind" },
  ]);
  expect(completions!("unknown")).toBeNull();
});


test("command set/reset reconfigures running hook service behavior", async () => {
  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
    "per-subagent",
    "complete",
  );
  let lastHandler:
    | ((args: string, context: NotificationCommandContext) => void | Promise<void>)
    | undefined;
  const registered: { name: string; options: unknown }[] = [];
  const api: NotificationCommandHostApi = {
    registerCommand(_name: string, options: unknown): void {
      registered.push({ name: "good-news", options });
      if (options && typeof options === "object") {
        const o = options as {
          handler?: (
            args: string,
            context: NotificationCommandContext,
          ) => void | Promise<void>;
        };
        if (o.handler) {
          lastHandler = o.handler;
        }
      }
    },
  };

  const store = makeStore("live-update");

  registerNotificationCommand(api, store, service);

  expect(registered).toHaveLength(1);
  expect(lastHandler).toBeDefined();

  await lastHandler!("set mode all-complete", silentCommandContext());
  expect(store.load().mode).toBe("all-complete");

  await lastHandler!("set completeKind error", silentCommandContext());
  expect(store.load().completeKind).toBe("error");

  await lastHandler!("reset", silentCommandContext());
  expect(store.load()).toEqual({
    mode: "per-subagent",
    completeKind: "complete",
  });
});

test("command set completeKind error changes running hook notification behavior", async () => {
  class FakeHookApi {
    public readonly calls: { command: string; args: readonly string[] }[] = [];
    public readonly lifecycleHandlers: Record<
      string,
      (event: SettleEvent, ctx: HookEventContext) => Promise<void> | void
    > = {};
    public on(event: string, handler: unknown): void {
      this.lifecycleHandlers[event] =
        handler as typeof this.lifecycleHandlers[string];
    }
    public async exec(
      _command: string,
      _args: readonly string[],
      _options: unknown,
    ): Promise<{ code: number; stdout: string; stderr: string }> {
      this.calls.push({ command: _command, args: _args });
      return { code: 0, stdout: "", stderr: "" };
    }
    public lastNotification(): readonly string[] | undefined {
      const notifications = this.calls.filter(
        (call) => call.command === "notify-send",
      );
      return notifications[notifications.length - 1]?.args;
    }
  }

  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
    "per-subagent",
    "complete",
  );
  const api = new FakeHookApi();
  new NotificationHooksExtension(service, "end").register(api);
  const ctx: HookEventContext = { cwd: "/work/repo" };

  let lastHandler:
    | ((args: string, context: NotificationCommandContext) => void | Promise<void>)
    | undefined;
  const registered: { name: string; options: unknown }[] = [];
  const cmdApi: NotificationCommandHostApi = {
    registerCommand(_name: string, options: unknown): void {
      registered.push({ name: "good-news", options });
      if (options && typeof options === "object") {
        const o = options as {
          handler?: (
            args: string,
            context: NotificationCommandContext,
          ) => void | Promise<void>;
        };
        if (o.handler) {
          lastHandler = o.handler;
        }
      }
    },
  };

  const store = makeStore("live-update-behavior");

  registerNotificationCommand(cmdApi, store, service);

  // Before: completeKind=complete → no --urgency=critical on success.
  await api.lifecycleHandlers.agent_end!(
    { messages: [{ role: "assistant", stopReason: "stop", content: "All set." }] },
    ctx,
  );
  expect(api.lastNotification()![0]).not.toBe("--urgency=critical");

  // Command changes live behavior: completeKind=error → critical urgency on success.
  await lastHandler!("set completeKind error", silentCommandContext());
  await api.lifecycleHandlers.agent_end!(
    { messages: [{ role: "assistant", stopReason: "stop", content: "All set." }] },
    ctx,
  );
  expect(api.lastNotification()![0]).toBe("--urgency=critical");

  // Reset restores default behavior.
  await lastHandler!("reset", silentCommandContext());
  await api.lifecycleHandlers.agent_end!(
    { messages: [{ role: "assistant", stopReason: "stop", content: "All set." }] },
    ctx,
  );
  expect(api.lastNotification()![0]).not.toBe("--urgency=critical");
});
test("command set mode all-complete changes running hook defer/flush behavior", async () => {
  class FakeHookApi {
    public readonly calls: { command: string; args: readonly string[] }[] = [];
    public readonly lifecycleHandlers: Record<
      string,
      (event: SettleEvent, ctx: HookEventContext) => Promise<void> | void
    > = {};
    public on(event: string, handler: unknown): void {
      this.lifecycleHandlers[event] =
        handler as typeof this.lifecycleHandlers[string];
    }
    public async exec(
      _command: string,
      _args: readonly string[],
      _options: unknown,
    ): Promise<{ code: number; stdout: string; stderr: string }> {
      this.calls.push({ command: _command, args: _args });
      return { code: 0, stdout: "", stderr: "" };
    }
    public lastNotification(): readonly string[] | undefined {
      const notifications = this.calls.filter(
        (call) => call.command === "notify-send",
      );
      return notifications[notifications.length - 1]?.args;
    }
  }
  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
    "per-subagent",
    "complete",
  );
  service.setAgentKind("sub");
  const api = new FakeHookApi();
  new NotificationHooksExtension(service, "end").register(api);

  let lastHandler:
    | ((args: string, context: NotificationCommandContext) => void | Promise<void>)
    | undefined;
  const registered: { name: string; options: unknown }[] = [];
  const cmdApi: NotificationCommandHostApi = {
    registerCommand(_name: string, options: unknown): void {
      registered.push({ name: "good-news", options });
      if (options && typeof options === "object") {
        const o = options as {
          handler?: (
            args: string,
            context: NotificationCommandContext,
          ) => void | Promise<void>;
        };
        if (o.handler) {
          lastHandler = o.handler;
        }
      }
    },
  };
  const store = makeStore("live-update-mode");
  const ctx: HookEventContext = { cwd: "/work/repo" };
  registerNotificationCommand(cmdApi, store, service);
  const settled: SettleEvent = {
    messages: [
      { role: "assistant", stopReason: "stop" as const, content: "All set." },
    ],
  };

  // Default per-subagent: each agent_end notifies.
  await api.lifecycleHandlers.agent_end!(settled, ctx);
  expect(api.lastNotification()![0]).not.toBeUndefined();
  api.calls.length = 0;

  // Switch to all-complete: sub agent_end defers (no notification).
  await lastHandler!("set mode all-complete", silentCommandContext());
  expect(store.load().mode).toBe("all-complete");
  await api.lifecycleHandlers.agent_end!(settled, ctx);
  expect(api.lastNotification()).toBeUndefined();
  api.calls.length = 0;

  // Main agent_end flushes the aggregated outcome (one notification).
  service.setAgentKind("main");
  await api.lifecycleHandlers.agent_end!(settled, ctx);
  expect(api.lastNotification()![0]).not.toBeUndefined();
  api.calls.length = 0;

  // Reset restores per-subagent behavior.
  await lastHandler!("reset", silentCommandContext());
  await api.lifecycleHandlers.agent_end!(settled, ctx);
  expect(api.lastNotification()![0]).not.toBeUndefined();
});
