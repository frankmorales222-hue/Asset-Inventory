# 1.1.0 — safety and reliability

Source and the Windows x64 installer are provided through the v1.1.0 GitHub release.
The installer is unsigned. Building this release did not modify the installed application or its real database.

## Implemented

- Excel preview shows record counts, skipped rows and repeated tags. Replacement is one database transaction, with a required pre-import SQLite-consistent backup. Empty imports are rejected.
- Automatic database backups run on startup and every 24 hours while the server is running. The newest 14 are retained under `backups/` beside the database. Admins can see status and create a backup on the Users page.
- Asset and person API writes create before/after audit records in the same transaction. API history is append-only. Existing descriptive workflow events are retained alongside the database audit records.
- Asset updates require the version returned when reading the record (`_expected_version`); conflicting edits return 409 rather than silently overwriting. Legacy assets start at version zero.
- Browser asset state changes only after a successful save.
- Reminder delivery is persisted per recipient. Failed recipients retry without resending to successful recipients. Concurrent runs in the same process share one operation.
- Reminder scheduling and date calculations use `TZ_REMINDERS` (default America/New_York); default schedule is 08:07 in that timezone. Failed scheduled reminders retry after 15 minutes while the server remains running.
- Stock alerts run on the server every minute when SMTP is configured, even when no browser is open. Successful recipients are tracked individually and failures retry on subsequent checks.
- Read-only viewer accounts are enforced by the API and have disabled editing controls. Existing `user` accounts remain inventory operators.
- Login attempts are limited per source IP (10 unsuccessful attempts per 15 minutes, process-local; forwarded IP headers are intentionally not trusted).
- Record shape/status/email/date validation and explicit filter/pagination validation.
- Indexed SQL pagination for common date-sorted/equality-filtered queries, including asset loads and history.
- Base44 web imports require a trusted HTTPS Base44 destination and a backup. Remote requests have a timeout, reject redirects, and cap pagination. Local entity/user writes share a transaction.
- Excel export includes Disabled assets in management totals and preserves changed monitor serials.
- Dialog keyboard focus is contained and restored after closing.
- Nodemailer upgraded; ExcelJS's Node UUID dependency overridden to a patched compatible release. Lockfile audit passed with zero reported vulnerabilities when tested. ExcelJS's browser distribution is prebundled upstream; this is not a claim that npm audit analyzes that bundle.
- CI configuration tests/builds on Windows and Linux with Node 22 and 24. The hosted CI itself has not been run yet.

## Try safely

1. Install Node.js 22.16 or newer (the development checks used Node 24).
2. From this source folder run `npm ci`, `npm test`, and `npm run build`.
3. For a disposable test copy, set `DB_FILE` to a NEW database path and `PORT` to an unused port before `npm start`. Do not point it at real inventory for the first test.
4. Create a test administrator and exercise import, assign, return, export, viewer permissions and backups.

The installer bundles Node.js 22.23.5, verified against nodejs.org's SHA256 checksums. All 18 automated tests passed on Node 24 and the bundled Node 22 runtime. The browser add/assign/return workflow was checked using a disposable database. The full installer wizard and upgrade of a real installation have not been exercised.

To build on Windows with NSIS and Python/Pillow installed:

```powershell
npm run package:win:powershell -- -Makensis "C:\Program Files (x86)\NSIS\makensis.exe"
```

The PowerShell builder stages a fresh application copy, checks the downloaded runtime, runs both test passes, and creates an installer plus a SHA256 sidecar in `release/`.

## Restore

Backups contain user and session information: protect them like the live database.
Copies on the same disk do not protect against disk failure; maintain an off-machine copy.

The restore utility verifies the backup and refuses to overwrite any existing destination:

```sh
node scripts/restore-backup.js "/path/to/backup.db" "/path/to/NEW-restored.db"
```

Stop the app before switching `DB_FILE` to the restored copy. For an installed Windows app, its `.env` lives in `%LOCALAPPDATA%\Asset Inventory`. Keep the original database until the restored copy has been verified. Test coverage opens generated backups, runs SQLite integrity checks, restores through the utility, and verifies refusal to overwrite an existing destination.

## Still outstanding — not claimed as fixed

> Updated: group actions, the data quality page and the UI module split were done in 1.2.0. See [RELEASE-NOTES-1.2.0.md](RELEASE-NOTES-1.2.0.md) for the current list.

- The UI still loads the complete inventory for client-side dashboards/search/export. Full server-driven search, dashboard aggregates and UI pagination require a coordinated second phase.
- Define a duplicate tag/serial policy with real legacy data before adding uniqueness constraints. Repeated tags are previewed, not silently deleted or blocked.
- Full lifecycle transition rules and relational integrity/migration for parent devices and people. Current schema validation does not invent organizational policy.
- Group assignments and offboarding still consist of multiple per-asset transactions, not one all-or-nothing group action.
- Saved filters, a dedicated data-quality dashboard, navigation cleanup, and a full UI-module refactor.
- A polished import-preview screen with row-by-row validation errors; the current preview uses a confirmation dialog.
- A centralized admin notification-delivery log and enhanced health/backup-failure status. Delivery errors currently appear in stored StockAlert state/server logs and reminder API results.
- Live SMTP-provider testing, load testing with a representative large workbook, multi-process locking and crash-safe email delivery. Successful SMTP acceptance followed by a crash before persistence can still produce a duplicate retry.
- HTTPS termination/certificates must be configured for the actual deployment. The app warns on non-loopback HTTP rather than breaking existing LAN installations.
- Windows installer signing and upgrade testing against a copy of actual inventory.

Do not treat this update as a full penetration test or production-readiness certification.
