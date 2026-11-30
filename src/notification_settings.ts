import { homedir } from "node:os";
import { join } from "node:path";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";

export type NotificationMode = "per-subagent" | "all-complete" | "parent-only";

export type NotificationCompleteKind = "complete" | "error" | "question";

export interface NotificationSettings {
  mode: NotificationMode;
  completeKind: NotificationCompleteKind;
}

export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = {
  mode: "per-subagent",
  completeKind: "complete",
};

const ALLOWED_MODES: readonly NotificationMode[] = [
  "per-subagent",
  "all-complete",
  "parent-only",
];

const ALLOWED_COMPLETE_KINDS: readonly NotificationCompleteKind[] = [
  "complete",
  "error",
  "question",
];

const MODE_KEY = "notifications.mode";
const COMPLETE_KIND_KEY = "notifications.completeKind";

function isNotificationMode(value: string): value is NotificationMode {
  return ALLOWED_MODES.includes(value as NotificationMode);
}

function isNotificationCompleteKind(
  value: string,
): value is NotificationCompleteKind {
  return ALLOWED_COMPLETE_KINDS.includes(value as NotificationCompleteKind);
}

function defaultPath(): string {
  const envPath = process.env.GOOD_NEWS_SETTINGS_PATH;
  if (envPath) {
    return envPath;
  }
  return join(homedir(), ".good-news-everyone.toml");
}

function parseLine(line: string): { key: string; value: string } | undefined {
  const trimmed = line.trim();
  if (trimmed.length === 0 || trimmed.startsWith("#")) {
    return undefined;
  }
  const equalsIndex = trimmed.indexOf("=");
  if (equalsIndex === -1) {
    return undefined;
  }
  const key = trimmed.slice(0, equalsIndex).trim();
  const rawValue = trimmed.slice(equalsIndex + 1).trim();
  const value = rawValue.replace(/^"(.*)"$/, "$1");
  return { key, value };
}

function parseSettings(text: string): NotificationSettings {
  const settings: NotificationSettings = { ...DEFAULT_NOTIFICATION_SETTINGS };
  for (const line of text.split("\n")) {
    const parsed = parseLine(line);
    if (!parsed) {
      continue;
    }
    if (parsed.key === MODE_KEY) {
      if (isNotificationMode(parsed.value)) {
        settings.mode = parsed.value;
      }
    } else if (parsed.key === COMPLETE_KIND_KEY) {
      if (isNotificationCompleteKind(parsed.value)) {
        settings.completeKind = parsed.value;
      }
    }
  }
  return settings;
}

function serializeSettings(settings: NotificationSettings): string {
  return [
    `${MODE_KEY} = "${settings.mode}"`,
    `${COMPLETE_KIND_KEY} = "${settings.completeKind}"`,
  ].join("\n") + "\n";
}

function isMissingFileError(error: unknown): boolean {
  return (
    typeof error === "object"
    && error !== null
    && "code" in error
    && error.code === "ENOENT"
  );
}

/**
 * Flat key = value TOML settings store for notification behavior.
 *
 * Reads/writes `$HOME/.good-news-everyone.toml` (overridable via
 * `GOOD_NEWS_SETTINGS_PATH`). Missing or malformed files fall back to
 * defaults. Writes are atomic via temp file + rename into the same
 * directory. No nested tables are supported.
 */
export class NotificationSettingsStore {
  private readonly configPath: string;

  public constructor(options?: { configPath?: string }) {
    this.configPath = options?.configPath ?? defaultPath();
  }

  /**
   * Resolved settings file path.
   */
  public getConfigPath(): string {
    return this.configPath;
  }

  /**
   * Load settings from disk; missing or malformed file returns defaults.
   * Invalid mode/completeKind values fall back to default for that key.
   */
  public load(): NotificationSettings {
    try {
      if (!existsSync(this.configPath)) {
        return { ...DEFAULT_NOTIFICATION_SETTINGS };
      }
      return parseSettings(readFileSync(this.configPath, "utf8"));
    } catch {
      return { ...DEFAULT_NOTIFICATION_SETTINGS };
    }
  }

  /**
   * Validate and persist a single setting atomically, then reload.
   * Throws on unknown key or invalid value.
   */
  public async saveSetting(
    key: "mode" | "completeKind",
    rawValue: string,
  ): Promise<NotificationSettings> {
    let validated: NotificationSettings;
    if (key === "mode") {
      if (!isNotificationMode(rawValue)) {
        throw new Error(
          `Invalid notification mode "${rawValue}". Allowed: ${ALLOWED_MODES.join(
            ", ",
          )}`,
        );
      }
      validated = { ...this.load(), mode: rawValue };
    } else {
      if (!isNotificationCompleteKind(rawValue)) {
        throw new Error(
          `Invalid notification completeKind "${rawValue}". Allowed: ${ALLOWED_COMPLETE_KINDS.join(
            ", ",
          )}`,
        );
      }
      validated = { ...this.load(), completeKind: rawValue };
    }
    await this.writeSettings(validated);
    return this.load();
  }

  /**
   * Delete a single key or the whole file. Missing file is silently ignored.
   */
  public reset(key?: "mode" | "completeKind"): NotificationSettings {
    if (key) {
      const keyToRemove = key === "mode" ? MODE_KEY : COMPLETE_KIND_KEY;
      let text: string;
      try {
        text = readFileSync(this.configPath, "utf8");
      } catch (error) {
        if (isMissingFileError(error)) {
          return { ...DEFAULT_NOTIFICATION_SETTINGS };
        }
        throw error;
      }
      const kept = text
        .split("\n")
        .filter((line) => {
          const parsed = parseLine(line);
          return parsed === undefined || parsed.key !== keyToRemove;
        })
        .join("\n");
      const dir = this.configPath.split("/").slice(0, -1).join("/") || ".";
      const tempName = `.${process.pid}.${crypto.randomUUID()}.tmp`;
      const tempPath = join(dir, tempName);
      writeFileSync(tempPath, kept.endsWith("\n") ? kept : kept + "\n");
      renameSync(tempPath, this.configPath);
      return this.load();
    }
    try {
      rmSync(this.configPath, { force: true });
    } catch (error) {
      if (!isMissingFileError(error)) {
        throw error;
      }
    }
    return { ...DEFAULT_NOTIFICATION_SETTINGS };
  }

  private async writeSettings(settings: NotificationSettings): Promise<void> {
    const dir = this.configPath.split("/").slice(0, -1).join("/") || ".";
    const tempName = `.${process.pid}.${crypto.randomUUID()}.tmp`;
    const tempPath = join(dir, tempName);
    writeFileSync(tempPath, serializeSettings(settings));
    renameSync(tempPath, this.configPath);
  }

}
