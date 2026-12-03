# Asset Inventory 1.1.0 — safety and reliability

## Install or update (Windows x64)

Download **Asset.Inventory.Setup.1.1.0.exe** below. Node.js is included; no separate runtime installation is needed. The installer is unsigned, so Windows may show a SmartScreen warning.

**Before updating:** stop Asset Inventory and make a separate copy of `%LOCALAPPDATA%\Asset Inventory\inventory.db` (or your configured `DB_FILE`). Keep this copy until you have verified the update. The installer keeps the separate inventory/settings folder during updates.

## Improvements

- Transactional Excel replacement with a preview and required automatic backup.
- Daily/startup database backups, admin backup status, and a verified restore utility.
- Transactional before/after audit records and append-only API history.
- Version checks prevent stale browser edits from overwriting newer asset changes.
- Per-recipient email retry tracking, server-side stock alerts, and timezone-correct reminders.
- Read-only viewer accounts, login rate limiting, and stronger validation.
- Dependency updates, indexed common database queries, and Excel export corrections.
- Keyboard focus handling for dialogs.

## Verification

- All 18 tests passed on development Node 24 and bundled Node 22.23.5.
- Production frontend build passed; npm audit reported zero vulnerabilities at build time.
- Add → assign → return browser workflow checked with a disposable database.
- Bundled Node archive checked against the publisher's SHA256 checksum.

The installer is **not code-signed**. A complete installer-wizard/upgrade test against an existing real installation has not been performed. Live SMTP-provider testing is also outstanding.

## Scope and remaining work

This is the first safety/security update, not every improvement from the review. Full server-driven search/pagination, all-or-nothing group actions, duplicate-record policies, and broader UI cleanup remain. See `UPDATE-1.1.0.md` in the source for the full list.

Source installs require Node.js 22.16 or newer.
