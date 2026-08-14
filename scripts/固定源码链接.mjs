#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(readFileSync(resolve(repositoryRoot, "source-lock.json"), "utf8"));
const args = process.argv.slice(2);
const sourceFlag = args.indexOf("--source");
const sourceRoot = sourceFlag >= 0 && args[sourceFlag + 1] ? resolve(args[sourceFlag + 1]) : null;
const write = args.includes("--write");

if (!sourceRoot) {
  console.error("用法：node scripts/固定源码链接.mjs --source <上游检出目录> [--write]");
  process.exit(2);
}

if (!existsSync(resolve(sourceRoot, ".git")) && !existsSync(resolve(sourceRoot, "package.json"))) {
  console.error(`上游目录不存在或不像源码 checkout：${sourceRoot}`);
  process.exit(2);
}

let sourceCommit;
try {
  sourceCommit = execFileSync("git", ["-C", sourceRoot, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
} catch {
  console.error(`无法读取上游 commit：${sourceRoot}`);
  process.exit(2);
}

if (sourceCommit !== lock.documentationCommit) {
  console.error(`source-lock.json 记录的文档整理提交是 ${lock.documentationCommit}，但来源 checkout 是 ${sourceCommit}`);
  process.exit(2);
}

function walk(directory) {
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = resolve(directory, entry.name);
    if (entry.isDirectory()) return walk(absolute);
    return entry.isFile() && entry.name.endsWith(".md") ? [absolute] : [];
  });
}

function repoPath(absolute, root = repositoryRoot) {
  return relative(root, absolute).split(sep).join("/");
}

function splitTarget(raw) {
  const wrapped = raw.startsWith("<") && raw.endsWith(">");
  const value = wrapped ? raw.slice(1, -1) : raw;
  const hashAt = value.indexOf("#");
  const queryAt = value.indexOf("?");
  const cutCandidates = [hashAt, queryAt].filter((position) => position >= 0);
  const cut = cutCandidates.length ? Math.min(...cutCandidates) : value.length;
  return { path: value.slice(0, cut), suffix: value.slice(cut), wrapped };
}

function isRemoteOrAbsolute(target) {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(target);
}

function isMirroredTarget(targetAbsolute) {
  if (!existsSync(targetAbsolute)) return false;
  const targetPath = repoPath(targetAbsolute);
  if (targetPath === "ARCHITECTURE.md" || targetPath === "LICENSE") return true;
  if (targetPath.startsWith("docs/")) return true;
  if (targetPath.startsWith(".agents/notes/")) return true;
  return false;
}

function githubTarget(sourceAbsolute, suffix) {
  const sourcePath = repoPath(sourceAbsolute, sourceRoot);
  const objectKind = statSync(sourceAbsolute).isDirectory() ? "tree" : "blob";
  const encodedPath = sourcePath.split("/").map(encodeURIComponent).join("/");
  return `${lock.upstream}/${objectKind}/${lock.upstreamCommit}/${encodedPath}${suffix}`;
}

function rewriteToken(raw, targetFile, sourceFile) {
  const { path: linkPath, suffix, wrapped } = splitTarget(raw);
  if (!linkPath || isRemoteOrAbsolute(linkPath)) return raw;

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(linkPath);
  } catch {
    decodedPath = linkPath;
  }

  const targetAbsolute = resolve(dirname(targetFile), decodedPath);
  const sourceAbsolute = resolve(dirname(sourceFile), decodedPath);
  if (!existsSync(sourceAbsolute) || isMirroredTarget(targetAbsolute)) return raw;

  const replacement = githubTarget(sourceAbsolute, suffix);
  return wrapped ? `<${replacement}>` : replacement;
}

function rewriteMarkdown(content, targetFile, sourceFile) {
  let changed = content.replace(/(!?\[[^\]\n]*\]\()(<[^>\n]+>|[^)\s\n]+)([^)\n]*\))/g, (match, prefix, target, suffix) => {
    return `${prefix}${rewriteToken(target, targetFile, sourceFile)}${suffix}`;
  });

  changed = changed.replace(/^(\s*\[[^\]\n]+\]:\s*)(<[^>\n]+>|\S+)/gm, (match, prefix, target) => {
    return `${prefix}${rewriteToken(target, targetFile, sourceFile)}`;
  });

  changed = changed.replace(/(\b(?:href|src)=["'])([^"']+)(["'])/gi, (match, prefix, target, suffix) => {
    return `${prefix}${rewriteToken(target, targetFile, sourceFile)}${suffix}`;
  });
  return changed;
}

const candidates = [
  ...walk(resolve(repositoryRoot, "docs")),
  ...walk(resolve(repositoryRoot, ".agents", "notes")),
  resolve(repositoryRoot, "ARCHITECTURE.md"),
].filter((file) => existsSync(file) && lstatSync(file).isFile());

const pending = [];
for (const targetFile of candidates) {
  const relativePath = repoPath(targetFile);
  const sourceFile = resolve(sourceRoot, relativePath);
  if (!existsSync(sourceFile)) continue;

  const original = readFileSync(targetFile, "utf8");
  const rewritten = rewriteMarkdown(original, targetFile, sourceFile);
  if (rewritten === original) continue;

  const count = [...original.matchAll(/(?:\]\(|^\s*\[[^\]]+\]:\s*)(?:<[^>]+>|\S+)/gm)].length;
  pending.push({ file: targetFile, relativePath, rewritten, count });
}

if (!pending.length) {
  console.log(`源码证据链接已固定到公开上游 ${lock.upstreamCommit}。`);
  process.exit(0);
}

for (const item of pending) {
  console.log(`${write ? "更新" : "待更新"}：${item.relativePath}`);
  if (write) writeFileSync(item.file, item.rewritten);
}

if (!write) {
  console.error(`发现 ${pending.length} 个文件需要固定链接；确认来源后加 --write。`);
  process.exit(1);
}

console.log(`已在 ${pending.length} 个文件中固定上游源码链接。`);
