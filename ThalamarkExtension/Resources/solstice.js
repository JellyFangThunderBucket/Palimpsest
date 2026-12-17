"use strict";

globalThis.Solstice = (() => {
  const tokens = {
    structure: "#392F5A",
    paper: "#FFF8F0",
    active: "#9DD9D2",
    primary: "#F4D06F",
    important: "#FF8811"
  };
  const declarations = Object.entries(tokens).map(([name, value]) => "--solstice-" + name + ": " + value + ";").join(" ");
  function apply(root) {
    for (const [name, value] of Object.entries(tokens)) root.style.setProperty("--solstice-" + name, value);
  }
  return {tokens: Object.freeze(tokens), declarations, apply};
})();
