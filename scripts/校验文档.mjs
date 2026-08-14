#!/usr/bin/env node

import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const writeAll = process.argv.includes("--write-all");
const writePairAt = process.argv.indexOf("--write-pair");
const requestedPairs = writePairAt >= 0 ? process.argv.slice(writePairAt + 1).filter((arg) => !arg.startsWith("--")) : [];
const errors = [];
const warnings = [];

const excludedPairs = new Set([
  "docs/文档维护规则.md",
  "docs/参考/框架接口/继承接口.md",
  "docs/维护/国际化/文风样例.md",
  "docs/维护/国际化/术语规范.md",
  "docs/维护/国际化/翻译提示词.md",
]);

function repoPath(absolute) {
  return relative(repositoryRoot, absolute).split(sep).join("/");
}

function walk(directory, { includeSymlinks = false } = {}) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === ".git" || entry.name === "node_modules") return [];
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) return walk(absolute, { includeSymlinks });
    if (entry.isFile() || (includeSymlinks && entry.isSymbolicLink())) return [absolute];
    return [];
  });
}

function blobHash(buffer) {
  return createHash("sha1").update(`blob ${buffer.length}\0`).update(buffer).digest("hex");
}

function pairPaths(primary) {
  const base = primary.slice(0, -3);
  return {
    primary,
    chinese: `${base}.zh.md`,
    sidecar: `${base}.i18n.yaml`,
  };
}

function primaryFromArtifact(file) {
  if (file.endsWith(".zh.md")) return `${file.slice(0, -6)}.md`;
  if (file.endsWith(".i18n.yaml")) return `${file.slice(0, -10)}.md`;
  return file;
}

function discoverPairs() {
  const roots = [resolve(repositoryRoot, "docs"), resolve(repositoryRoot, ".agents", "notes")];
  const artifacts = roots.flatMap((root) => walk(root)).filter((file) => (
    file.endsWith(".md") || file.endsWith(".i18n.yaml")
  ));
  const primaries = new Set(artifacts.map(primaryFromArtifact));
  return [...primaries].sort().map(pairPaths);
}

function sidecarText(paths) {
  const primaryBuffer = readFileSync(paths.primary);
  const chineseBuffer = readFileSync(paths.chinese);
  const primaryName = paths.primary.split(sep).at(-1);
  const chineseName = paths.chinese.split(sep).at(-1);
  const primaryPath = repoPath(paths.primary);
  return [
    "# Bilingual-pair consistency record (docs/维护/国际化/索引.md).",
    "# The hashes identify the last contents confirmed to say the same thing.",
    "# After editing either side, update its counterpart and run:",
    `#   node scripts/校验文档.mjs --write-pair ${primaryPath}`,
    `${primaryName}: ${blobHash(primaryBuffer)}`,
    `${chineseName}: ${blobHash(chineseBuffer)}`,
    "",
  ].join("\n");
}

function resolveRequestedPair(argument) {
  const absolute = resolve(repositoryRoot, argument);
  const primary = primaryFromArtifact(absolute);
  return pairPaths(primary);
}

const pairs = discoverPairs();
if (writeAll || requestedPairs.length) {
  const selected = writeAll ? pairs : requestedPairs.map(resolveRequestedPair);
  for (const paths of selected) {
    const primaryPath = repoPath(paths.primary);
    if (excludedPairs.has(primaryPath)) {
      if (!writeAll) errors.push(`${primaryPath} 明确排除双语配对，不能写入 sidecar`);
      continue;
    }
    if (!existsSync(paths.primary) || !existsSync(paths.chinese)) {
      errors.push(`无法记录不完整配对：${primaryPath}`);
      continue;
    }
    writeFileSync(paths.sidecar, sidecarText(paths));
  }
}

function checkChinesePaths() {
  const docsRoot = resolve(repositoryRoot, "docs");
  const han = /\p{Script=Han}/u;
  for (const file of walk(docsRoot)) {
    const relativePath = relative(docsRoot, file);
    const segments = relativePath.split(sep);
    for (const directory of segments.slice(0, -1)) {
      if (!han.test(directory)) errors.push(`docs 目录名不含简体中文语义：docs/${directory}`);
    }
    if (!file.endsWith(".md")) continue;
    const filename = segments.at(-1);
    const semanticName = filename.replace(/\.zh\.md$/, "").replace(/\.md$/, "");
    if (!han.test(semanticName)) errors.push(`Markdown 文件名不含简体中文语义：${repoPath(file)}`);
  }
}

