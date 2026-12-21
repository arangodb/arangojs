// Checks the agent skills and the agent-related contents of the built package.
//
// Usage: npm run build && npm run check:skills
//
// 1. Frontmatter of every SKILL.md under skills/ and .agents/skills/
//    (name format, description and compatibility length, internal flag,
//    and library_version "main" in the repository copy of the usage skill).
// 2. Relative links and heading anchors in the usage skill resolve.
// 3. Every ```ts code block in the usage skill type-checks against build/.
//    Blocks may use the globals `db` (a Database) and `aql` without importing
//    them; everything else must be imported. Use ```js or ```sh for code that
//    is not meant to compile on its own.
// 4. build/ contains the usage skill with the package version stamped in,
//    the package AGENTS.md, and no contributor guidance.

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const build = join(root, "build");
const usageSkill = "arangojs-usage";
const usageDir = join(root, "skills", usageSkill);
const failures = [];

function fail(message) {
  failures.push(message);
}

function rel(path) {
  return relative(root, path).replaceAll("\\", "/");
}

function read(path) {
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
}

function listFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

function listSkills(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((name) => join(dir, name, "SKILL.md"))
    .filter((path) => existsSync(path));
}

// 1. Frontmatter ----------------------------------------------------------

function parseFrontmatter(path) {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(read(path));
  if (!match) return null;
  const lines = match[1].split("\n");
  const fields = {};
  let metadata = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const top = /^([a-z-]+):\s*(.*)$/.exec(line);
    if (top) {
      metadata = top[1] === "metadata";
      let value = top[2];
      if (/^[>|]-?$/.test(value)) {
        const block = [];
        while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) {
          block.push(lines[++i].trim());
        }
        value = block.join(" ");
      }
      fields[top[1]] = value.replace(/^"(.*)"$/, "$1");
      continue;
    }
    const nested = /^\s+([a-z_-]+):\s*(.*)$/.exec(line);
    if (metadata && nested) {
      fields[`metadata.${nested[1]}`] = nested[2].replace(/^"(.*)"$/, "$1");
    }
  }
  return fields;
}

const skillFiles = [
  ...listSkills(join(root, "skills")),
  ...listSkills(join(root, ".agents", "skills")),
];
if (!skillFiles.includes(join(usageDir, "SKILL.md"))) {
  fail(`missing ${rel(join(usageDir, "SKILL.md"))}`);
}
for (const file of skillFiles) {
  const fields = parseFrontmatter(file);
  if (!fields) {
    fail(`${rel(file)}: no YAML frontmatter`);
    continue;
  }
  const dirName = dirname(file).split(/[\\/]/).pop();
  const { name = "", description = "" } = fields;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) || name.length > 64) {
    fail(`${rel(file)}: invalid name "${name}"`);
  }
  if (name !== dirName) {
    fail(`${rel(file)}: name "${name}" does not match folder "${dirName}"`);
  }
  if (!description || description.length > 1024) {
    fail(`${rel(file)}: description must be 1-1024 characters (${description.length})`);
  }
  if ("compatibility" in fields && !/^.{1,500}$/s.test(fields.compatibility)) {
    fail(`${rel(file)}: compatibility must be 1-500 characters`);
  }
  if (
    file === join(usageDir, "SKILL.md") &&
    fields["metadata.library_version"] !== "main"
  ) {
    // Only the build stamps a release number, so a copy taken from the
    // repository never claims to match a release.
    fail(`${rel(file)}: metadata.library_version must be "main" in the repository`);
  }
  const internal = fields["metadata.internal"] === "true";
  const isContributorSkill = file.startsWith(join(root, ".agents"));
  if (isContributorSkill && !internal) {
    fail(`${rel(file)}: contributor skill needs metadata.internal: true`);
  }
  if (!isContributorSkill && internal) {
    fail(`${rel(file)}: published skill must not be internal`);
  }
}

// 2. Links and anchors -----------------------------------------------------

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");
}

