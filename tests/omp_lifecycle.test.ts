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
import ompDefault from "../src/omp";

class FakeHookApi implements HookApi {
  public constructor() {
    process.env.TMUX_PANE = "@1";
  }

  public readonly calls: { command: string; args: readonly string[] }[] = [];
  public readonly registeredEvents: string[] = [];
  public readonly lifecycleHandlers: Record<
    string,
    (event: unknown, ctx: HookEventContext) => Promise<void> | void
  > = {};

  public on(event: string, handler: unknown): void {
    this.registeredEvents.push(event);
    if (event === "tool_result") {
      return;
    }
    this.lifecycleHandlers[event] =
      handler as (typeof this.lifecycleHandlers)[string];
  }

  public async exec(
    command: string,
    args: readonly string[],
    _options: HookExecOptions,
  ): Promise<HookExecutionResult> {
    this.calls.push({ command, args });
    if (command === "tmux") {
      return { code: 0, stdout: "session=s window=1:omp\n", stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  }

  public lastNotification(): readonly string[] | undefined {
    const notifications = this.calls.filter(
      (call) => call.command === "notify-send",
    );
    return notifications[notifications.length - 1]?.args;
  }
}

function buildOmp(): { api: FakeHookApi; ctx: HookEventContext } {
  const service = new NotificationHookService(
    "omp",
    undefined,
    new NotificationTaglineSelector(new RandomSource(() => 0)),
  );
  const api = new FakeHookApi();
  new NotificationHooksExtension(service, "end").register(api);
  return { api, ctx: { cwd: "/work/repo" } };
}

test("omp lifecycle registers agent_end and tool_call, not agent_settled", () => {
  const { api } = buildOmp();

  expect(api.registeredEvents).toContain("agent_end");
  expect(api.registeredEvents).toContain("tool_call");
  expect(api.registeredEvents).toContain("plan_review_requested");
  expect(api.registeredEvents).toContain("agent_start");
  expect(api.registeredEvents).toContain("session_shutdown");
  expect(api.registeredEvents).not.toContain("agent_settled");
  expect(api.registeredEvents).not.toContain("ui_prompt_start");
});

test("omp notifies a question when the built-in ask tool is called", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.tool_call!({ toolName: "ask", input: {} }, ctx);

  expect(api.lastNotification()).toEqual([
    "What-mas?",
    "What do you need from the crew?\nagent=omp session=s window=1:omp\n",
  ]);
});

test("omp does not notify for non-ask tool calls", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.tool_call!(
    { toolName: "bash", input: { command: "echo hi" } },
    ctx,
  );

  expect(api.lastNotification()).toBeUndefined();
});

test("omp notifies a quoted plan question when review is presented", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.plan_review_requested!({
    type: "plan_review_requested",
    reviewId: "review-1",
    sessionId: "session-1",
    title: "Which notification behavior should I use?",
    planFilePath: "/work/repo/plan.md",
    planContent: "# Plan",
  }, ctx);

  expect(api.lastNotification()).toEqual([
    "What-mas?",
    "What do you need from the crew?\n\"Which notification behavior should I use?\"\nagent=omp session=s window=1:omp\n",
  ]);
});

test("published omp entrypoint registers the omp lifecycle", () => {
  const api = new FakeHookApi();

  ompDefault(api);

  expect(api.registeredEvents).toContain("agent_end");
  expect(api.registeredEvents).not.toContain("agent_settled");
});

test("omp notifies completion from agent_end", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.agent_end!({
    messages: [
      { role: "assistant", stopReason: "stop", content: "All set." },
    ],
  }, ctx);

  expect(api.lastNotification()).toEqual([
    "Good news, everyone!",
    "We've got a very special delivery today.\nagent=omp session=s window=1:omp\n",
  ]);
});

test("omp notifies the real question text from agent_end", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.agent_end!({
    messages: [
      {
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: "Which option should I use?" }],
      },
    ],
  }, ctx);

  expect(api.lastNotification()).toEqual([
    "What-mas?",
    "What do you need from the crew?\n\"Which option should I use?\"\nagent=omp session=s window=1:omp\n",
  ]);
});

test("omp notifies failure from an aborted agent_end", async () => {
  const { api, ctx } = buildOmp();

  await api.lifecycleHandlers.agent_end!({
    messages: [{ role: "assistant", stopReason: "aborted" }],
  }, ctx);

  expect(api.lastNotification()).toEqual([
    "--urgency=critical",
    "Good news, everyone!",
    "There's a report on TV with some very bad news!\nagent=omp session=s window=1:omp\n",
  ]);
});
