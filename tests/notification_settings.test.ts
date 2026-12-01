import { expect, test } from "bun:test";
import { join } from "node:path";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NotificationCompleteKind,
  NotificationMode,
  NotificationSettingsStore,
} from "../src/notification_settings";

function tempConfigPath(suffix = "settings"): string {
  return join(process.env.HOME ?? "/tmp", `.good-news-everyone-test-${suffix}.toml`);
}

test("missing file returns defaults", () => {
  const store = new NotificationSettingsStore({ configPath: tempConfigPath("missing") });
  expect(store.load()).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  expect(store.getConfigPath()).toBe(tempConfigPath("missing"));
});

test("malformed file returns defaults for invalid values", async () => {
  const path = tempConfigPath("malformed");
  await Bun.write(path, "notifications.mode = \"bogus\"\nnotifications.completeKind = \"nope\"\ngarbage line without equals\n");
  const store = new NotificationSettingsStore({ configPath: path });
  expect(store.load()).toEqual({
    mode: DEFAULT_NOTIFICATION_SETTINGS.mode,
    completeKind: DEFAULT_NOTIFICATION_SETTINGS.completeKind,
  });
  await Bun.$`rm ${path}`;
});

test("loads valid mode and completeKind from flat TOML", async () => {
  const path = tempConfigPath("valid");
  await Bun.write(
    path,
    'notifications.mode = "all-complete"\nnotifications.completeKind = "error"\n',
  );
  const store = new NotificationSettingsStore({ configPath: path });
  expect(store.load()).toEqual({
    mode: "all-complete",
    completeKind: "error",
  });
  await Bun.$`rm ${path}`;
});

test("saveSetting writes atomically and load returns saved value", async () => {
  const path = tempConfigPath("save");
  await Bun.write(path, 'notifications.mode = "per-subagent"\n');
  const store = new NotificationSettingsStore({ configPath: path });

  const result = await store.saveSetting("mode", "parent-only");
  expect(result.mode).toBe("parent-only");
  expect(result.completeKind).toBe("complete");

  const loaded = store.load();
  expect(loaded.mode).toBe("parent-only");
  expect(loaded.completeKind).toBe("complete");

  const content = await Bun.file(path).text();
  expect(content).toContain('notifications.mode = "parent-only"');
  expect(content).not.toContain("bogus");
  await Bun.$`rm ${path}`;
});

test("saveSetting rejects unknown key", async () => {
  const store = new NotificationSettingsStore({ configPath: tempConfigPath("reject") });
  await expect(store.saveSetting("bogus" as never, "x")).rejects.toThrow();
});

test("saveSetting rejects invalid mode value", async () => {
  const store = new NotificationSettingsStore({ configPath: tempConfigPath("invalid-mode") });
  await expect(store.saveSetting("mode", "not-a-mode")).rejects.toThrow();
});

test("saveSetting rejects invalid completeKind value", async () => {
  const store = new NotificationSettingsStore({ configPath: tempConfigPath("invalid-kind") });
  await expect(store.saveSetting("completeKind", "not-a-kind")).rejects.toThrow();
});

test("reset single key restores default for that key", async () => {
  const path = tempConfigPath("reset-single");
  await Bun.write(path, 'notifications.mode = "parent-only"\nnotifications.completeKind = "error"\n');
  const store = new NotificationSettingsStore({ configPath: path });

  const result = store.reset("mode");
  expect(result.mode).toBe("per-subagent");
  expect(result.completeKind).toBe("error");

  const content = await Bun.file(path).text();
  expect(content).not.toContain("notifications.mode");
  expect(content).toContain('notifications.completeKind = "error"');
  await Bun.$`rm ${path}`;
});

test("reset without key deletes whole file and returns defaults", async () => {
  const path = tempConfigPath("reset-all");
  await Bun.write(path, 'notifications.mode = "parent-only"\n');
  const store = new NotificationSettingsStore({ configPath: path });

  const result = store.reset();
  expect(result).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  expect(await Bun.file(path).exists()).toBe(false);
});

test("reset missing file is silent", () => {
  const store = new NotificationSettingsStore({ configPath: tempConfigPath("reset-missing") });
  expect(store.reset()).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
  expect(store.reset("mode")).toEqual(DEFAULT_NOTIFICATION_SETTINGS);
});

test("reset propagates filesystem errors", async () => {
  const path = tempConfigPath("reset-error");
  await Bun.$`rm -rf ${path}`;
  await Bun.$`mkdir ${path}`;
  const store = new NotificationSettingsStore({ configPath: path });

  expect(() => store.reset("mode")).toThrow();

  await Bun.$`rm -rf ${path}`;
});

test("configPath honors GOOD_NEWS_SETTINGS_PATH env override", () => {
  const original = process.env.GOOD_NEWS_SETTINGS_PATH;
  const custom = join(process.env.HOME ?? "/tmp", ".custom-good-news.toml");
  process.env.GOOD_NEWS_SETTINGS_PATH = custom;
  try {
    const store = new NotificationSettingsStore();
    expect(store.getConfigPath()).toBe(custom);
  } finally {
    if (original === undefined) {
      delete process.env.GOOD_NEWS_SETTINGS_PATH;
    } else {
      process.env.GOOD_NEWS_SETTINGS_PATH = original;
    }
  }
});

test("default path is HOME/.good-news-everyone.toml", () => {
  const original = process.env.GOOD_NEWS_SETTINGS_PATH;
  delete process.env.GOOD_NEWS_SETTINGS_PATH;
  try {
    const store = new NotificationSettingsStore();
    expect(store.getConfigPath()).toBe(
      join(process.env.HOME ?? "/tmp", ".good-news-everyone.toml"),
    );
  } finally {
    if (original === undefined) {
      delete process.env.GOOD_NEWS_SETTINGS_PATH;
    } else {
      process.env.GOOD_NEWS_SETTINGS_PATH = original;
    }
  }
});

test("NotificationMode type covers all three modes", () => {
  const modes: NotificationMode[] = ["per-subagent", "all-complete", "parent-only"];
  expect(modes).toHaveLength(3);
});

test("NotificationCompleteKind covers all three kinds", () => {
  const kinds: NotificationCompleteKind[] = ["complete", "error", "question"];
  expect(kinds).toHaveLength(3);
});
