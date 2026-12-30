import type {
  AgentOutcome,
  HookApi,
  HookEventContext,
  NotificationEvent,
  PlanReviewRequestedEvent,
  SettleEvent,
  SettleMessage,
  ToolCallEvent,
} from "../contracts";
import {
  NotificationTaglineSelector,
  type NotificationTagline,
} from "../notification_taglines";
import type { ReminderCoordinator } from "../reminder_coordinator";
import type { NotificationTemplate } from "./notification_template";
import type {
  NotificationCompleteKind,
  NotificationMode,
} from "../notification_settings";


/**
 * Dispatch desktop lifecycle notifications for the Pi and OMP coding agents.
 *
 * Tracks the latest turn outcome per workspace directory and invokes
 * notify-send on prompt questions and agent settlement.
 */
export class NotificationHookService {
  private static readonly NOTIFICATION_BY_OUTCOME: Readonly<
    Record<AgentOutcome, NotificationTemplate>
  > = {
    completed: { kind: "complete", message: "task complete" },
    aborted: { kind: "error", message: "task failed" },
    error: { kind: "error", message: "task failed" },
  };

  private static readonly QUESTION_START =
    /^(what|which|where|when|why|how|who|can|could|would|should|do|does|is|are)\b/i;

  private readonly agentName: string;
  private readonly reminders: ReminderCoordinator | undefined;
  private readonly taglineSelector: NotificationTaglineSelector;
  private readonly outcomesByWorkspace: Record<string, AgentOutcome>;
  private readonly agentEndNotificationByWorkspace: Record<string, boolean>;
  private readonly questionNotificationByWorkspace: Record<string, boolean>;
  private mode: NotificationMode;
  private completeKind: NotificationCompleteKind;
  private agentKind: "main" | "sub" | undefined;
  private pendingOutcomes: Record<string, AgentOutcome>;


  public constructor(
    agentName: string,
    reminders: ReminderCoordinator | undefined,
    taglineSelector: NotificationTaglineSelector,
    mode: NotificationMode = "per-subagent",
    completeKind: NotificationCompleteKind = "complete",
    agentKind: "main" | "sub" | undefined = undefined,
  ) {
    this.agentName = agentName;
    this.reminders = reminders;
    this.taglineSelector = taglineSelector;
    this.mode = mode;
    this.completeKind = completeKind;
    this.agentKind = agentKind;
    this.outcomesByWorkspace = {};
    this.agentEndNotificationByWorkspace = {};
    this.questionNotificationByWorkspace = {};
    this.pendingOutcomes = {};
  }
  /**
   * Set the host-reported agent identity kind (main/sub). OMP provides this;
   * Pi leaves it undefined and degrades gracefully.
   */
  public setAgentKind(kind: "main" | "sub" | undefined): void {
    this.agentKind = kind;
  }
  /**
   * Reconfigure notification mode and plan-complete kind at runtime so that
   * /good-news commands take effect in the running extension without a
   * restart.
   */
  public configure(options?: {
    mode?: NotificationMode;
    completeKind?: NotificationCompleteKind;
  }): void {
    if (options?.mode !== undefined) {
      this.mode = options.mode;
    }
    if (options?.completeKind !== undefined) {
      this.completeKind = options.completeKind;
    }
  }



  /**
   * Notify the user when Pi starts waiting for interactive input.
   */
  public async handlePromptStart(
    api: HookApi,
    ctx: HookEventContext,
    question?: string,
  ): Promise<void> {
    if (this.questionNotificationByWorkspace[ctx.cwd]) {
      return;
    }
    this.questionNotificationByWorkspace[ctx.cwd] = true;
    await this.sendNotification(
      api,
      "question",
      ctx.cwd,
      question ?? "input needed",
    );
  }

  /**
   * Notify the user when OMP presents a plan review for user input.
   */
  public async handlePlanReviewRequested(
    api: HookApi,
    event: PlanReviewRequestedEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    await this.handlePromptStart(api, ctx, event.title);
  }

  /**
   * Notify the user when OMP invokes its built-in ask tool.
   */
  public async handleToolCall(
    api: HookApi,
    event: ToolCallEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    if (event.toolName !== "ask") {
      return;
    }
    await this.handlePromptStart(api, ctx);
  }

  /**
   * Reset the recorded outcome for the workspace when a new agent turn starts.
   */
  public handleAgentStart(ctx: HookEventContext): void {
    this.reminders?.cancel(ctx.cwd);
    this.outcomesByWorkspace[ctx.cwd] = "completed";
    this.agentEndNotificationByWorkspace[ctx.cwd] = false;
    this.questionNotificationByWorkspace[ctx.cwd] = false;
    delete this.pendingOutcomes[ctx.cwd];
  }

  /**
   * Cancel every pending reminder when the session shuts down.
   */
  public handleSessionShutdown(): void {
    this.reminders?.cancelAll();
    this.pendingOutcomes = {};
  }

