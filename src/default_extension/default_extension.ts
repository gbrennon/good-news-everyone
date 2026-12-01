import type { HookApi } from "../contracts";
import { NotificationHookService } from "../notification_hook_service";
import { NotificationTaglineSelector } from "../notification_taglines";
import type { AgentLifecycle } from "../notification_hooks_extension";
import { NotificationHooksExtension } from "../notification_hooks_extension";
import { NotificationSettingsStore } from "../notification_settings";
import { ReminderCoordinator } from "../reminder_coordinator";
import { SystemScheduler } from "../system_scheduler";
import { registerNotificationCommand } from "../notification_command";

/**
 * Compose and expose the production notification extension.
 */
export class DefaultExtension {
  private readonly extension: NotificationHooksExtension;
  private readonly settingsStore: NotificationSettingsStore;
  private readonly service: NotificationHookService;

  public constructor(agentName = process.env.PI_HOOK_AGENT ?? "pi") {
    const settingsStore = new NotificationSettingsStore();
    const settings = settingsStore.load();
    const reminders = new ReminderCoordinator(
      new SystemScheduler(),
      DefaultExtension.readPositiveInteger(
        process.env.PI_NOTIFY_REMINDER_INTERVAL_MS,
        120_000,
      ),
      DefaultExtension.readPositiveInteger(
        process.env.PI_NOTIFY_MAX_REMINDERS,
        3,
      ),
    );
    const service = new NotificationHookService(
      agentName,
      reminders,
      new NotificationTaglineSelector(),
      settings.mode,
      settings.completeKind,
    );
    this.settingsStore = settingsStore;
    this.service = service;
    this.extension = new NotificationHooksExtension(
      service,
      DefaultExtension.lifecycleForAgent(agentName),
    );
  }

  /**
   * Register the configured notification extension on a hook API.
   */
  public register(api: HookApi): void {
    this.extension.register(api);
    const agentApi = api as { agent?: { kind?: "main" | "sub" } };
    this.service.setAgentKind(agentApi.agent?.kind);
    if ("registerCommand" in api) {
      const hostApi = api as unknown as {
        registerCommand(
          name: string,
          options: {
            description: string;
            getArgumentCompletions?: (
              args: readonly string[],
            ) => readonly string[];
            handler: (args: string) => void | Promise<void>;
          },
        ): void;
      };
      registerNotificationCommand(
        hostApi,
        {
          notify: (message: string, _type?: string): void => {
            void api.exec(
              "notify-send",
              [message],
              { cwd: process.cwd() },
            );
          },
        },
        this.settingsStore,
        this.service,
      );
    }
  }

  private static lifecycleForAgent(agent: string): AgentLifecycle {
    return agent === "omp" ? "end" : "settled";
  }

  private static readPositiveInteger(
    value: string | undefined,
    fallback: number,
  ): number {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }
}

const defaultExtension = new DefaultExtension();

export default defaultExtension.register.bind(defaultExtension);