function stripCodeAndComments(markdown, { preserveInlineCode = false } = {}) {
  const lines = markdown.split("\n");
  let fence = null;
  const visible = [];
  for (const line of lines) {
    const match = line.match(/^\s*(`{3,}|~{3,})/);
    if (match) {
      if (!fence) fence = match[1][0];
      else if (match[1][0] === fence) fence = null;
      visible.push("");
      continue;
    }
    visible.push(fence ? "" : line);
  }
  return visible
    .join("\n")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`([^`\n]*)`/g, preserveInlineCode ? "$1" : "");
}

function extractTargets(markdown) {
  const content = stripCodeAndComments(markdown);
  const targets = [];
  const inline = /!?\[[^\]\n]*\]\((<[^>\n]+>|[^)\s\n]+)(?:\s+["'][^)\n]*["'])?\)/g;
  for (const match of content.matchAll(inline)) {
    const image = match[0].startsWith("!");
    targets.push({ target: match[1], image, offset: match.index });
  }
  const definitions = /^\s*\[[^\]\n]+\]:\s*(<[^>\n]+>|\S+)/gm;
  for (const match of content.matchAll(definitions)) {
    targets.push({ target: match[1], image: false, offset: match.index });
  }
  const html = /\b(?:href|src)=["']([^"']+)["']/gi;
  for (const match of content.matchAll(html)) {
    targets.push({ target: match[1], image: false, offset: match.index });
  }
  return targets.sort((left, right) => left.offset - right.offset);
}

function splitLink(raw) {
  const unwrapped = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw;
  const hashAt = unwrapped.indexOf("#");
  return {
    pathname: hashAt >= 0 ? unwrapped.slice(0, hashAt) : unwrapped,
    fragment: hashAt >= 0 ? unwrapped.slice(hashAt + 1) : "",
  };
}

function slugifyHeading(text) {
  let value = text
    .replace(/<[^>]+>/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*_~]/g, "")
    .trim()
    .toLowerCase();
  value = value.replace(/[^\p{Letter}\p{Number}\p{Mark}\s_-]/gu, "");
  return value.replace(/\s+/g, "-");
}

const anchorCache = new Map();
function anchorsFor(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const anchors = new Set();
  const counts = new Map();
  const content = readFileSync(file, "utf8");
  for (const line of stripCodeAndComments(content, { preserveInlineCode: true }).split("\n")) {
    const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
    if (!heading) continue;
    const base = slugifyHeading(heading[1]);
    const count = counts.get(base) ?? 0;
    counts.set(base, count + 1);
    anchors.add(count ? `${base}-${count}` : base);
  }
  for (const match of content.matchAll(/\b(?:id|name)=["']([^"']+)["']/gi)) anchors.add(match[1]);
  anchorCache.set(file, anchors);
  return anchors;
}

function targetLine(markdown, offset) {
  return markdown.slice(0, offset).split("\n").length;
}

function checkMarkdownLinks() {
  const markdownFiles = walk(repositoryRoot).filter((file) => file.endsWith(".md"));
  for (const file of markdownFiles) {
    const markdown = readFileSync(file, "utf8");
    for (const link of extractTargets(markdown)) {
      const raw = link.target.startsWith("<") && link.target.endsWith(">") ? link.target.slice(1, -1) : link.target;
      if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(raw)) continue;
      const { pathname, fragment } = splitLink(raw);
      let decodedPath;
      let decodedFragment;
      try {
        decodedPath = decodeURIComponent(pathname);
        decodedFragment = decodeURIComponent(fragment);
      } catch {
        errors.push(`${repoPath(file)}:${targetLine(markdown, link.offset)} 包含无效 URL 编码：${raw}`);
        continue;
      }
      const target = decodedPath
        ? decodedPath.startsWith("/")
          ? resolve(repositoryRoot, `.${decodedPath}`)
          : resolve(dirname(file), decodedPath)
        : file;
      if (!existsSync(target)) {
        errors.push(`${repoPath(file)}:${targetLine(markdown, link.offset)} 链接目标不存在：${raw}`);
        continue;
      }
      if (!fragment || statSync(target).isDirectory() || extname(target).toLowerCase() !== ".md") continue;
      if (!anchorsFor(target).has(decodedFragment)) {
        errors.push(`${repoPath(file)}:${targetLine(markdown, link.offset)} 锚点不存在：${raw}`);
      }
    }
  }
  return markdownFiles.length;
}

function fenceSignature(markdown) {
  const result = [];
  const lines = markdown.split("\n");
  let fence = null;
  let block = [];
  for (const line of lines) {
    const open = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!fence && open) {
      fence = { marker: open[1][0], length: open[1].length, info: open[2].trim() };
      block = [];
      continue;
    }
    if (fence && new RegExp(`^\\s*${fence.marker}{${fence.length},}\\s*$`).test(line)) {
      result.push(`${fence.marker}:${fence.info}\n${block.join("\n")}`);
      fence = null;
      block = [];
      continue;
    }
    if (fence) block.push(line);
  }
  if (fence) result.push(`未闭合:${fence.marker}:${fence.info}\n${block.join("\n")}`);
  return result;
}

function tableSignature(markdown) {
  const lines = stripCodeAndComments(markdown).split("\n");
  const result = [];
  let current = [];
  const flush = () => {
    if (current.length >= 2 && current.some((line) => /^\s*\|?\s*:?-{3,}/.test(line))) {
      const widths = current.map((line) => {
        const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
        return trimmed.split(/(?<!\\)\|/).length;
      });
      result.push(`${current.length}:${widths.join(",")}`);
    }
    current = [];
  };
  for (const line of lines) {
    if (line.includes("|") && /^\s*\|?.+\|?\s*$/.test(line)) current.push(line);
    else flush();
  }
  flush();
  return result;
}

function structuralSignature(markdown, counterpartNames) {
  const visible = stripCodeAndComments(markdown);
  const headings = [...visible.matchAll(/^\s{0,3}(#{1,6})\s+/gm)].map((match) => match[1].length);
  const lists = [...visible.matchAll(/^([ \t]*)([-+*]|\d+\.)(?=[ \t])/gm)].map((match) => {
    const marker = /^\d/.test(match[2]) ? `ol:${Number.parseInt(match[2], 10)}` : "ul";
    return `${match[1].length}:${marker}`;
  });
  const links = extractTargets(markdown)
    .filter((entry) => !entry.image)
    .map((entry) => entry.target.replace(/^<|>$/g, ""))
    .filter((target) => !counterpartNames.has(target));
  return {
    headings,
    fences: fenceSignature(markdown),
    tables: tableSignature(markdown),
    lists,
    links,
  };
}

function equalArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function parseSidecar(paths) {
  const content = readFileSync(paths.sidecar, "utf8");
  const values = new Map();
  for (const line of content.split("\n")) {
    const match = line.match(/^([^#][^:]*\.md):\s*([0-9a-f]{40})\s*$/);
    if (match) values.set(match[1], match[2]);
  }
  return values;
}

function checkPairs() {
  let checked = 0;
  for (const paths of pairs) {
    const primaryPath = repoPath(paths.primary);
    const excluded = excludedPairs.has(primaryPath);
    const presence = {
      primary: existsSync(paths.primary),
      chinese: existsSync(paths.chinese),
      sidecar: existsSync(paths.sidecar),
    };

    if (excluded) {
      if (!presence.primary) errors.push(`排除项主文件缺失：${primaryPath}`);
      if (presence.chinese || presence.sidecar) errors.push(`排除项不应有配对文件：${primaryPath}`);
      continue;
    }
    if (!presence.primary || !presence.chinese || !presence.sidecar) {
      errors.push(`双语配对不完整：${primaryPath} (${JSON.stringify(presence)})`);
      continue;
    }

    checked += 1;
    const values = parseSidecar(paths);
    for (const file of [paths.primary, paths.chinese]) {
      const name = file.split(sep).at(-1);
      const expected = blobHash(readFileSync(file));
      if (values.get(name) !== expected) {
        errors.push(`配对 hash 过期：${repoPath(file)}`);
      }
    }

    const primaryText = readFileSync(paths.primary, "utf8");
    const chineseText = readFileSync(paths.chinese, "utf8");
    const counterpartNames = new Set([
      paths.primary.split(sep).at(-1),
      paths.chinese.split(sep).at(-1),
    ]);
    const left = structuralSignature(primaryText, counterpartNames);
    const right = structuralSignature(chineseText, counterpartNames);
    for (const key of Object.keys(left)) {
      if (!equalArray(left[key], right[key])) {
        errors.push(`双语结构不一致（${key}）：${primaryPath}`);
      }
    }

    const chineseBacklink = `[English](${paths.primary.split(sep).at(-1)})`;
    if (!chineseText.includes(chineseBacklink)) {
      errors.push(`中文配对缺少 English 回链：${repoPath(paths.chinese)}`);
    }
  }
  return checked;
}

function checkTextFiles() {
  const knownTextNames = new Set(["LICENSE", "CODEOWNERS", ".gitignore"]);
  const knownTextExtensions = new Set([".md", ".yaml", ".yml", ".json", ".mjs"]);
  let checked = 0;
  for (const file of walk(repositoryRoot, { includeSymlinks: true })) {
    if (lstatSync(file).isSymbolicLink()) continue;
    const extension = extname(file).toLowerCase();
    if (!knownTextNames.has(file.split(sep).at(-1)) && !knownTextExtensions.has(extension)) continue;
    checked += 1;
    const content = readFileSync(file, "utf8");
    if (!content.endsWith("\n") || content.endsWith("\n\n")) {
      errors.push(`文本文件必须以恰好一个换行结束：${repoPath(file)}`);
    }
    const lines = content.replace(/\n$/, "").split("\n");
    lines.forEach((line, index) => {
      if (/[ \t]+$/.test(line)) errors.push(`${repoPath(file)}:${index + 1} 行尾有空白`);
    });
  }
  return checked;
}

checkChinesePaths();
const markdownCount = checkMarkdownLinks();
const pairCount = checkPairs();
const textCount = checkTextFiles();

for (const warning of warnings) console.warn(`警告：${warning}`);
if (errors.length) {
  console.error(`文档校验失败（${errors.length} 项）：`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

console.log(`文档校验通过：${markdownCount} 个 Markdown，${pairCount} 组双语配对，${textCount} 个文本文件。`);
