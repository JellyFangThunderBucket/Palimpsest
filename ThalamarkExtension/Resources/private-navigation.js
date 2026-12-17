"use strict";

globalThis.PrivateNavigation = (() => {
  // Loaded only by the top-level workspace. Nothing is inserted until a Search match.
  function create(root) {
    const U = ThalamarkUI;
    let bar;
    let signature;
    let actions;
    function remove() {
      bar?.remove();
      bar = undefined;
      signature = undefined;
      actions = undefined;
      root.classList.remove("has-private-navigation");
    }
    function show(items, active) {
      if (document.visibilityState === "hidden") return;
      actions = new Map(items);
      const next = JSON.stringify([items.map(([name]) => name), active]);
      if (next === signature) return;
      signature = next;
      if (!bar) {
        bar = U.element("nav");
        bar.className = "private-navigation";
        bar.setAttribute("aria-label", "Private workspace");
        root.append(bar);
        root.classList.add("has-private-navigation");
      }
      const controls = items.map(([name]) => {
        const button = U.button(name, () => actions?.get(name)?.());
        if (name === active) button.setAttribute("aria-current", "page");
        return button;
      });
      bar.replaceChildren(...controls);
    }
    return {show, remove, get visible() { return !!bar; }};
  }
  return {create};
})();