function anchors(path) {
  return new Set(
    read(path)
      .replace(/```[\s\S]*?```/g, "")
      .split("\n")
      .filter((line) => /^#{1,6}\s/.test(line))
      .map((line) => slug(line.replace(/^#+\s/, "")))
  );
}

function checkLinks(file, baseDir) {
  const text = read(file).replace(/```[\s\S]*?```/g, "");
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^[a-z]+:/i.test(target)) continue;
    const [pathPart, anchor] = target.split("#");
    const linked = pathPart ? resolve(baseDir, pathPart) : file;
    if (!existsSync(linked)) {
      fail(`${rel(file)}: broken link ${target}`);
    } else if (anchor && linked.endsWith(".md") && !anchors(linked).has(anchor)) {
      fail(`${rel(file)}: missing anchor ${target}`);
    }
  }
}

const usageFiles = listFiles(usageDir).filter((path) => path.endsWith(".md"));
for (const file of usageFiles) checkLinks(file, dirname(file));

// 3. Type-check ts blocks ------------------------------------------------

const builtTypes = join(build, "index.d.ts");
if (!existsSync(builtTypes)) {
  fail("build/ is missing or incomplete: run `npm run build` first");
} else {
  const workDir = mkdtempSync(join(tmpdir(), "arangojs-skill-check-"));
  try {
    const snippets = [];
    for (const file of usageFiles) {
      const blocks = [...read(file).matchAll(/^```ts\n([\s\S]*?)^```$/gm)];
      blocks.forEach(([, code], index) => {
        const name = `${rel(file).replace(/[\\/.]/g, "_")}__${index + 1}.ts`;
        writeFileSync(join(workDir, name), `${code}\nexport {};\n`);
        snippets.push({ name, source: `${rel(file)} (ts block ${index + 1})` });
      });
    }
    writeFileSync(
      join(workDir, "globals.d.ts"),
      [
        'declare const db: import("arangojs").Database;',
        'declare const aql: typeof import("arangojs").aql;',
        "",
      ].join("\n")
    );
    const buildPath = build.replaceAll("\\", "/");
    writeFileSync(
      join(workDir, "tsconfig.json"),
      JSON.stringify(
        {
          compilerOptions: {
            target: "es2022",
            lib: ["es2023"],
            module: "esnext",
            moduleResolution: "bundler",
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            types: ["node"],
            typeRoots: [join(root, "node_modules", "@types").replaceAll("\\", "/")],
            paths: {
              arangojs: [`${buildPath}/index.d.ts`],
              "arangojs/*": [`${buildPath}/*.d.ts`],
            },
          },
          include: ["*.ts"],
        },
        null,
        2
      )
    );
    const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
    try {
      execFileSync(process.execPath, [tsc, "-p", workDir], {
        cwd: workDir,
        encoding: "utf8",
        stdio: "pipe",
      });
    } catch (error) {
      let output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
      for (const { name, source } of snippets) {
        output = output.replaceAll(name, source);
      }
      fail(`type errors in skill code blocks:\n${output.trim()}`);
    }
    console.log(`Type-checked ${snippets.length} ts code blocks.`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

// 4. Built package contents ----------------------------------------------

if (existsSync(join(build, "package.json"))) {
  const { version } = JSON.parse(read(join(build, "package.json")));
  const builtSkillDir = join(build, "skills", usageSkill);
  for (const file of usageFiles) {
    const builtFile = join(builtSkillDir, relative(usageDir, file));
    if (!existsSync(builtFile)) {
      fail(`missing in build: ${rel(builtFile)}`);
    } else {
      // SKILL.md differs only in the stamped library_version line.
      const unstamp = (text) =>
        text.replace(/^  library_version: .*$/m, "  library_version: <stamped>");
      if (unstamp(read(file)) !== unstamp(read(builtFile))) {
        fail(`stale in build: ${rel(builtFile)} (run npm run build)`);
      }
    }
  }
  const builtSkill = join(builtSkillDir, "SKILL.md");
  if (existsSync(builtSkill)) {
    const stamped = parseFrontmatter(builtSkill)?.["metadata.library_version"];
    if (stamped !== version) {
      fail(`build: SKILL.md library_version is "${stamped}", expected "${version}"`);
    }
  }
  const builtAgents = join(build, "AGENTS.md");
  if (!existsSync(builtAgents)) {
    fail("build: AGENTS.md is missing");
  } else {
    if (read(builtAgents) !== read(join(root, "docs", "package-agents.md"))) {
      fail("build: AGENTS.md is not docs/package-agents.md");
    }
    checkLinks(builtAgents, build);
  }
  for (const forbidden of ["CLAUDE.md", "GEMINI.md", "CONTRIBUTING.md", ".agents"]) {
    if (existsSync(join(build, forbidden))) {
      fail(`build: contributor file ${forbidden} must not be published`);
    }
  }
  for (const skill of listSkills(join(build, "skills"))) {
    const name = dirname(skill).split(/[\\/]/).pop();
    if (name !== usageSkill) fail(`build: unexpected skill ${name}`);
  }
}

if (failures.length) {
  console.error(`check-skills: ${failures.length} problem(s)\n`);
  for (const message of failures) console.error(`- ${message}\n`);
  process.exit(1);
}
console.log("check-skills: OK");
