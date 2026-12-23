#!/usr/bin/env node
import { cpSync, existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const own = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const [command, folder] = process.argv.slice(2);
if (command !== "create" || !folder) {
  console.log(`Usage: npx ${own.name} create <folder>`);
  process.exit(command ? 1 : 0);
}
const target = resolve(folder);
if (existsSync(target) && readdirSync(target).length) {
  console.error(`${target} is not empty.`);
  process.exit(1);
}

cpSync(fileURLToPath(new URL("../template", import.meta.url)), target, { recursive: true });
renameSync(join(target, "_gitignore"), join(target, ".gitignore")); // npm leaves a .gitignore out of a package
const path = join(target, "package.json");
const app = JSON.parse(readFileSync(path, "utf8"));
app.name = basename(target).toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[._-]+/, "") || "chat";
app.dependencies[own.name] = `^${own.version}`;
writeFileSync(path, `${JSON.stringify(app, null, 2)}\n`);

console.log(`Created ${target}\n\n  cd ${folder}\n  npm install\n  cp .env.example .env    # then fill in your model\n  npm run server          # and, in another terminal:\n  npm run dev`);
