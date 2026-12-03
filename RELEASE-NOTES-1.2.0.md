# Asset Inventory 1.2.0: safer group actions and a data quality page

## New

- **Data quality page** (menu › Records › Data quality). It lists what needs a person's attention, mostly left over from the spreadsheet or the Base44 copy:
  - dates not in YYYY-MM-DD form, such as `8.17.26`, `10-12-2026` or Excel date numbers;
  - malformed emails on devices and people, such as `ashley mancia@…`;
  - tags or serial numbers used by more than one device (placeholders like `N/A` are ignored);
  - devices whose status doesn't match who holds them (Allocated with nobody, In Stock still showing a person).

  Click a device to open and correct it. Dates that can be read with confidence can be fixed in one step, and each device's history records it. Viewers can see the page but not fix anything.

## Fixes

- **Group actions are all-or-nothing.** Before, offboarding someone, assigning several devices, or a bulk move or status change saved one device at a time. A failure halfway (a lost connection, or another person editing one of the devices) left some devices changed and others not. Now the whole group is saved in one database transaction with a version check on every device. If anything fails, nothing changes, and the message names the device that blocked it.
  - This covers: assigning a laptop with its monitors (or several devices at once), return, status changes, editing a tag that monitors link to, shipping and recovery updates, offboarding, bulk move / status / edit, marking deliveries and recoveries, scan receive / return / undo, and scan details.
- **A device's change and its history line are saved together.** Before, the history entry was sent separately after the change and could be lost.

## Under the hood

- **Browser tests.** 14 automated tests drive the real app in a headless browser: first-run setup, add, assign, return, edit, required reasons, offboard, group move, a group move that hits a conflict, data quality, Excel export and re-import, a read-only viewer, and every page in all three designs. They run on GitHub (Windows and Ubuntu) with every change, next to the 28 server tests.
- **The UI code is split by page.** `web/inventory/app.js` went from 1,033 lines to about 630. Each page lives in `web/inventory/pages/`, and shared constants in `shared.js`. The split was done by a script working on the code's syntax tree, so page code is unchanged apart from how it reaches shared state.
- **Stock alerts run only on the server.** An old browser copy of the alert check that was never used is removed.
- New API: `POST /api/batch` applies device updates and history entries in one transaction.

## Upgrading

Nothing to do. There's no data migration; existing inventories open as before. As always, the app takes a backup before any import or replace.

## Still open

- The browser still loads the whole inventory. This is fine at a few thousand devices; server-side search and paging would be needed for much larger inventories.
- No uniqueness rule for tags and serials yet. Duplicates are now listed on the Data quality page so they can be cleaned up first.
- The import preview is still a confirmation dialog, not a row-by-row screen.
- No central log of email deliveries; failures show in the server log and in reminder results.
- Not yet tested: a live SMTP provider, a very large workbook, and upgrading a real Windows installation.
- The Windows installer isn't code-signed, so SmartScreen may warn.
