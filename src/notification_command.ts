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

export interface NotificationCompletionItem {
  value: string;
  label: string;
  description?: string;
}

export interface NotificationCommandHostApi {
  registerCommand(
    name: string,
    options: {
      description: string;
      getArgumentCompletions?: (
        prefix: string,
      ) => NotificationCompletionItem[] | null;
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

const COMMAND_DESCRIPTIONS: Record<string, string> = {
  show: "Show current notification settings",
  menu: "List available configuration actions",
  set: "Set a notification setting",
  reset: "Reset notification settings",
};

function completionItems(
  values: readonly string[],
  prefix: string,
  descriptions: Record<string, string> = {},
): NotificationCompletionItem[] | null {
  const matches = values.filter((value) => value.startsWith(prefix));
  if (matches.length === 0) {
    return null;
  }
  return matches.map((value) => {
    const description = descriptions[value];
    return description
      ? { value, label: value, description }
      : { value, label: value };
  });
}

function getArgumentCompletions(
  prefix: string,
): NotificationCompletionItem[] | null {
  const words = prefix.trim().split(/\s+/).filter(Boolean);
  const hasTrailingSpace = /\s$/.test(prefix);
  const current = hasTrailingSpace ? "" : (words.pop() ?? "");

  if (words.length === 0) {
    return completionItems(
      ["show", "menu", "set", "reset"],
      current,
      COMMAND_DESCRIPTIONS,
    );
  }
  if (words[0] === "set" && words.length === 1) {
    return completionItems(MODE_KEYS, current);
  }
  if (words[0] === "set" && words.length === 2) {
    if (words[1] === "mode") {
      return completionItems(MODE_VALUES, current);
    }
    if (words[1] === "completeKind") {
      return completionItems(COMPLETE_KIND_VALUES, current);
    }
  }
  if (words[0] === "reset" && words.length === 1) {
    return completionItems(MODE_KEYS, current);
  }
  return null;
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
    getArgumentCompletions,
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
