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
    return { kind: "menu" };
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

export interface NotificationCommandContext {
  ui?: {
    notify(message: string, type?: "info" | "error"): void;
    select?(title: string, options: string[]): Promise<string | undefined>;
  };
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
      handler: (
        args: string,
        context: NotificationCommandContext,
      ) => void | Promise<void>;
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

function notify(
  context: NotificationCommandContext,
  message: string,
  type: "info" | "error" = "info",
): void {
  context.ui?.notify?.(message, type);
}

async function showSettings(
  context: NotificationCommandContext,
  settingsStore: NotificationSettingsStore,
  status?: string,
): Promise<void> {
  const settings = settingsStore.load();
  const lines = [
    status,
    `Notification settings (${settingsStore.getConfigPath()}):`,
    `  mode = ${settings.mode}`,
    `  completeKind = ${settings.completeKind}`,
  ].filter((line): line is string => line !== undefined);
  notify(context, lines.join("\n"));
}

function configureSetting(
  service: ConfigurableNotificationService | undefined,
  key: "mode" | "completeKind",
  value: string,
): void {
  if (key === "mode") {
    service?.configure?.({
      mode: value as "per-subagent" | "all-complete" | "parent-only",
    });
    return;
  }
  service?.configure?.({
    completeKind: value as "complete" | "error" | "question",
  });
}

async function setSetting(
  context: NotificationCommandContext,
  settingsStore: NotificationSettingsStore,
  service: ConfigurableNotificationService | undefined,
  key: "mode" | "completeKind",
  value: string,
): Promise<void> {
  await settingsStore.saveSetting(key, value);
  configureSetting(service, key, value);
  await showSettings(context, settingsStore, `Set ${key}=${value}`);
}

async function resetSetting(
  context: NotificationCommandContext,
  settingsStore: NotificationSettingsStore,
  service: ConfigurableNotificationService | undefined,
  key?: "mode" | "completeKind",
): Promise<void> {
  settingsStore.reset(key);
  if (key) {
    configureSetting(service, key, key === "mode" ? "per-subagent" : "complete");
  } else {
    service?.configure?.({
      mode: "per-subagent",
      completeKind: "complete",
    });
  }
  await showSettings(
    context,
    settingsStore,
    `Reset${key ? ` ${key}` : " all"} settings`,
  );
}

async function handleMenu(
  context: NotificationCommandContext,
  settingsStore: NotificationSettingsStore,
  service: ConfigurableNotificationService | undefined,
): Promise<void> {
  const select = context.ui?.select?.bind(context.ui);
  if (!select) {
    await showSettings(context, settingsStore);
    return;
  }
  const action = await select("Good news settings", [...MENU_ACTIONS]);
  if (!action) return;
  if (action === "Show current settings") {
    await showSettings(context, settingsStore);
    return;
  }
  if (action === "Set notification mode") {
    const value = await select("Set notification mode", [...MODE_VALUES]);
    if (value) await setSetting(context, settingsStore, service, "mode", value);
    return;
  }
  if (action === "Set plan-complete kind") {
    const value = await select("Set plan-complete kind", [...COMPLETE_KIND_VALUES]);
    if (value) {
      await setSetting(context, settingsStore, service, "completeKind", value);
    }
    return;
  }
  if (action === "Reset a setting") {
    const key = await select("Reset which setting?", [...MODE_KEYS]);
    if (key === "mode" || key === "completeKind") {
      await resetSetting(context, settingsStore, service, key);
    }
    return;
  }
  if (action === "Reset all settings") {
    await resetSetting(context, settingsStore, service);
    return;
  }
  throw new Error(`Unknown settings menu action: ${action}`);
}

async function handleCommand(
  command: NotificationCommand,
  context: NotificationCommandContext,
  settingsStore: NotificationSettingsStore,
  service: ConfigurableNotificationService | undefined,
): Promise<void> {
  if (command.kind === "show") {
    await showSettings(context, settingsStore);
    return;
  }
  if (command.kind === "menu") {
    await handleMenu(context, settingsStore, service);
    return;
  }
  if (command.kind === "set") {
    await setSetting(context, settingsStore, service, command.key, command.value);
    return;
  }
  await resetSetting(context, settingsStore, service, command.key);
}

export function registerNotificationCommand(
  hostApi: NotificationCommandHostApi,
  settingsStore: NotificationSettingsStore,
  service?: ConfigurableNotificationService,
): void {
  hostApi.registerCommand("good-news", {
    description: "Configure notification granularity and plan-complete kind",
    getArgumentCompletions,
    handler: async (rawArgs: string, context: NotificationCommandContext) => {
      try {
        await handleCommand(parseCommand(rawArgs), context, settingsStore, service);
      } catch (error) {
        notify(context, error instanceof Error ? error.message : String(error), "error");
      }
    },
  });
}
