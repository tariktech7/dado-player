/* Erkennt das Gerät vor dem ersten Bildaufbau. Der Wert bleibt im Browser. */
(() => {
  const agent = navigator.userAgent;
  const device = /Tizen/i.test(agent) ? (Number(agent.match(/Tizen (\d+(?:\.\d+)?)/)?.[1]) < 6.5 ? "tizen5" : "tizen")
    : /Web0S|webOS/i.test(agent) ? "webos"
    : /AFT[A-Z0-9]|Android TV|GoogleTV|BRAVIA/i.test(agent) ? "firetv"
    : /iPhone|iPad/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ? "ios"
    : /Android/i.test(agent) ? "android"
    : /Windows NT/i.test(agent) ? "windows" : "";
  if (device) document.documentElement.dataset.device = device;
})();
