const $ = (id) => document.getElementById(id);
const sendButton = $("sendButton");
const connectButton = $("connectButton");
const statusEl = $("status");

const saved = {
  userId: localStorage.getItem("missyou_user_id") || crypto.randomUUID(),
  pairCode: localStorage.getItem("missyou_pair_code") || "",
  displayName: localStorage.getItem("missyou_name") || ""
};
localStorage.setItem("missyou_user_id", saved.userId);
$("pairCode").value = saved.pairCode;
$("displayName").value = saved.displayName;

function status(message) { statusEl.textContent = message; }

function isIOS() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

async function connect() {
  const displayName = $("displayName").value.trim();
  const pairCode = $("pairCode").value.trim();

  if (!displayName || !pairCode) {
    status("Add your name and shared secret code first ♡");
    return;
  }
  if (pairCode.length < 12) {
    status("Make your shared code at least 12 characters, please.");
    return;
  }
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    status("This browser doesn't support web push notifications.");
    return;
  }
  if (isIOS() && !window.matchMedia("(display-mode: standalone)").matches && !navigator.standalone) {
    status("On iPhone: first tap Share → Add to Home Screen, open that new icon, then connect.");
    return;
  }

  connectButton.disabled = true;
  status("Connecting your tiny hotline…");
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in iPhone Settings.");
    const registration = await navigator.serviceWorker.register("/sw.js");
    await navigator.serviceWorker.ready;

    const configRes = await fetch("/api/config");
    if (!configRes.ok) throw new Error("Couldn't load notification settings.");
    const { publicKey } = await configRes.json();

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
    }

    const response = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pairCode, userId: saved.userId, displayName, subscription
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Couldn't connect.");
    localStorage.setItem("missyou_pair_code", pairCode);
    localStorage.setItem("missyou_name", displayName);
    saved.pairCode = pairCode;
    saved.displayName = displayName;
    sendButton.disabled = false;
    status("You're connected! Now go bully your friend affectionately ♡");
  } catch (error) {
    status(error.message || "Something went wrong. Try again.");
  } finally {
    connectButton.disabled = false;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(char => char.charCodeAt(0)));
}

async function sendPing() {
  sendButton.disabled = true;
  status("Launching the friendship emergency…");
  try {
    const response = await fetch("/api/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pairCode: saved.pairCode, userId: saved.userId })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Couldn't send it.");
    status("MESSAGE SENT. Your friend has been summoned. 😌");
  } catch (error) {
    status(error.message || "Couldn't send the notification.");
  } finally {
    sendButton.disabled = false;
  }
}

connectButton.addEventListener("click", connect);
sendButton.addEventListener("click", sendPing);
if (saved.pairCode && saved.displayName) {
  status("Saved details found. Tap Connect this iPhone to refresh notifications.");
}
