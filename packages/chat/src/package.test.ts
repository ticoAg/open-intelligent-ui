import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const own = json(at("../package.json"));
const site = json(at("../../../package.json"));

describe("the package", () => {
  it("asks for the versions this repository is tested with", () => {
    const installed = json(at("../../../package-lock.json")).packages as Record<string, { version: string }>;
    for (const [name, range] of Object.entries<string>(own.dependencies)) {
      if (site.dependencies[name]) expect([name, range]).toEqual([name, site.dependencies[name]]);
      expect([name, installed[`node_modules/${name}`]!.version.split(".")[0]]).toEqual([name, /\d+/.exec(range)![0]]);
    }
  });

  it("creates a project that uses it, and leaves a folder with files alone", () => {
    const folder = mkdtempSync(join(tmpdir(), "chat-"));
    const create = (target: string) => execFileSync(process.execPath, [at("../bin/create.mjs"), "create", target], { stdio: "pipe" });
    try {
      create(join(folder, "My Shop"));
      const app = json(join(folder, "My Shop/package.json"));
      expect([app.name, app.dependencies[own.name]]).toEqual(["my-shop", `^${own.version}`]);
      expect(readdirSync(join(folder, "My Shop"))).toEqual(expect.arrayContaining([".gitignore", ".env.example", "server", "src"]));
      expect(() => create(folder)).toThrow("is not empty");
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});
