const express = require("express");
const webpush = require("web-push");
const { Pool } = require("pg");
const crypto = require("crypto");
const path = require("path");

const required = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT", "DATABASE_URL"];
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

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
  max: 5
});

const app = express();
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

async function initializeDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      pair_code TEXT NOT NULL,
      user_id TEXT NOT NULL,
      display_name TEXT NOT NULL,
      subscription JSONB NOT NULL,
      updated_at BIGINT NOT NULL
    )
  `);
}
const ready = initializeDatabase();

function validText(value, max) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;
}

app.get("/api/config", (_req, res) => {
  res.json({ publicKey: process.env.VAPID_PUBLIC_KEY });
});

app.post("/api/register", async (req, res) => {
  try {
    await ready;
    const { pairCode, userId, displayName, subscription } = req.body || {};
    if (!validText(pairCode, 100) || !validText(userId, 100) ||
        !validText(displayName, 40) || !subscription ||
        !subscription.endpoint || !subscription.keys) {
      return res.status(400).json({ error: "Please complete the setup fields." });
    }

    const id = crypto.createHash("sha256")
      .update(pairCode + "|" + userId + "|" + subscription.endpoint)
      .digest("hex");

    await pool.query(`
      INSERT INTO devices (id, pair_code, user_id, display_name, subscription, updated_at)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6)
      ON CONFLICT (id) DO UPDATE SET
        pair_code = EXCLUDED.pair_code,
        user_id = EXCLUDED.user_id,
        display_name = EXCLUDED.display_name,
        subscription = EXCLUDED.subscription,
        updated_at = EXCLUDED.updated_at
    `, [id, pairCode.trim(), userId, displayName.trim(), JSON.stringify(subscription), Date.now()]);

    res.json({ ok: true });
  } catch (err) {
    console.error("Registration failed:", err.message);
    res.status(500).json({ error: "Couldn't save this phone. Please try again." });
  }
});

app.post("/api/logout", async (req, res) => {
  try {
    await ready;
    const { pairCode, userId, endpoint } = req.body || {};
    if (!validText(pairCode, 100) || !validText(userId, 100) || !validText(endpoint, 4000)) {
      return res.status(400).json({ error: "Missing logout information." });
    }
    await pool.query(
      "DELETE FROM devices WHERE pair_code = $1 AND user_id = $2 AND subscription->>'endpoint' = $3",
      [pairCode.trim(), userId, endpoint]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("Logout failed:", err.message);
    res.status(500).json({ error: "Couldn't fully log out. Please try again." });
  }
});

app.post("/api/send", async (req, res) => {
  try {
    await ready;
    const { pairCode, userId, message, emergency } = req.body || {};
    if (!validText(pairCode, 100) || !validText(userId, 100)) {
      return res.status(400).json({ error: "Missing setup information." });
    }
    const own = await pool.query(
      "SELECT id FROM devices WHERE pair_code = $1 AND user_id = $2 LIMIT 1",
      [pairCode.trim(), userId]
    );
    if (!own.rowCount) {
      return res.status(403).json({ error: "This device isn't paired yet. Finish setup first." });
    }

    const targets = await pool.query(
      "SELECT id, subscription FROM devices WHERE pair_code = $1 AND user_id != $2",
      [pairCode.trim(), userId]
    );
    if (!targets.rowCount) {
      return res.status(404).json({ error: "Your friend hasn't connected their phone yet." });
    }

    const notificationMessage = emergency
      ? "This is urgent. Please contact me as soon as possible."
      : (typeof message === "string" && message.trim()
          ? message.trim().slice(0, 180)
          : "COME ENTERTAIN ME BITCH");
    const payload = JSON.stringify({
      title: emergency ? "🚨 EMERGENCY ALERT" : "Your favourite menace ♡",
      body: notificationMessage,
      url: "/"
    });

    let delivered = 0;
    for (const target of targets.rows) {
      try {
        await webpush.sendNotification(target.subscription, payload);
        delivered++;
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) {
          await pool.query("DELETE FROM devices WHERE id = $1", [target.id]);
        } else {
          console.error("Push send failed:", err.message);
        }
      }
    }

    if (!delivered) {
      return res.status(502).json({ error: "Couldn't deliver the notification. Try again later." });
    }
    res.json({ ok: true, delivered });
  } catch (err) {
    console.error("Send failed:", err.message);
    res.status(500).json({ error: "The notification server had a problem. Try again." });
  }
});

const port = process.env.PORT || 3000;
ready.then(() => app.listen(port, () => console.log(`Miss You Button running on port ${port}`)))
  .catch(err => {
    console.error("Database initialization failed:", err);
    process.exit(1);
  });
