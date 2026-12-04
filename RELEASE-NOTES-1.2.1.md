# Asset Inventory 1.2.1: email through Microsoft 365

## New

- **Send email through Microsoft 365 (Microsoft Graph).** Stock alerts and the shipping and recovery reminders can now go out through your Microsoft 365 tenant instead of SMTP.
  - The app signs in as its own app registration, so no user password is stored.
  - It sends from one mailbox you choose, such as a shared `it-alerts@` mailbox.
  - It keeps working where SMTP sign-in is turned off.
  - Setup steps for your Microsoft 365 admin are in the README under Email.
  - SMTP still works; set `MAIL_PROVIDER=smtp`.
- **Settings › Send test email** (admins). Sends a test to your own address and shows Microsoft's or the mail server's error if something is wrong. Common setup mistakes get a plain hint: wrong secret, missing Mail.Send consent, or a sending mailbox that doesn't exist.
- The startup log says which way email is sent and what is missing from `.env`.

## Changed

- The old `POST /api/email` endpoint is removed. It let any signed-in user send any message to anyone, and nothing in the app used it any more. The test button uses a new admin-only endpoint that sends a fixed message to the admin's own address.

## Upgrading

Existing installations keep their `.env`, so nothing changes until you add the Microsoft 365 lines. For the Windows app, `.env` is in `%LOCALAPPDATA%\Asset Inventory`. Restart the app after editing it.

## Not tested here

Sending through a real Microsoft 365 tenant. The sign-in and send calls are tested against a stand-in for Microsoft's servers, so the first real test is **Send test email** on your side.
