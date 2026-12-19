const express = require("express");
const webpush = require("web-push");
const Database = require("better-sqlite3");
const crypto = require("crypto");
const path = require("path");

const required = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing environment variable: ${key}`);
    process.exit(1);
  }
}

webpush.setVapidDetails(
  process.env.VAPID_SUBJECT,
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

const app = express();
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

const db = new Database(process.env.DB_PATH || path.join(__dirname, "data.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    pair_code TEXT NOT NULL,
    user_id TEXT NOT NULL,
    display_name TEXT NOT NULL,
    subscription TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
`);

const upsertDevice = db.prepare(`
  INSERT INTO devices (id, pair_code, user_id, display_name, subscription, updated_at)
  VALUES (@id, @pair_code, @user_id, @display_name, @subscription, @updated_at)
  ON CONFLICT(id) DO UPDATE SET
    pair_code=excluded.pair_code,
    user_id=excluded.user_id,
    display_name=excluded.display_name,
    subscription=excluded.subscription,
    updated_at=excluded.updated_at
`);
const getDevices = db.prepare("SELECT * FROM devices WHERE pair_code = ? AND user_id != ?");
const getOwn = db.prepare("SELECT id FROM devices WHERE pair_code = ? AND user_id = ? LIMIT 1");
const deleteDevice = db.prepare("DELETE FROM devices WHERE id = ?");

const sendTimes = new Map();
function rateLimited(userId) {
  const now = Date.now();
  const recent = (sendTimes.get(userId) || []).filter(t => now - t < 60000);
  if (recent.length >= 10) return true;
  recent.push(now);
  sendTimes.set(userId, recent);
  return false;
}

function validText(value, max) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

app.get("/api/config", (_req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

app.post("/api/register", (req, res) => {
  const { pairCode, userId, displayName, subscription } = req.body || {};
  if (!validText(pairCode, 100) || !validText(userId, 100) ||
      !validText(displayName, 40) || !subscription ||
      !subscription.endpoint || !subscription.keys) {
    return res.status(400).json({ error: "Please complete the setup fields." });
  }

  const id = crypto.createHash("sha256")
    .update(pairCode + "|" + userId + "|" + subscription.endpoint)
    .digest("hex");

  upsertDevice.run({
    id,
    pair_code: pairCode.trim(),
    user_id: userId,
    display_name: displayName.trim(),
    subscription: JSON.stringify(subscription),
    updated_at: Date.now()
  });

  res.json({ ok: true });
});

app.post("/api/send", async (req, res) => {
  const { pairCode, userId } = req.body || {};
  if (!validText(pairCode, 100) || !validText(userId, 100)) {
    return res.status(400).json({ error: "Missing setup information." });
  }
  if (rateLimited(userId)) {
    return res.status(429).json({ error: "Tiny cooldown: try again in a minute." });
  }
  if (!getOwn.get(pairCode.trim(), userId)) {
    return res.status(403).json({ error: "This device isn't paired yet. Finish setup first." });
  }

  const targets = getDevices.all(pairCode.trim(), userId);
  if (!targets.length) {
    return res.status(404).json({ error: "Your friend hasn't connected their phone yet." });
  }

  const payload = JSON.stringify({
    title: "Your favourite menace ♡",
    body: "COME ENTERTAIN ME BITCH",
    url: "/"
  });

  let delivered = 0;
  for (const target of targets) {
    try {
      await webpush.sendNotification(JSON.parse(target.subscription), payload);
      delivered++;
    } catch (err) {
      if (err.statusCode === 404 || err.statusCode === 410) deleteDevice.run(target.id);
      else console.error("Push send failed:", err.message);
    }
  }

  if (!delivered) return res.status(502).json({ error: "Couldn't deliver the notification. Try again later." });
  res.json({ ok: true, delivered });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Miss You Button running on port ${port}`));
