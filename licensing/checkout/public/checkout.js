const byId = id => document.getElementById(id);
let selection;
let demo = false;
let pollTimer;
const SAMPLE = "D7-0000-0000-0000-0000-0000-0001";

async function api(path, body) {
  const response = await fetch(path, body ? {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  } : undefined);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Der Dienst antwortet gerade nicht. Bitte versuche es gleich noch einmal.");
  return data;
}

function message(text, tone = "") {
  byId("status").dataset.tone = tone;
  byId("status").textContent = text;
}

// Kleinbuchstaben, Leerzeichen und fehlende Trennzeichen beim Abtippen ausgleichen.
function cleanIdentifier(value) {
  const text = value.trim().toUpperCase();
  const code = text.replace(/[\s-]/g, "");
  if (/^D7[0-9A-F]{24}$/.test(code)) return `D7-${code.slice(2).match(/.{4}/g).join("-")}`;
  const address = text.replace(/[\s:.-]/g, "");
  if (/^[0-9A-F]{12}$/.test(address)) return address.match(/../g).join(":");
  throw new Error("Bitte prüfe die Eingabe. Eine Geräte-ID beginnt mit D7 und hat danach 24 Zeichen, eine MAC-Adresse hat zwölf.");
}

function date(seconds) {
  return new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" })
    .format(new Date(seconds * 1000));
}

function term(label, value) {
  const title = document.createElement("dt");
  const description = document.createElement("dd");
  title.textContent = label;
  description.textContent = value;
  const row = document.createElement("div");
  row.append(title, description);
  byId("device").append(row);
}

function select(data, preselected = false) {
  selection = data;
  const confirmed = Boolean(preselected && data.selection);
  byId("device-heading").textContent = "Gerät bestätigen";
  byId("device").replaceChildren();
  term("Plattform", data.platform);
  term("Geräte-ID endet auf", data.maskedCode.replace("D7-…-", ""));
  if (data.registeredAt) term("Registriert", date(data.registeredAt));
  if (data.trial?.started !== null && data.trial?.started !== undefined) {
    term("Testzeit gestartet", date(data.trial.started));
    const elapsedDays = Math.floor(data.trial.elapsed / 86400);
    term("Seit Teststart", elapsedDays === 0 ? "Weniger als ein Tag" : `${elapsedDays} ${elapsedDays === 1 ? "Tag" : "Tage"}`);
    term("Testzeit endet", date(data.trial.ends));
    const hours = Math.ceil(data.trial.remaining / 3600);
    const days = Math.ceil(hours / 24);
    term("Restdauer", !hours ? "Abgelaufen" : hours < 24 ? `${hours} Std.` : `${days} ${days === 1 ? "Tag" : "Tage"}`);
  } else {
    term("Testzeit", "Noch nicht gestartet");
  }
  byId("confirm-device").checked = confirmed;
  byId("confirm-device").closest("label").hidden = confirmed || !data.selection;
  byId("pay").hidden = !data.selection;
  byId("pay").disabled = !confirmed;
  byId("selected").hidden = false;
  byId("lookup").hidden = true;
  if (data.existing === "free-platform") message("Dado Player für Windows ist kostenlos. Lade die aktuelle Windows-Version von der Dado-Player-Website.");
  else if (data.existing === "update-app") message("Aktualisiere Dado Player und öffne „Lizenz & Gerät“ auf deinem Gerät. Verwende danach den dort angezeigten Freischaltlink oder QR-Code.");
  else if (data.existing === "paid") message("Dieses Gerät ist bereits freigeschaltet. Rufe die Freischaltung in der App ab.");
  else if (data.existing === "recovery") {
    message("Zu dieser Geräteadresse gibt es bereits eine Bestellung oder Freischaltung.");
    if (!byId("recovery").hidden) byId("recovery").open = true;
  }
  else if (data.existing) message("Für dieses Gerät wird eine vorhandene Zahlung geprüft.");
  (confirmed ? byId("pay") : data.selection ? byId("confirm-device") : byId("reset")).focus();
}

async function action(button, run) {
  button.disabled = true;
  message("");
  try { await run(); }
  catch (error) { message(error.message || "Bitte versuche es erneut.", "bad"); }
  finally { button.disabled = button.id === "pay" && !byId("confirm-device").checked; }
}

