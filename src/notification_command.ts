import { NotificationSettingsStore } from "./notification_settings";
export { NotificationSettingsStore };

export type NotificationCommand =
  | { kind: "show" }
  | { kind: "menu" }
  | { kind: "set"; key: "mode" | "completeKind"; value: string }
  | { kind: "reset"; key?: "mode" | "completeKind" };

export const MENU_ACTIONS: readonly string[] = [
  "Show current settings",
  "Set notification mode",
  "Set plan-complete kind",
  "Reset a setting",
  "Reset all settings",
];

const MODE_KEYS = ["mode", "completeKind"] as const;
const MODE_VALUES: readonly string[] = [
  "per-subagent",
  "all-complete",
  "parent-only",
];
const COMPLETE_KIND_VALUES: readonly string[] = ["complete", "error", "question"];

const USAGE = [
  "Usage: /good-news [show|menu|set <key> <value>|reset [<key>]]",
  "  show           Print current notification settings",
  "  menu           List available configuration actions",
  '  set mode <value>    Set notification mode: per-subagent, all-complete, parent-only',
  '  set completeKind <value>  Set plan-complete kind: complete, error, question',
  "  reset [mode|completeKind]  Reset a setting to its default",
  "  reset            Reset all settings to defaults",
].join("\n");

function parseSet(args: string[]): NotificationCommand {
  if (args.length < 2) {
    throw new Error(`Missing key or value.\n${USAGE}`);
  }
  const [key, value] = args;
  if (!MODE_KEYS.includes(key as "mode" | "completeKind")) {
    throw new Error(`Unknown setting key "${key}".\n${USAGE}`);
  }
  if (key === "mode") {
    if (!MODE_VALUES.includes(value)) {
      throw new Error(
        `Invalid mode "${value}". Allowed: ${MODE_VALUES.join(", ")}.\n${USAGE}`,
      );
    }
  } else {
    if (!COMPLETE_KIND_VALUES.includes(value)) {
      throw new Error(
        `Invalid completeKind "${value}". Allowed: ${COMPLETE_KIND_VALUES.join(
          ", ",
        )}.\n${USAGE}`,
      );
    }
  }
  return { kind: "set", key: key as "mode" | "completeKind", value };
}

function parseReset(args: string[]): NotificationCommand {
  if (args.length === 0) {
    return { kind: "reset" };
  }
  const [key] = args;
  if (!MODE_KEYS.includes(key as "mode" | "completeKind")) {
    throw new Error(`Unknown setting key "${key}".\n${USAGE}`);
  }
  return { kind: "reset", key: key as "mode" | "completeKind" };
}

/**
 * Parse `/good-news` command arguments into a NotificationCommand.
 * Throws a descriptive usage error on unknown key or invalid value.
 */
export function parseCommand(args: string): NotificationCommand {
  const tokens = args.trim().split(/\s+/).filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return { kind: "show" };
  }
  const [head, ...rest] = tokens;
  switch (head) {
    case "show":
      return { kind: "show" };
    case "menu":
      return { kind: "menu" };
    case "set":
      return parseSet(rest);
    case "reset":
      return parseReset(rest);
    default:
      throw new Error(`Unknown command "${head}".\n${USAGE}`);
  }
}

export interface NotificationCommandUI {
  notify(message: string, type?: string): void;
}

export interface NotificationCommandHostApi {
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
}

interface ConfigurableNotificationService {
  configure?: (options: {
    mode?: "per-subagent" | "all-complete" | "parent-only";
    completeKind?: "complete" | "error" | "question";
  }) => void;
}

/**
 * Register the `good-news` command on a host API that exposes
 * `registerCommand` (checked structurally at runtime).
 *
 * The optional `service` lets `set`/`reset` reconfigure the running hook
 * service in the same process, not just persist to the settings store.
 */
export function registerNotificationCommand(
  hostApi: NotificationCommandHostApi,
  ui: NotificationCommandUI,
  settingsStore: NotificationSettingsStore,
  service?: ConfigurableNotificationService,
): void {
  const completions = (args: readonly string[]): readonly string[] => {
    if (args.length === 0) {
      return ["show", "menu", "set", "reset"];
    }
    if (args.length === 1) {
      const candidates = ["show", "menu", "set", "reset"];
      return candidates.filter((c) => c.startsWith(args[0]));
    }
    if (args[0] === "set") {
      if (args.length === 2) {
        return MODE_KEYS.filter((k) => k.startsWith(args[1]));
      }
      if (args.length === 3) {
        if (args[1] === "mode") {
          return MODE_VALUES.filter((v) => v.startsWith(args[2]));
        }
        if (args[1] === "completeKind") {
          return COMPLETE_KIND_VALUES.filter((v) => v.startsWith(args[2]));
        }
      }
    }
    if (args[0] === "reset") {
      if (args.length === 2) {
        return MODE_KEYS.filter((k) => k.startsWith(args[1]));
      }
    }
    return [];
  };

  const applySetting = (
    key: "mode" | "completeKind",
    value: string,
  ): void => {
    if (key === "mode") {
      service?.configure({
        mode: value as "per-subagent" | "all-complete" | "parent-only",
      });
    } else {
      service?.configure({
        completeKind: value as "complete" | "error" | "question",
      });
    }
  };

  hostApi.registerCommand("good-news", {
    description: "Configure notification granularity and plan-complete kind",
    getArgumentCompletions: completions,
    handler: async (rawArgs: string) => {
      const command = parseCommand(rawArgs);
      switch (command.kind) {
        case "show": {
          const settings = settingsStore.load();
          ui.notify(
            `Notification settings (${settingsStore.getConfigPath()}):\n` +
              `  mode = ${settings.mode}\n` +
              `  completeKind = ${settings.completeKind}`,
          );
          return;
        }
        case "menu": {
          ui.notify(
            `Notification actions:\n${MENU_ACTIONS.map((a) => `  - ${a}`).join("\n")}`,
          );
          return;
        }
        case "set": {
          await settingsStore.saveSetting(command.key, command.value);
          applySetting(command.key, command.value);
          const settings = settingsStore.load();
          ui.notify(
            `Set ${command.key}=${settings[command.key]} (${settingsStore.getConfigPath()})`,
          );
          return;
        }
        case "reset": {
          settingsStore.reset(command.key);
          if (command.key === "mode") {
            service?.configure({ mode: "per-subagent" });
          } else if (command.key === "completeKind") {
            service?.configure({ completeKind: "complete" });
          } else {
            service?.configure({
              mode: "per-subagent",
              completeKind: "complete",
            });
          }
          const settings = settingsStore.load();
          ui.notify(
            `Reset${command.key ? ` ${command.key}` : " all"} settings (${settingsStore.getConfigPath()}):\n` +
              `  mode = ${settings.mode}\n` +
              `  completeKind = ${settings.completeKind}`,
          );
          return;
        }
      }
    },
  });
}