  /**
   * Notify when an agent-end message asks the user for input.
   */
  public async handleAgentEnd(
    api: HookApi,
    event: SettleEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    if (this.mode === "all-complete") {
      if (this.agentKind === "main") {
        this.pendingOutcomes[ctx.cwd] = this.resolveOutcome(event, ctx);
        await this.flushSubagentNotification(api, ctx);
        return;
      }
      if (this.agentKind === "sub") {
        this.pendingOutcomes[ctx.cwd] = this.resolveOutcome(event, ctx);
        return;
      }
      // Pi: no sub-agent signal; degrade to per-session completion.
      await this.notifySettlement(api, event, ctx);
      return;
    }
    if (this.mode === "parent-only") {
      if (this.agentKind === "sub") {
        return;
      }
      // main or undefined (Pi degrades): notify at parent boundary.
      await this.notifySettlement(api, event, ctx);
      return;
    }
    // per-subagent: current settlement behavior.
    const notification = this.getAgentEndNotification(event);
    if (!notification) {
      return;
    }
    if (
      notification.kind === "question"
      && this.questionNotificationByWorkspace[ctx.cwd]
    ) {
      return;
    }
    if (notification.kind === "question") {
      this.questionNotificationByWorkspace[ctx.cwd] = true;
    }
    this.agentEndNotificationByWorkspace[ctx.cwd] = true;
    await this.sendNotification(
      api,
      notification.kind,
      ctx.cwd,
      notification.message,
      notification.kind === "question",
    );
  }

  /**
   * Record the outcome reported immediately before the agent settles.
   */
  public handleBeforeSettle(event: SettleEvent, ctx: HookEventContext): void {
    const outcomes = this.outcomesByWorkspace;
    outcomes[ctx.cwd] = event.outcome || "completed";
  }

  /**
   * Flush the latest pending sub-agent outcome for the workspace as one
   * aggregated notification, used by all-complete mode when the parent
   * agent completes.
   */
  public async flushSubagentNotification(
    api: HookApi,
    ctx: HookEventContext,
  ): Promise<void> {
    const outcome = this.pendingOutcomes[ctx.cwd];
    delete this.pendingOutcomes[ctx.cwd];
    if (!outcome) {
      return;
    }
    const template =
      outcome === "error" || outcome === "aborted"
        ? { kind: "error", message: "task failed" }
        : NotificationHookService.NOTIFICATION_BY_OUTCOME[outcome];
    const kind =
      template.kind === "complete" && this.completeKind !== "complete"
        ? this.completeKind
        : template.kind;
    await this.sendNotification(api, kind as NotificationEvent, ctx.cwd, template.message, false);
  }

  /**
   * Emit a completion or error desktop notification when the agent settles.
   */
  public async handleAgentSettled(
    api: HookApi,
    event: SettleEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    if (this.mode !== "per-subagent") {
      return;
    }
    if (this.agentEndNotificationByWorkspace[ctx.cwd]) {
      return;
    }
    await this.notifySettlement(api, event, ctx);
  }

  /**
   * Emit the settlement notification from the terminal agent run.
   *
   * Used by agents such as omp that do not emit agent_settled and treat
   * agent_end as the final run signal.
   */
  public async handleTerminalEnd(
    api: HookApi,
    event: SettleEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    if (this.mode === "all-complete") {
      if (this.agentKind === "main") {
        this.pendingOutcomes[ctx.cwd] = this.resolveOutcome(event, ctx);
        await this.flushSubagentNotification(api, ctx);
        return;
      }
      if (this.agentKind === "sub") {
        this.pendingOutcomes[ctx.cwd] = this.resolveOutcome(event, ctx);
        return;
      }
      // Pi: no sub-agent signal; degrade to per-session completion.
      await this.notifySettlement(api, event, ctx);
      return;
    }
    if (this.mode === "parent-only") {
      if (this.agentKind === "sub") {
        return;
      }
      // main or undefined (Pi degrades): notify at parent boundary.
      await this.notifySettlement(api, event, ctx);
      return;
    }
    // per-subagent: current settlement behavior.
    await this.notifySettlement(api, event, ctx);
  }

  private async notifySettlement(
    api: HookApi,
    event: SettleEvent,
    ctx: HookEventContext,
  ): Promise<void> {
    let template = this.getSettlementTemplate(event, ctx);
    if (
      template.kind === "complete"
      && this.completeKind !== "complete"
    ) {
      template = { kind: this.completeKind, message: template.message };
    }
    if (
      template.kind === "question"
      && this.questionNotificationByWorkspace[ctx.cwd]
    ) {
      return;
    }
    if (template.kind === "question") {
      this.questionNotificationByWorkspace[ctx.cwd] = true;
    }
    await this.sendNotification(
      api,
      template.kind,
      ctx.cwd,
      template.message,
      template.kind === "question",
    );
  }

