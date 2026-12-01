import { expect, test } from "bun:test";
import {
  type HookApi,
  type HookEventContext,
  type HookExecOptions,
  type HookExecutionResult,
  NotificationHookService,
  NotificationHooksExtension,
  NotificationTaglineSelector,
  RandomSource,
  type SettleEvent,
} from "../src/index";

class FakeHookApi implements HookApi {
  public constructor() {
    process.env.TMUX_PANE = "@1";
  }

  public readonly calls: { command: string; args: readonly string[] }[] = [];
  public readonly lifecycleHandlers: Record<
    string,
    (event: SettleEvent, ctx: HookEventContext) => Promise<void> | void
  > = {};

  public on(event: string, handler: unknown): void {
    this.lifecycleHandlers[event] =
      handler as (typeof this.lifecycleHandlers)[string];
  }

  public async exec(
    _command: string,
    _args: readonly string[],
    _options: HookExecOptions,
  ): Promise<HookExecutionResult> {
    this.calls.push({ command: _command, args: _args });
    return { code: 0, stdout: "", stderr: "" };
  }

  public lastNotification(): readonly string[] | undefined {
    const notifications = this.calls.filter(
      (call) => call.command === "notify-send",
    );
    return notifications[notifications.length - 1]?.args;
  }

  public notificationCount(): number {
    return this.calls.filter((call) => call.command === "notify-send").length;
  }
}

function buildService(
  mode: "per-subagent" | "all-complete" | "parent-only",
  agentKind: "main" | "sub" | undefined = undefined,
): { api: FakeHookApi; service: NotificationHookService; ctx: HookEventContext } {
  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
    mode,
    "complete",
    agentKind,
  );
  const api = new FakeHookApi();
  new NotificationHooksExtension(service, "end").register(api);
  return { api, service, ctx: { cwd: "/work/repo" } };
}

function settledMessage(): SettleEvent {
  return {
    messages: [{ role: "assistant", stopReason: "stop", content: "All set." }],
  };
}

test("per-subagent notifies on every agent_end", async () => {
  const { api, ctx } = buildService("per-subagent");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(2);
});

test("all-complete with sub agent_end does not notify", async () => {
  const { api, ctx } = buildService("all-complete", "sub");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(0);
});

test("all-complete main agent_end notifies once after sub", async () => {
  const { api, service, ctx } = buildService("all-complete", "sub");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  expect(api.notificationCount()).toBe(0);

  service.setAgentKind("main");
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(1);
});

test("all-complete main-only session notifies once", async () => {
  const { api, service, ctx } = buildService("all-complete", "main");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(1);
});

test("parent-only sub agent_end does not notify", async () => {
  const { api, ctx } = buildService("parent-only", "sub");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(0);
});

test("parent-only main agent_end notifies once", async () => {
  const { api, service, ctx } = buildService("parent-only", "main");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(1);
});

test("parent-only with undefined agentKind (Pi) notifies each", async () => {
  const { api, ctx } = buildService("parent-only", undefined);

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(2);
});

test("all-complete with undefined agentKind (Pi) notifies each", async () => {
  const { api, ctx } = buildService("all-complete", undefined);

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  expect(api.notificationCount()).toBe(2);
});

test("completeKind error on successful completion sends critical urgency", async () => {
  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
    "per-subagent",
    "error",
    undefined,
  );
  const api = new FakeHookApi();
  new NotificationHooksExtension(service, "end").register(api);
  const ctx: HookEventContext = { cwd: "/work/repo" };

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);

  const last = api.lastNotification();
  expect(last).toBeDefined();
  expect(last![0]).toBe("--urgency=critical");
});

test("session shutdown discards pending sub-agent outcomes", async () => {
  const { api, service, ctx } = buildService("all-complete", "sub");

  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  expect(api.notificationCount()).toBe(0);

  api.lifecycleHandlers.session_shutdown!({ messages: [] }, ctx);

  // After shutdown, a new sub-agent then main should still only notify once.
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  expect(api.notificationCount()).toBe(0);

  service.setAgentKind("main");
  await api.lifecycleHandlers.agent_end!(settledMessage(), ctx);
  expect(api.notificationCount()).toBe(1);
});
