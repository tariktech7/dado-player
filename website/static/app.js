/* Dado Player · Website. Alles funktioniert auch ohne dieses Skript, es ergänzt nur Komfort. */
(() => {
  const html = document.documentElement;
  const $ = id => document.getElementById(id);

  /* Navigation */
  const toggle = $("navToggle"), nav = $("nav");
  const setNav = open => {
    toggle.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("open", open);
  };
  toggle?.addEventListener("click", () => setNav(toggle.getAttribute("aria-expanded") !== "true"));
  nav?.addEventListener("click", event => { if (event.target.closest("a")) setNav(false); });
  const menu = $("language");
  document.addEventListener("click", event => { if (menu?.open && !menu.contains(event.target)) menu.open = false; });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (menu?.open) { menu.open = false; menu.querySelector("summary").focus(); }
    else if (toggle?.getAttribute("aria-expanded") === "true") { setNav(false); toggle.focus(); }
  });
  menu?.addEventListener("click", event => {
    const link = event.target.closest("a[data-lang]");
    if (!link) return;
    try { localStorage.setItem("dado.website.language", link.dataset.lang); } catch { /* privates Fenster */ }
    link.hash = location.hash;
  });

  /* Fernseher auf der Startseite: Tabs mit Pfeiltasten, wie mit der Fernbedienung */
  const tabs = [...document.querySelectorAll("[role=tab]")];
  const choose = (tab, focus) => {
    for (const item of tabs) {
      const on = item === tab;
      item.setAttribute("aria-selected", String(on));
      item.tabIndex = on ? 0 : -1;
      $(item.getAttribute("aria-controls")).hidden = !on;
    }
    if (focus) tab.focus();
  };
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => choose(tab));
    tab.addEventListener("keydown", event => {
      const next = {ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1}[event.key];
      if (next === undefined) return;
      event.preventDefault();
      choose(tabs[(next + tabs.length) % tabs.length], true);
    });
  });

  /* Passendes Paket erkennen. Der Wert bleibt im Browser. */
  const agent = navigator.userAgent;
  const device = /Tizen/i.test(agent) ? (Number(agent.match(/Tizen (\d+(?:\.\d+)?)/)?.[1]) < 6.5 ? "tizen5" : "tizen")
    : /Web0S|webOS/i.test(agent) ? "webos"
    : /AFT[A-Z0-9]|Android TV|GoogleTV|BRAVIA/i.test(agent) ? "firetv"
    : /iPhone|iPad/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ? "ios"
    : /Android/i.test(agent) ? "android"
    : /Windows NT/i.test(agent) ? "windows" : "";
  const mainButton = $("mainDownload");
  if (mainButton && device) {
    mainButton.firstElementChild.textContent = mainButton.dataset.label.replace("{x}", mainButton.dataset[device]);
    const storeHref = mainButton.dataset[`${device}Href`];
    if (storeHref) {
      mainButton.href = storeHref;
      mainButton.setAttribute("rel", "noopener");
    } else {
      mainButton.hash = device;
    }
  }
  const own = $("downloads") && device && $(device);
  if (own) {
    own.classList.add("own");
    own.querySelector(".own-label").hidden = false;
    $("downloads").prepend(own);
  }

  /* Stabil oder Beta. GitHub wird erst nach einem Klick gefragt. */
  const channel = $("channel");
  if (channel) {
    const links = [...document.querySelectorAll("[data-asset]")];
    const stable = new Map(links.map(link => [link, link.href]));
    const note = $("channelNote"), stableNote = note.textContent;
    const api = "https://api.github.com/repos/tariktech7/dado-player/releases";
    const cache = {};
    const load = path => cache[path] ??= fetch(api + path, {credentials: "omit", signal: AbortSignal.timeout(6000)})
      .then(response => { if (!response.ok) throw Error(); return response.json(); })
      .catch(error => { delete cache[path]; throw error; });
    const find = (release, link) => release.assets.find(asset => new RegExp(link.dataset.asset).test(asset.name));
    const apply = (releases = []) => {
      for (const link of links) {
        const release = releases.find(candidate => find(candidate, link));
        const asset = release && find(release, link);
        link.href = asset?.browser_download_url || stable.get(link);
        if (release) link.setAttribute("title", release.name || release.tag_name);
        else link.removeAttribute("title");
      }
    };
    channel.addEventListener("change", async () => {
      const wanted = channel.querySelector(":checked").value;
      apply();
      note.textContent = stableNote;
      if (wanted !== "beta") return;
      note.textContent = channel.dataset.loading;
      try {
        const releases = (await load("?per_page=30"))
          .filter(item => item.prerelease && !item.draft && item.published_at)
          .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
        if (!releases.length) throw Error();
        if (channel.querySelector(":checked").value !== "beta") return;
        apply(releases);
        note.textContent = channel.dataset.beta;
      } catch {
        if (channel.querySelector(":checked").value !== "beta") return;
        channel.querySelector("[value=stable]").checked = true;
        note.textContent = channel.dataset.failed;
      }
    });
    /* Die Samsung-Dateien tragen die Version im Namen. Im stabilen Kanal erst beim Klick auflösen. */
    for (const link of links.filter(item => item.hasAttribute("data-resolve"))) {
      link.addEventListener("click", async event => {
        if (link.href !== stable.get(link) || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        if (link.getAttribute("aria-busy") === "true") return;
        link.setAttribute("aria-busy", "true");
        let target = link.href;
        try { target = find(await load("/latest"), link)?.browser_download_url || target; } catch { /* Releaseseite öffnen */ }
        link.removeAttribute("aria-busy");
        location.assign(target);
      });
    }
    /* Beim Zurückgehen stellt der Browser die alte Auswahl wieder her. */
    addEventListener("pageshow", () => { if (channel.querySelector(":checked").value === "beta") channel.dispatchEvent(new Event("change")); });
  }

  /* Kontaktformular: Versand bleibt ein normaler POST an Netlify Forms. */
  const form = $("contactForm");
  const topic = new URLSearchParams(location.search).get("thema");
  if (form && topic === "lizenz") form.elements.betreff.value = "Lizenz & Freischaltung";
  form?.addEventListener("submit", () => {
    const button = form.querySelector("[type=submit]");
    button.dataset.idle ??= button.textContent;
    button.textContent = form.dataset.sending;
    button.setAttribute("aria-busy", "true");
  });
  addEventListener("pageshow", () => {
    const button = form?.querySelector("[type=submit]");
    if (button?.dataset.idle) { button.textContent = button.dataset.idle; button.removeAttribute("aria-busy"); }
  });
})();
