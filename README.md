# Miss You Button ♡

A two-person iPhone-friendly web app. Each person installs it on their Home Screen, connects using the same private shared code, and taps the button to send the other person a push notification.

## Important iPhone requirement
Web push on iPhone/iPad requires iOS/iPadOS 16.4 or later, the site added to the Home Screen, and notification permission granted from the installed web app. The site must be served over HTTPS.

## 1. Create VAPID keys
On a computer with Node.js installed:
```bash
npm install
npx web-push generate-vapid-keys
```
Keep the private key secret. You'll get a public and private key.

## 2. Run locally (for development)
Set environment variables:
```bash
export VAPID_PUBLIC_KEY="YOUR_PUBLIC_KEY"
export VAPID_PRIVATE_KEY="YOUR_PRIVATE_KEY"
export VAPID_SUBJECT="mailto:you@example.com"
npm start
```
Localhost is fine for desktop testing, but iPhones need a publicly hosted HTTPS address.

## 3. Deploy
Deploy this folder to a Node.js host that supports HTTPS and persistent disk storage (for example, Render with a persistent disk). Set the three VAPID environment variables in the host dashboard. Set `DB_PATH` to a path on the persistent disk, such as `/var/data/data.sqlite`, and mount the disk at `/var/data`.

Do not use an ephemeral filesystem for the SQLite database: subscriptions would be lost on restart/redeploy.

## 4. Pair the iPhones
1. Open the deployed HTTPS URL in Safari on each iPhone.
2. Tap Share → Add to Home Screen.
3. Open the new Home Screen icon (not the Safari tab).
4. Both people enter their own display name and the exact same private shared code. Use a long, hard-to-guess phrase and share it privately.
5. Tap Connect this iPhone and allow notifications.
6. Once both phones are connected, either person can press the big button.

## Notes
- The notification body is currently `COME ENTERTAIN ME BITCH`.
- The server sends to every registered device in the same pair except the device that pressed the button.
- A basic per-user send limit is included.
- This starter project stores the shared code with device records in SQLite. Treat it like a private invite code; do not publish it.
- This is a starter project, not a managed hosted service. You will need to configure hosting and VAPID keys before push notifications can work.
