# Changelog

All notable changes to Jeeker. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Newest first.
Group entries as Added / Changed / Fixed / Removed / Noted and name the files.

## [Unreleased]

### Added
- `RELEASES.md`, `VERSION`, `.github/workflows/tag-release.yml`: every push to `main` creates a `vX.Y.Z` tag, and the workflow fails without a version bump and a release-notes entry (plain-language and technical parts).
- `scripts/test-git-hooks.sh` and `pnpm test:git-hooks`: prove the hooks block protected branches.
- `.githooks/pre-commit`, `.githooks/pre-push`: block commits and pushes to `main` and `develop`. Installed by the `prepare` script in `package.json`.
- `.claude/skills/document-maintainer/SKILL.md`: checklist that keeps docs in sync before each commit.
- `CHANGELOG.md` and `docs/business-decisions.md`.

### Changed
- Branch model is now `develop` -> `staging` -> `main` (production). Hooks block commits and pushes on `main`, `master`, `staging` and `develop`. Hotfix-to-main exception removed. See `AGENTS.md`, `CLAUDE.md`.
- `AGENTS.md`, `CLAUDE.md`: git workflow now matches lifeguard-app (issue, Backlog, issue branch from `develop`, PR into `develop`, hand-close on merge).
- `.gitignore`: `graphify-out/` is ignored.

## 2026-11 — Project foundation

### Added
- Monorepo scaffold, agent rules, local database setup, product docs and Claude Code config. See `git log` for the commits.
