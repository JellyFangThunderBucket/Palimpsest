"use strict";

globalThis.Activity = (() => {
  const panels = {annotations: "Annotations", search: "Search", settings: "Settings"};
  const css = `
    :host { font: 16px/1.35 system-ui, sans-serif; color: #202124; }
    .thalamark-shell {
      display: flex;
      height: 100%;
      box-sizing: border-box;
      background: #f5f5f3;
      color: #202124;
      border-right: 1px solid #b9bab7;
    }
    .thalamark-shell[hidden], .thalamark-drawer[hidden] { display: none !important; }
    .thalamark-rail {
      flex: 0 0 46px;
      width: 46px;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      overflow: auto;
      overscroll-behavior: contain;
      border-right: 1px solid #b9bab7;
    }
    .thalamark-rail button {
      flex: 0 0 46px;
      width: 100%;
      box-sizing: border-box;
      display: grid;
      place-items: center;
      padding: 0;
      border: 0;
      border-radius: 0;
      color: #333631;
      background: transparent;
      font: 25px/1 system-ui, sans-serif;
      cursor: pointer;
      touch-action: manipulation;
    }
    .thalamark-rail button[aria-expanded="true"] {
      background: #deded8;
      box-shadow: inset 3px 0 #32352f;
    }
    .thalamark-rail button:focus-visible { outline: 2px solid #2b5c9c; outline-offset: -3px; }
    .thalamark-dismiss { margin-top: auto; }
    .thalamark-drawer {
      flex: 0 0 var(--thalamark-drawer-width, 38vw);
      width: var(--thalamark-drawer-width, 38vw);
      min-width: 0;
      overflow: auto;
      overscroll-behavior: contain;
      background: #fff;
      color: #202124;
    }
    .thalamark-drawer iframe {
      display: block;
      width: 100%;
      height: 100%;
      border: 0;
    }
    .thalamark-fallback {
      padding: 8px;
      margin: 0;
      font: 16px/1.35 system-ui, sans-serif;
      overflow-wrap: anywhere;
    }
    .thalamark-fallback button {
      min-height: 44px;
      width: 100%;
      font: inherit;
      touch-action: manipulation;
    }
  `;

  function styles(root) {
    if ("adoptedStyleSheets" in root && typeof CSSStyleSheet.prototype.replaceSync === "function") {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(css);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
    } else {
      const style = document.createElement("style");
      style.textContent = css;
      (root.head ?? root).append(style);
    }
  }

  function create(drawer, {onSelect, onDismiss}) {
    const shell = document.createElement("aside");
    shell.className = "thalamark-shell";
    shell.setAttribute("aria-label", "Thalamark");
    const rail = document.createElement("nav");
    rail.className = "thalamark-rail";
    rail.setAttribute("aria-label", "Thalamark tools");
    const buttons = new Map();
    for (const [id, icon] of Object.entries({annotations: "▤", search: "⌕", settings: "⚙"})) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = icon;
      button.title = panels[id];
      button.setAttribute("aria-label", panels[id]);
      button.setAttribute("aria-controls", drawer.id);
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", event => { if (event.isTrusted) onSelect(id); });
      buttons.set(id, button);
      rail.append(button);
    }
    const dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "thalamark-dismiss";
    dismiss.textContent = "‹";
    dismiss.title = "Hide Thalamark";
    dismiss.setAttribute("aria-label", dismiss.title);
    dismiss.addEventListener("click", event => { if (event.isTrusted) onDismiss(); });
    rail.append(dismiss);
    drawer.classList.add("thalamark-drawer");
    drawer.hidden = true;
    shell.append(rail, drawer);
    return {
      shell,
      show(panel) {
        for (const [id, button] of buttons) button.setAttribute("aria-expanded", String(id === panel));
        drawer.hidden = !panel;
      },
      focus(panel) { buttons.get(panel)?.focus(); }
    };
  }

  function fit(element, fixed) {
    const viewport = window.visualViewport;
    function update() {
      const width = viewport?.width ?? window.innerWidth;
      const height = viewport?.height ?? window.innerHeight;
      element.style.setProperty("--thalamark-drawer-width", Math.round(width * 0.38) + "px");
      element.style.setProperty("--thalamark-viewport-height", Math.round(height) + "px");
      if (fixed) {
        element.style.setProperty("--thalamark-viewport-left", (viewport?.offsetLeft ?? 0) + "px");
        element.style.setProperty("--thalamark-viewport-top", (viewport?.offsetTop ?? 0) + "px");
      }
    }
    viewport?.addEventListener("resize", update);
    if (fixed) viewport?.addEventListener("scroll", update, {passive: true});
    window.addEventListener("resize", update);
    update();
  }

  return {panels, styles, create, fit};
})();
