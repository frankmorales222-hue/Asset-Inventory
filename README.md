# Asset Inventory (local)

The Asset Inventory app, running on your own PC instead of Base44. It's the same screens and features. Your data is kept in one file on the PC (`data/inventory.db`).

## Start it

You need **Node.js 22.13 or newer** (https://nodejs.org).

- **Windows:** double-click `Start Asset Inventory.cmd`.
- **Mac/Linux:** run `./start.sh`.
- **Or by hand:** `npm run setup` once, then `npm start`.

Open **http://localhost:5180**. The first time, it asks you to create the admin account.

## Bring over your Base44 data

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
- `npm run dev` together with `npm run dev:server`: live-reload front end on :5173, with API calls going to :5180.
- `web/inventory/`: the app UI, unchanged from Base44.
- `web/api.js`: maps its data calls to the local API.
- `server/`: the HTTP API, SQLite storage, sign-in, email and reminders.
