import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function exists(path: string): Promise<boolean> {
  try {
    await readFile(path);
    return true;
  } catch {
    return false;
  }
}

async function runInstall(agent: "pi" | "omp"): Promise<{
  commandLog: string;
  legacyPaths: string[];
  home: string;
}> {
  const home = await mkdtemp(join(tmpdir(), "good-news-install-"));
  const bin = join(home, "bin");
  const extensionDir =
    agent === "pi"
      ? join(home, ".pi", "agent", "extensions")
      : join(home, ".omp", "agent", "extensions");
  const legacyPaths = [
    join(extensionDir, "ai-toolkit-notify.ts"),
    join(extensionDir, "ai-toolkit-notify-hook.ts"),
    join(extensionDir, "gb-agent-notifications-hook.ts"),
    join(extensionDir, "good-news-everyone-hook.ts"),
  ];
  if (agent === "omp") {
    legacyPaths.push(join(home, ".omp", "agent", "hooks", "post", "ai-toolkit-notify.ts"));
  }
  await mkdir(bin, { recursive: true });
  await mkdir(extensionDir, { recursive: true });
  await mkdir(join(home, ".omp", "agent", "hooks", "post"), { recursive: true });
  for (const path of legacyPaths) {
    await writeFile(path, "legacy hook");
  }

  const commandLogPath = join(home, "command.log");
  const commandPath = join(bin, agent);
  await writeFile(
    commandPath,
    '#!/bin/sh\nprintf "%s\\n" "$*" >> "$INSTALL_LOG"\n',
  );
  await chmod(commandPath, 0o755);
  const result = Bun.spawnSync(["bash", "scripts/install.sh", agent], {
    cwd: join(import.meta.dir, ".."),
    env: {
      HOME: home,
      INSTALL_LOG: commandLogPath,
      PATH: `${bin}:${process.env.PATH ?? ""}`,
    },
  });
  const commandLog = await readFile(commandLogPath, "utf8");
  expect(result.exitCode).toBe(0);
  return { commandLog, legacyPaths, home };
}

test("pi install delegates to the package manager and removes legacy hooks", async () => {
  const { commandLog, home, legacyPaths } = await runInstall("pi");
  try {
    const root = join(import.meta.dir, "..");
    const removeRegistry = "remove npm:@gbrennon/good-news-everyone";
    const removeCheckout = `remove ${root}`;
    const installCheckout = `install ${root} --approve`;
    expect(commandLog).toContain(removeRegistry);
    expect(commandLog).toContain(removeCheckout);
    expect(commandLog).toContain(installCheckout);
    expect(commandLog.indexOf(removeRegistry)).toBeLessThan(commandLog.indexOf(removeCheckout));
    expect(commandLog.indexOf(removeCheckout)).toBeLessThan(commandLog.indexOf(installCheckout));
    for (const path of legacyPaths) {
      expect(await exists(path)).toBe(false);
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("omp install delegates to the plugin manager and removes legacy hooks", async () => {
  const { commandLog, home, legacyPaths } = await runInstall("omp");
  try {
    expect(commandLog).toContain(
      `plugin install ${join(import.meta.dir, "..")} --force`,
    );
    for (const path of legacyPaths) {
      expect(await exists(path)).toBe(false);
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
