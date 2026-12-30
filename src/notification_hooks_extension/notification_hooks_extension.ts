import type {
  HookApi,
  HookEventContext,
  SettleEvent,
  ToolCallEvent,
} from "../contracts";
import { NotificationHookService } from "../notification_hook_service";
import { NotificationTaglineSelector } from "../notification_taglines";
import { ReminderCoordinator } from "../reminder_coordinator";
import { SystemScheduler } from "../system_scheduler";
import type { AgentLifecycle } from "./agent_lifecycle";

/**
 * Register the native TypeScript notification hook on the Pi and OMP APIs.
 *
 * Binds lifecycle desktop notifications dispatched through notify-send. Pi
 * signals waiting input with ui_prompt_start and settles on agent_settled;
 * OMP signals its built-in ask tool with tool_call and settles on agent_end.
 */
export class NotificationHooksExtension {
  private readonly notificationService: NotificationHookService;
  private readonly lifecycle: AgentLifecycle;

  public constructor(
    notificationService?: NotificationHookService,
    lifecycle: AgentLifecycle = "settled",
  ) {
    this.notificationService = notificationService ?? new NotificationHookService(
      "pi",
      new ReminderCoordinator(new SystemScheduler()),
      new NotificationTaglineSelector(),
    );
    this.lifecycle = lifecycle;
  }

  /**
   * Register all notification lifecycle listeners on the provided API instance.
   */
  public register(api: HookApi): void {
    api.on("agent_start", (_event: SettleEvent, ctx: HookEventContext) => {
      this.notificationService.handleAgentStart(ctx);
    });
    api.on("session_shutdown", (_event: SettleEvent, _ctx: HookEventContext) => {
      this.notificationService.handleSessionShutdown();
    });
    if (this.lifecycle === "end") {
      this.registerTerminalEnd(api);
      return;
    }
    this.registerSettled(api);
  }

  private registerTerminalEnd(api: HookApi): void {
    api.on("tool_call", (event: ToolCallEvent, ctx: HookEventContext) => {
      return this.notificationService.handleToolCall(api, event, ctx);
    });
    api.on(
      "plan_review_requested",
      (event, ctx) => {
        return this.notificationService.handlePlanReviewRequested(api, event, ctx);
      },
    );
    api.on("agent_end", (event: SettleEvent, ctx: HookEventContext) => {
      return this.notificationService.handleTerminalEnd(api, event, ctx);
    });
  }

  private registerSettled(api: HookApi): void {
    api.on("ui_prompt_start", (_event: SettleEvent, ctx: HookEventContext) => {
      return this.notificationService.handlePromptStart(api, ctx);
    });
    api.on("agent_end", (event: SettleEvent, ctx: HookEventContext) => {
      return this.notificationService.handleAgentEnd(api, event, ctx);
    });
    api.on("agent_before_settle", (event: SettleEvent, ctx: HookEventContext) => {
      this.notificationService.handleBeforeSettle(event, ctx);
    });
    api.on("agent_settled", (event: SettleEvent, ctx: HookEventContext) => {
      return this.notificationService.handleAgentSettled(api, event, ctx);
    });
  }
}
