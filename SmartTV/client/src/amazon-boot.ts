import type { Boot } from "./update-format";

declare const INSTALLED: Boot["installed"];

window.dadoTvBoot = {installed:INSTALLED, running:INSTALLED, fromUpdate:false, ready:() => {}};
const script = document.createElement("script");
script.src = "app.js";
document.head.appendChild(script);
