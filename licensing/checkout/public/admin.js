const form = document.getElementById("search");
const orders = document.getElementById("orders");
const status = document.getElementById("status");
const stateNames = {
  pending: "Ausstehend", paid: "Bezahlt", disputed: "Rückbuchung offen",
  refunded: "Erstattet", revoked: "Entzogen", expired: "Abgelaufen",
};
async function post(path, data) {
  const response = await fetch(path, { method: "POST",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error);
  return payload;
}
const money = (amount, currency) => amount == null || !currency ? "–" :
  new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(amount / 100);
const date = value => value ? new Date(value * 1000).toLocaleString("de-DE") : "–";
function line(parent, label, value) {
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  dd.textContent = value;
  parent.append(dt, dd);
}
function row(order) {
  const node = document.createElement("details");
  const title = document.createElement("summary");
  title.textContent = `${order.code} · ${order.manual_hold ? "Manuell gesperrt" : stateNames[order.state]}`;
  const values = document.createElement("dl");
  line(values, "Bestellung", order.id);
  if (order.confirmation_queued_at) {
    line(values, "Kaufbestätigung", order.confirmation_sent_at
      ? new Date(order.confirmation_sent_at * 1000).toLocaleString("de-DE")
      : "Versand ausstehend");
  }
  if (order.purchase_device_code && order.purchase_device_code !== order.code) {
    line(values, "Ursprüngliche Geräte-ID beim Kauf", order.purchase_device_code);
  }
  line(values, "Plattform", order.platform);
  line(values, "Zahlungsreferenz", order.payment_id || order.session_id || "–");
  line(values, "Gezahlt", money(order.paid_amount, order.paid_currency));
  line(values, "Zahlung bestätigt", date(order.confirmed_at));
  line(values, "Gebühr", money(order.fee, order.settlement_currency));
  line(values, "Netto", money(order.net, order.settlement_currency));
  line(values, "Erstattet (Basiswährung)", money(order.refunded_amount, order.currency));
  line(values, "Letzter Lizenzabruf", date(order.last_lease_at));
  line(values, "Zuletzt aktualisiert", date(order.updated_at));
  const action = document.createElement("form");
  const reason = document.createElement("input");
  reason.required = true;
  reason.maxLength = 200;
  const label = document.createElement("label");
  label.textContent = "Grund";
  label.append(reason);
  const button = document.createElement("button");
  button.textContent = order.manual_hold ? "Manuelle Sperre aufheben" : "Lizenz sperren";
  action.append(label, button);
  action.addEventListener("submit", async event => {
    event.preventDefault();
    button.disabled = true;
    try {
      await post("/api/admin/hold", { order: order.id, reason: reason.value, hold: !order.manual_hold });
      await load();
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });
  node.append(title, values, action);
  if (order.state === "paid" && !order.manual_hold && order.payment_id) {
    const transfer = document.createElement("form");
    const target = document.createElement("input");
    target.required = true;
    target.maxLength = 32;
    const targetLabel = document.createElement("label");
    targetLabel.textContent = "Neue D7-Geräte-ID";
    targetLabel.append(target);
    const proof = document.createElement("input");
    proof.required = true;
    proof.maxLength = 131;
    const proofLabel = document.createElement("label");
    proofLabel.textContent = "Geprüfte Stripe-Zahlungsreferenz";
    proofLabel.append(proof);
    const notes = document.createElement("input");
    notes.required = true;
    notes.maxLength = 200;
    const notesLabel = document.createElement("label");
    notesLabel.textContent = "Grund der Wiederherstellung";
    notesLabel.append(notes);
    const move = document.createElement("button");
    move.textContent = "Kauf auf neuer Geräte-ID wiederherstellen";
    transfer.append(targetLabel, proofLabel, notesLabel, move);
    transfer.addEventListener("submit", async event => {
      event.preventDefault();
      if (!window.confirm("Bestehenden Kauf auf die eingegebene Geräte-ID übertragen?")) return;
      move.disabled = true;
      try {
        await post("/api/admin/transfer", { order: order.id, from: order.code,
          to: target.value, payment: proof.value, reason: notes.value });
        form.elements.query.value = order.id;
        await load();
        status.textContent = "Bestehender Kauf wurde wiederhergestellt.";
      } catch (error) { status.textContent = error.message; }
      finally { move.disabled = false; }
    });
    node.append(transfer);
  }
  return node;
}
async function load() {
  try {
    const data = await post("/api/admin/orders", { query: form.elements.query.value });
    orders.replaceChildren(...data.orders.map(row));
    status.textContent = data.orders.length ? "" : "Keine Bestellungen gefunden.";
  } catch (error) { status.textContent = error.message; }
}
form.addEventListener("submit", event => { event.preventDefault(); void load(); });
void load();

document.getElementById("load-withdrawals").addEventListener("click", async event => {
  const button = event.currentTarget;
  const feedback = document.getElementById("withdrawal-status");
  button.disabled = true;
  try {
    const data = await post("/api/admin/withdrawals", {});
    const entries = data.withdrawals.map(withdrawal => {
      const values = document.createElement("dl");
      line(values, "Bestellung", withdrawal.order_id);
      line(values, "Name", withdrawal.name);
      line(values, "E-Mail", withdrawal.email);
      line(values, "Eingang", date(withdrawal.received_at));
      line(values, "Bestellung", stateNames[withdrawal.state] || withdrawal.state);
      line(values, "Bestätigung", withdrawal.receipt_id ? "Zum Versand übergeben" : "Versand ausstehend");
      return values;
    });
    document.getElementById("withdrawals").replaceChildren(...entries);
    feedback.textContent = entries.length ? "" : "Keine Testwiderrufe gefunden.";
  } catch (error) {
    feedback.textContent = error.message;
  } finally { button.disabled = false; }
});