const form = byId("lookup");
const recoveryForm = byId("recovery-request");
recoveryForm.addEventListener("submit", event => {
  event.preventDefault();
  void action(recoveryForm.querySelector('button[type="submit"]'), async () => {
    await api("/api/recovery/request", Object.fromEntries(new FormData(recoveryForm)));
    message("Wenn die Angaben zu einem Kauf passen, erhältst du einen Link an deine Kauf-E-Mail.");
  });
});
form.addEventListener("submit", event => {
  event.preventDefault();
  void action(form.querySelector('button[type="submit"]'), async () => {
    const identifier = cleanIdentifier(byId("identifier").value);
    byId("identifier").value = identifier;
    if (demo && identifier !== SAMPLE) throw new Error("Im Testbetrieb lässt sich nur das Beispielgerät prüfen. Der Support schaltet dein Gerät frei.");
    select(await api("/api/device", { identifier }));
  });
});
byId("sample").addEventListener("click", () => {
  byId("identifier").value = SAMPLE;
  form.requestSubmit();
});
byId("reset").addEventListener("click", () => {
  selection = undefined;
  byId("device-heading").textContent = "Gerät auswählen";
  byId("selected").hidden = true;
  byId("lookup").hidden = false;
  message("");
  byId("identifier").focus();
});
byId("confirm-device").addEventListener("change", event => {
  byId("pay").disabled = !event.currentTarget.checked;
});
byId("pay").addEventListener("click", event => {
  void action(event.currentTarget, async () => {
    const data = await api("/api/checkout", { selection: selection.selection, confirmed: byId("confirm-device").checked });
    if (demo) {
      message("Der Beispiel-Checkout war erfolgreich. Im Livebetrieb öffnet sich hier Stripe.", "ok");
      return;
    }
    const destination = new URL(data.url);
    if (destination.origin !== "https://checkout.stripe.com") throw new Error("Checkout weitergeleitet an eine unbekannte Adresse.");
    location.assign(destination.href);
  });
});

async function showOrder(order) {
  const statuses = {
    pending: "Wir warten auf die Zahlungsbestätigung. Du kannst diese Seite offen lassen.",
    paid: "Zahlung bestätigt. Öffne am Gerät „Freischaltung abrufen“.",
    refunded: "Diese Zahlung wurde erstattet.",
    expired: "Dieser Checkout ist abgelaufen.",
    disputed: "Diese Zahlung wird geprüft.",
    revoked: "Die Freischaltung zu dieser Bestellung ist gesperrt.",
  };
  byId("device-heading").textContent = "Bestellstatus";
  byId("lookup").hidden = true;
  const recheck = byId("recheck");
  let until = Date.now() + 120_000;
  async function check() {
    recheck.hidden = true;
    let waiting = true;
    try {
      const data = await api("/api/status", { order });
      const state = statuses[data.state] || "Der Bestellstatus wird geprüft.";
      message(data.state === "paid" ? `${state} Bestellnummer für den Support: ${order}` : state, data.state === "paid" ? "ok" : "");
      waiting = data.state === "pending";
    } catch (error) { message(error.message, "bad"); }
    // Auch nach einem kurzen Verbindungsfehler weiterfragen. Danach entscheidet der Käufer.
    if (waiting && Date.now() < until) pollTimer = setTimeout(check, 5000);
    else recheck.hidden = !waiting;
  }
  recheck.onclick = () => { until = Date.now() + 120_000; void check(); };
  await check();
}
window.addEventListener("pagehide", () => clearTimeout(pollTimer));

try {
  const config = await api("/api/config");
  ({ demo } = config);
  byId("demo").hidden = byId("sample").hidden = !demo;
  byId("recovery").hidden = !config.recoveryReady;
  const fragment = new URLSearchParams(location.hash.slice(1));
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  const pairing = fragment.get("p");
  const deviceCode = fragment.get("device");
  const mac = fragment.get("mac");
  const recovery = fragment.get("restore");
  const order = new URLSearchParams(location.search).get("order");
  if (recovery && config.recoveryReady) {
    byId("device-heading").textContent = "Freischaltung wiederherstellen";
    byId("lookup").hidden = byId("recovery").hidden = true;
    const confirm = byId("recovery-confirm");
    confirm.hidden = false;
    confirm.onclick = () => void action(confirm, async () => {
      await api("/api/recovery/confirm", { token: recovery });
      confirm.hidden = true;
      message("Freischaltung wiederhergestellt. Starte die App neu oder wähle „Freischaltung abrufen“.", "ok");
    });
    confirm.focus();
  }
  else if (order) await showOrder(order);
  else if (pairing) select(await api("/api/pair/resolve", { pairing }), true);
  else if (config.checkoutReady && /^D7(?:-[0-9A-F]{4}){6}$/i.test(deviceCode || "")) {
    byId("identifier").value = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(mac || "") ? mac.toUpperCase() : deviceCode.toUpperCase();
    // The device ID disambiguates addresses shared by more than one device.
    select(await api("/api/device", { identifier: deviceCode }), true);
  }
} catch (error) { message(error.message || "Der Dienst ist vorübergehend nicht erreichbar.", "bad"); }
