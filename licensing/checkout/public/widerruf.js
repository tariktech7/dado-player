const form = document.getElementById("withdraw-form");
const status = document.getElementById("status");
const info = document.getElementById("withdraw-info");
let live = false;

try {
  const response = await fetch("/api/config");
  if (!response.ok) throw Error();
  const config = await response.json();
  live = config.live === true;
  if (config.withdrawalReady) {
    info.textContent = live
      ? "Gib die Angaben deiner Bestellung ein. Wir bestätigen den Eingang per E-Mail."
      : "Gib die Angaben deiner Testbestellung ein. Wir bestätigen den Eingang per E-Mail.";
    form.hidden = false;
  }
} catch {
  status.textContent = "Das Formular konnte nicht geladen werden.";
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  status.textContent = "";
  try {
    const response = await fetch("/api/withdrawal", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({...Object.fromEntries(new FormData(form)), confirmed: true}),
    });
    const result = await response.json();
    if (!response.ok) throw Error(result.error);
    if (result.emailSent) {
      form.hidden = true;
      form.reset();
      status.textContent = `${live ? "Dein Widerruf" : "Dein Testwiderruf"} ist eingegangen. Die Eingangsbestätigung wurde zum E-Mail-Versand übergeben.`;
    } else {
      button.textContent = "Bestätigung erneut anfordern";
      status.textContent = `${live ? "Dein Widerruf" : "Dein Testwiderruf"} ist erfasst. Der E-Mail-Versand konnte noch nicht bestätigt werden. Du kannst dieselben Angaben erneut absenden.`;
    }
  } catch (error) {
    status.textContent = error.message || "Die Anfrage konnte nicht abgeschlossen werden.";
  } finally {
    button.disabled = false;
  }
});
