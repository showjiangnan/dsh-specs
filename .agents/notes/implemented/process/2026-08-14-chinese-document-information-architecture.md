# Agent Note: Chinese semantic documentation information architecture

Status: implemented

English | [中文](2026-08-14-chinese-document-information-architecture.zh.md)

## Problem

The canonical documentation tree mixed system-wide architecture, generated catalogs, subsystem references, tutorials, user guides, internationalization policy, and incident reports under English directory and file names. A first-time maintainer could not infer ownership from the path, product and quality knowledge had no dedicated homes, and secondary-development guidance required reconstructing the system from several unrelated tiers. The requested long-term structure also required every directory below `docs/` and every Markdown semantic basename to use Simplified Chinese.

The repository already enforced sibling English/Chinese pairs, generated English sources, source-linked catalogs, website projection, and hundreds of live inbound references. A naming change therefore had to preserve those contracts rather than create a second documentation system.

## Decision

- **Chinese semantic paths are canonical.** Every directory below `docs/` and every Markdown subject basename contains Simplified Chinese. The `docs/` root, `.md` extension, and `.zh` locale suffix remain infrastructure syntax. A static documentation gate rejects a future English-only directory or Markdown basename.
- **The existing bilingual file contract remains.** `中文语义名.md` contains English and `中文语义名.zh.md` contains Simplified Chinese. The semantic basename identifies the subject; `.zh` identifies the locale. Pair discovery, consistency records, generated-source exemptions, and the website continue to derive the counterpart by adding `.zh`.
- **The tree is organized by ownership.** `产品/`, `架构/`, `前端/`, `后端/`, `质量/`, `开发/`, `使用指南/`, `参考/`, `规划/`, and `维护/` each own one kind of durable knowledge. `docs/文档维护规则.md` defines their exact scope and the one-home-per-fact rule.
- **Root architecture is a gateway.** Root `ARCHITECTURE.md` gives a Chinese first-contact map and links to detailed owners. It does not duplicate the full architecture reference.
- **Plans and decisions remain distinct.** Plans coordinate bounded work under `规划/进行中/` and retain useful outcomes under `规划/已完成/`. Agent Notes remain the source records for rationale and lifecycle; `docs/决策日志.md` and `docs/架构/决策/索引.md` are curated navigation only.
- **Generated ownership is unchanged.** Generated catalogs and regions move under Chinese semantic paths, while their TypeScript generators remain the source of truth. Generator output constants, relative links, tests, type-equivalence manifests, translation metadata, and website source mappings use the new canonical paths.
- **Renames are complete, not redirected.** Live repository references move with the canonical files. The source tree carries no English-named Markdown redirect or duplicate alias under `docs/`; frozen archived Agent Notes remain byte-unchanged and are excluded from evolving outbound-link checks.

## Alternatives considered

- **Keep English paths and add only a Chinese navigation layer** — rejected because paths would continue to hide document ownership, the requested naming invariant would remain unenforced, and two navigation vocabularies would drift.
- **Use locale directories such as `docs/zh/` and `docs/en/`** — rejected because the existing sibling-pair contract, sidecars, generators, merge driver, source-language switchers, and website projection all derive `.zh.md`; a locale-tree migration would replace working bilingual infrastructure without improving subject ownership.
- **Make every canonical document Chinese-only** — rejected because the repository publishes and reviews both languages as equal authorities, and generated English sources are already mechanically tied to code.
- **Leave English redirect files at old paths** — rejected because redirects would violate the all-Chinese Markdown-name invariant, reintroduce duplicate owners, expand translation scope, and let live references avoid migrating.
- **Move decision records into `docs/架构/决策/`** — rejected because Agent Notes already encode lifecycle, classification, format, pairing, archiving, and rationale. A second ADR store would split decision authority.

## Consequences

The documentation tree is readable by subject from its paths, and product, frontend, backend, quality, planning, and reference knowledge have explicit owners. First-time maintainers can start at `ARCHITECTURE.md` or `docs/文档导航.zh.md` and move from product intent to architecture and implementation without treating generated catalogs as tutorials.

Every live reference, generator, manifest, website source mapping, and bilingual consistency record changes as part of the migration. The diff is intentionally broad and mechanical around paths; future content changes are narrower because the new owners are explicit.

Chinese semantic basenames coexist with English canonical content in unsuffixed files. This asymmetry is deliberate compatibility with the established pairing tools and is stated in the maintenance rules so a later maintainer does not “correct” it into a second locale scheme.

Renaming a documentation subject remains a repository-wide change: it updates both language files, the sidecar, generators, website projection, tests, and inbound links. The Chinese-path gate prevents gradual regression, while Markdown-link, translation-pairing, generated-freshness, and website checks prove the surrounding contracts.
