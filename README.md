# Asset Inventory (local)

**Version 1.2.0:** group actions are all-or-nothing, and a new Data quality page. See [RELEASE-NOTES-1.2.0.md](RELEASE-NOTES-1.2.0.md) for what changed and what is still open.

**Windows installer (64-bit):** [AssetInventorySetup-1.1.1.exe](https://github.com/frankmorales222-hue/Asset-Inventory/raw/main/downloads/AssetInventorySetup-1.1.1.exe) (open while signed in to GitHub; SHA256 in [downloads/AssetInventorySetup-1.1.1.exe.sha256](downloads/AssetInventorySetup-1.1.1.exe.sha256)). Earlier versions are on the [releases page](https://github.com/frankmorales222-hue/Asset-Inventory/releases). This installer is unsigned; Windows may show a SmartScreen warning. Back up your existing inventory before updating.

The Asset Inventory app, running on your own PC instead of Base44. It's the same screens and features. Your data is kept in one file on the PC (`data/inventory.db`).

## Install on Windows (easiest)

1. Run **`AssetInventorySetup-1.1.1.exe`** (link at the top of this page). It installs everything it needs (Node.js is included) and doesn't ask for admin rights. If Windows shows "Windows protected your PC", verify that you downloaded it from this repository's release page; the warning appears because the installer isn't code-signed.
2. Open **Asset Inventory** from the Start menu or the desktop. It runs in the background and opens in your browser at http://localhost:5180.
3. The first time, create your admin account. Then go to **Users › Copy from Base44** to bring your data over.

Where things are:
- **Program:** `%LOCALAPPDATA%\Programs\Asset Inventory`
- **Your data, settings (`.env`) and log:** `%LOCALAPPDATA%\Asset Inventory`. Start menu › Asset Inventory › *Asset Inventory data and settings* opens this folder. Updating or uninstalling keeps it, unless you choose to delete it when uninstalling.
- **Stop the app:** Start menu › Asset Inventory › *Stop Asset Inventory*.

To update, run a newer installer. Your data stays.

## Run from the source folder

You need **Node.js 22.16 or newer** (https://nodejs.org).

- **Windows:** double-click `Start Asset Inventory.cmd`.
- **Mac/Linux:** run `./start.sh`.
- **Or by hand:** `npm run setup` once, then `npm start`.

Open **http://localhost:5180**. The first time, it asks you to create the admin account.

## Run it in Docker (for testing or a server)

You need Docker Desktop on Windows/Mac, or Docker Engine on Linux. In this folder, run:

```
docker compose up -d --build
```

Open **http://localhost:5180** and create the admin account.

- Data is kept in the Docker volume `inventory-data`. It survives `docker compose down`, restarts and rebuilds. Only `docker compose down -v` deletes it.
- Email and other settings: copy `.env.example` to `.env`, then uncomment the `env_file` lines in `docker-compose.yml`.
- Logs: `docker compose logs -f`
- Stop: `docker compose down`
- Reset a password: `docker exec asset-inventory node scripts/reset-password.js you@company.com NewPassword123`
- Back up the data: `docker cp asset-inventory:/data/inventory.db ./inventory-backup.db`

## Bring over your Base44 data

The easiest way is in the app: **Users › Copy from Base44**. Follow the three steps on that card.

From the command line instead:

1. Open the app on Base44 while signed in. Press **F12**, open **Console**, and run:
   `localStorage.getItem("base44_access_token")`
   Copy the value without the quotes.
2. In this folder, run:
   ```
   npm run import-base44 -- --token PASTE_TOKEN_HERE
   ```
   Add `--users` to also create a local sign-in for each Base44 user. Their temporary passwords are printed on screen.
   If Base44 rejects the address, add `--base https://<your-app>.base44.app`.

Running the import again updates the records already copied and adds new ones.

**Another way:** in the Base44 app, go to **Export to Excel**. Then in this app, go to **Settings › Import from Excel**. This moves devices and people, but not history or settings.

## Users

Under **Users** (bottom of the side menu), admins can add people, set their role, reset their password, or remove them. Everyone can change their own password from **Password**.

If you're locked out: `npm run reset-password -- you@company.com NewPassword123`

## Share it with your team (optional)

1. Copy `.env.example` to `.env`.
2. Set `HOST=0.0.0.0` and `PUBLIC_URL=http://YOUR-PC-NAME:5180`.
3. Restart the app. Other PCs on the network can then open that address. You may have to allow port 5180 in Windows Firewall.

## Email (optional)

Fill in the `SMTP_*` lines in `.env` (Office 365, Gmail, or your mail relay). Email turns on:

- Low-stock alerts, the same as in Base44.
- The daily reminders for shipments arriving tomorrow and late recoveries, sent at 08:07.

Without email, everything else still works.

## Backups

Everything is in `data/inventory.db`. Copy that file while the app is stopped to back it up. Use **Export to Excel** for a readable copy.

## Differences from Base44

- **Ask a question (Help):** answers come from the built-in guide; there's no AI.
- **Sign-in:** local email and password instead of Base44 accounts.

## For developers

- `npm test`: server tests.
- `npm run build && npm run test:e2e`: browser tests. They start the real server on a temporary data folder and drive the built app in headless Chromium (Playwright). Both suites run on GitHub for every push, on Windows and Ubuntu.
- `npm run package:win`: builds `release/Asset Inventory Setup <version>.exe`. It needs NSIS (`makensis`), Python with Pillow, and internet access to download Node.js for Windows, which is checked against nodejs.org's published checksums. The installer is defined in `installer/`.
- `npm run dev` together with `npm run dev:server`: live-reload front end on :5173, with API calls going to :5180.
- `web/inventory/`: the app UI. `app.js` holds state, loading, device actions and event wiring; each page's HTML is in `pages/`; constants and helpers are in `shared.js`. Group changes go through `commit()`, which saves every device and history entry together via `POST /api/batch`.
- `web/api.js`: maps its data calls to the local API.
- `server/`: the HTTP API, SQLite storage, sign-in, email and reminders.