  private getAgentEndNotification(
    event: SettleEvent,
  ): NotificationTemplate | undefined {
    if (this.isAssistantFailure(event)) {
      return { kind: "error", message: "task failed" };
    }
    const question = this.getAssistantQuestion(event);
    return question ? { kind: "question", message: question } : undefined;
  }

  private getSettlementTemplate(
    event: SettleEvent,
    ctx: HookEventContext,
  ): NotificationTemplate {
    const question = this.getAssistantQuestion(event);
    if (question) {
      return { kind: "question", message: question };
    }
    if (this.isAssistantFailure(event)) {
      return { kind: "error", message: "task failed" };
    }
    return NotificationHookService.NOTIFICATION_BY_OUTCOME[this.resolveOutcome(event, ctx)];
  }

  private resolveOutcome(
    event: SettleEvent,
    ctx: HookEventContext,
  ): AgentOutcome {
    if (event.aborted) {
      return "aborted";
    }
    return event.outcome || this.outcomesByWorkspace[ctx.cwd] || "completed";
  }

  private getAssistantQuestion(event: SettleEvent): string | undefined {
    const assistantMessage = this.findLatestAssistantMessage(
      this.getSettleMessages(event),
    );
    if (!assistantMessage) {
      return undefined;
    }
    const text = this.readMessageText(assistantMessage).trim();
    return this.isQuestionText(text) ? this.summarizeQuestion(text) : undefined;
  }

  private summarizeQuestion(text: string): string {
    const singleLine = text.replace(/\s+/g, " ").trim();
    const maxLength = 120;
    if (singleLine.length <= maxLength) {
      return singleLine;
    }
    return `${singleLine.slice(0, maxLength - 3)}...`;
  }

  private isAssistantFailure(event: SettleEvent): boolean {
    const assistantMessage = this.findLatestAssistantMessage(
      this.getSettleMessages(event),
    );
    return assistantMessage?.stopReason === "error"
      || assistantMessage?.stopReason === "aborted";
  }

  private isQuestionText(text: string): boolean {
    const normalizedText = text.trim();
    return normalizedText.endsWith("?")
      || NotificationHookService.QUESTION_START.test(normalizedText);
  }

  private getSettleMessages(event: SettleEvent): readonly SettleMessage[] {
    if (event.messages) {
      return event.messages;
    }
    return event.context?.contextMessages ?? [];
  }

  private findLatestAssistantMessage(
    messages: readonly SettleMessage[],
  ): SettleMessage | undefined {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index]?.role === "assistant") {
        return messages[index];
      }
    }
    return undefined;
  }

  private readMessageText(message: SettleMessage): string {
    if (typeof message.content === "string") {
      return message.content;
    }
    return message.content?.map((block) => block.text).join(" ") ?? "";
  }

  private async sendNotification(
    api: HookApi,
    event: NotificationEvent,
    cwd: string,
    message: string,
    resend: boolean = false,
  ): Promise<void> {
    const tagline = this.taglineSelector.select(event);
    await this.dispatch(api, event, cwd, tagline, message);
    if (resend) {
      this.reminders?.arm(cwd, async (): Promise<void> => {
        await this.dispatch(api, event, cwd, tagline, message);
      });
    }
  }

  private async dispatch(
    api: HookApi,
    event: NotificationEvent,
    cwd: string,
    tagline: NotificationTagline,
    message: string,
  ): Promise<void> {
    const context = await this.readTmuxContext(api, cwd);
    const metadata = [
      `agent=${this.agentName}`,
      context,
    ].filter((part): part is string => part !== undefined).join(" ");
    const question = event === "question" && message !== "input needed"
      ? this.quoteQuestion(message)
      : undefined;
    const notificationMessage = [
      tagline.body,
      question,
      metadata,
    ].filter((part): part is string => part !== undefined).join("\n") + "\n";

    try {
      const notificationArgs = event === "error"
        ? ["--urgency=critical", tagline.title, notificationMessage]
        : [tagline.title, notificationMessage];
      await api.exec("notify-send", notificationArgs, { cwd });
    } catch {
      return;
    }
  }

  private quoteQuestion(question: string): string {
    const normalized = question.replace(/\s+/g, " ").trim();
    const escaped = normalized.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"");
    return `"${escaped}"`;
  }

  private async readTmuxContext(
    api: HookApi,
    cwd: string,
  ): Promise<string | undefined> {
    const paneId = process.env.TMUX_PANE;
    if (!paneId) {
      return undefined;
    }

    try {
      const result = await api.exec(
        "tmux",
        [
          "display-message",
          "-p",
          "-t",
          paneId,
          "session=#{session_name} window=#{window_index}:#{window_name}",
        ],
        { cwd },
      );
      const context = result.stdout.trim();
      return result.code === 0 && context.length > 0 ? context : undefined;
    } catch {
      return undefined;
    }
  }
}
