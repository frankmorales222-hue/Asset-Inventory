# Asset Inventory 1.1.1: works with your existing data

1.1.0 added stricter data checks that rejected values already in the inventory, such as dates like `8.17.26` and emails like `n\a`. With 1.1.0:

- **Users › Copy from Base44** failed completely.
- **Settings › Import from Excel** failed for the real workbook.
- Editing a device that had such a value failed, even when only its notes were changed.

1.1.1 fixes this without loosening checks on new input.

## Fixes

- **Imports accept existing data.**
  - Dates that can be read are converted to YYYY-MM-DD. For example, `8.17.26` becomes `2026-08-17` and `10-12-2026`` becomes `2026-10-12`. Month-first (US) is assumed unless the first number can't be a month.
  - Anything that can't be read, such as `Replacement` or `n\a`, is kept exactly as written.
  - After each import, a summary lists what was converted, what was kept, and examples to fix later.
- **Editing works on any device.** Only the fields a save changes are checked. An old value elsewhere on the record no longer blocks the save.
- **New input is still checked.** A typed date like `8/31/26` is saved as `2026-08-31`. Impossible dates, unreadable dates and malformed emails are still rejected.
- **The activity feed no longer shows each change twice.**
  - The audit records added in 1.1.0 are still written to the database, now marked `audit: true`.
  - They are hidden from the activity feed and device history, which already show a plain description of each change.
  - The feed query still uses the fast indexed path.
- **One person's wrong passwords no longer lock everyone out.**
  - Failed sign-ins are limited per account: 10 per 15 minutes.
  - There is also a looser limit per network address: 100 per 15 minutes.
  - Before, the only limit was 10 per network address. Under Docker or behind a reverse proxy, where all users share one address, that could block everyone.
- `tag: null`, which occurs in the Base44 data, is accepted.

## Verification

- 24 automated tests pass. Six new tests use real values from the Base44 inventory, covering Base44 copy, Excel replacement, editing, the activity query and the sign-in limits.
- In a browser, devices stored with `since: "8.17.26"`, `since: "Replacement"` and `person_email: "n\a"` were edited through the app's Edit form and saved. The activity feed showed one entry per edit.
- Not tested here: a Copy from Base44 against the live Base44 service (only a stand-in server was used), and an upgrade over a real installation.

## Before updating

As with 1.1.0: stop Asset Inventory and copy `%LOCALAPPDATA%\Asset Inventory\inventory.db` somewhere safe first.
