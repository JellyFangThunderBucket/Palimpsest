"use strict";

(() => {
  Solstice.apply(document.documentElement);
  const root = document.getElementById("panel");
  if (window === window.top) {
    root.textContent = "Open Thalamark from Safari’s extension menu.";
    return;
  }
  const [panel, token, rawSource] = location.hash.slice(1).split("/");
  if (!Object.hasOwn(PageTools.panels, panel) || !/^[0-9a-f]{32}$/.test(token ?? "") ||
      !/^\d+$/.test(rawSource ?? "") || !globalThis.browser?.runtime?.sendMessage) return;
  ThalamarkUI.mount(root, panel, {embedded: true, request: ThalamarkUI.client(Number(rawSource), token)});
})();
