/* Leitet Adressen ohne Sprachkürzel auf die gespeicherte oder die Browsersprache weiter. */
(() => {
  const {lang, dataset} = document.documentElement;
  if (!dataset.route) return;
  const supported = ["de", "en", "tr", "es", "ru", "fr", "it", "pt"];
  let saved;
  try { saved = localStorage.getItem("dado.website.language"); } catch { /* privates Fenster */ }
  const browser = (navigator.languages || [navigator.language]).map(value => value.slice(0, 2).toLowerCase());
  const target = [saved, ...browser].find(value => supported.includes(value)) || "en";
  if (target !== lang) location.replace(`/${target}${dataset.route}${location.search}${location.hash}`);
})();
