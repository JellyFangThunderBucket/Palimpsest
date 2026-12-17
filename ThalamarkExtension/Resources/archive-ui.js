"use strict";

globalThis.ArchiveUI = (() => {
  const U = ThalamarkUI;
  const C = VaultCrypto;
  const images = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif", "image/heic", "image/heif"]);

  function filename(name) {
    const clean = name.replace(/[\/\\:\u0000-\u001f\u007f]/g, "_").trim();
    return clean && !clean.startsWith(".") ? clean : "Archive file";
  }

  function mount(root, {navigation, onClose}) {
    const title = U.element("h1", "Archive");
    root.replaceChildren(title);
    if (window !== window.top || !globalThis.crypto?.subtle || !globalThis.indexedDB) {
      root.append(U.element("p", "Open the Archive in its own Thalamark tab in Safari."));
      return () => {};
    }
    if (browser.extension?.inIncognitoContext) {
      root.append(U.element("p", "Open the Archive in a regular Safari tab for persistent storage."));
      return () => {};
    }
    const vault = new ArchiveVault.Vault(new VaultDatabase.Database());
    const report = U.status();
    const view = U.element("div");
    root.append(report, view);
    const listeners = new AbortController();
    const objectURLs = new Map();
    let exists;
    let selected;
    let section = "files";
    let picking = false;
    let navigable = true;
    let pending;
    let generation = 0;
    let timer;
    let running = false;
    let disposed = false;

    const pickers = new Map();
    for (const kind of ["file", "photo", "transfer"]) {
      const picker = U.input("file");
      if (kind === "photo") picker.accept = "image/*,video/*";
      // Keep the input alive when iOS temporarily hides the tab for a system picker.
      picker.hidden = true;
      picker.addEventListener("cancel", () => {
        picking = false;
        if (!vault.unlocked && !navigable) lock();
      });
      picker.addEventListener("change", () => {
        picking = false;
        const file = picker.files?.[0];
        picker.value = "";
        if (!file || disposed) return;
        pending = {file, kind, until: Date.now() + 120_000};
        if (vault.unlocked && kind !== "transfer") importPending();
        else render();
      });
      pickers.set(kind, picker);
      root.append(picker);
    }

    function clearPreview() {
      for (const url of objectURLs.values()) URL.revokeObjectURL(url);
      objectURLs.clear();
    }

    function lock(message = "Archive locked.", keepPicker = false) {
      generation++;
      vault.lock();
      selected = undefined;
      if (!keepPicker) pending = undefined;
      clearTimeout(timer);
      clearPreview();
      navigation.remove();
      navigable = false;
      if (!disposed && keepPicker) {
        render();
        report.textContent = message;
      } else if (!disposed) {
        onClose(message);
      }
    }

    function activity(event) {
      if (!event.isTrusted || !vault.unlocked) return;
      if (!vault.touch()) {
        lock();
        return;
      }
      resetTimer();
    }

    function resetTimer() {
      clearTimeout(timer);
      timer = setTimeout(() => lock("Archive locked after inactivity."), ArchiveVault.timeout);
    }

    function act(task) {
      if (running || disposed) return;
      running = true;
      const start = generation;
      const wasUnlocked = vault.unlocked;
      report.textContent = "";
      return Promise.resolve().then(() => task(start)).then(message => {
        if (!disposed && start === generation) report.textContent = message ?? "";
      }, error => {
        if (!disposed && start === generation) {
          const message = error?.message || "The Archive could not complete this action.";
          if (!vault.unlocked && wasUnlocked) lock(message);
          else report.textContent = message;
        }
      }).finally(() => { running = false; });
    }

    function password(mode = "current-password") {
      const input = U.input("password", 1024);
      input.autocomplete = mode;
      input.spellcheck = false;
      input.required = true;
      input.enterKeyHint = "go";
      return input;
    }

    function form(buttonLabel, fields, action) {
      const node = U.element("form");
      const submit = U.element("button", buttonLabel);
      submit.type = "submit";
      node.append(...fields, submit);
      node.addEventListener("submit", event => {
        event.preventDefault();
        if (event.isTrusted) action();
      });
      return node;
    }

    function renderLocked() {
      view.replaceChildren();
      if (exists === undefined) return;
      const pass = password(exists ? "current-password" : "new-password");
      const confirm = exists ? null : password("new-password");
      const fields = [U.label("Passphrase", pass)];
      if (confirm) fields.push(U.label("Confirm passphrase", confirm));
      view.append(U.element("p", exists ? "Archive locked." :
        "Choose a strong, unique passphrase of at least 16 characters. Keep it safe. A forgotten passphrase cannot be reset."));
      if (pending && pending.until >= Date.now()) {
        view.append(U.element("p", "Unlock to finish the file import."));
      }
      view.append(form(exists ? "Unlock" : "Create Archive", fields, () => {
        const phrase = pass.value;
        const repeated = confirm?.value;
        pass.value = "";
        if (confirm) confirm.value = "";
        if (confirm && phrase !== repeated) {
          report.textContent = "The passphrases do not match.";
          return;
        }
        act(async start => {
          await vault.unlock(phrase, !exists);
          exists = true;
          if (start !== generation || document.visibilityState === "hidden") {
            lock();
            return;
          }
          navigable = true;
          section = pending ? "import" : "files";
          resetTimer();
          render();
        });
      }));
    }

    function importPending(passphrase) {
      const input = pending;
      if (!input || input.until < Date.now()) {
        pending = undefined;
        render();
        report.textContent = "Choose the file again.";
        return;
      }
      act(async start => {
        await vault.importFile(input.file, passphrase);
        if (start !== generation) return;
        pending = undefined;
        section = "files";
        render();
        return input.kind === "transfer" ? "File migrated. The native original is available for verification." : "File imported.";
      });
    }

    function renderPending() {
      if (!pending || pending.until < Date.now()) {
        pending = undefined;
        return;
      }
      if (pending.kind === "transfer") {
        const pass = password("off");
        view.append(form("Import encrypted transfer", [U.label("Native transfer passphrase", pass)], () => {
          const phrase = pass.value;
          pass.value = "";
          importPending(phrase);
        }));
      } else view.append(U.button("Finish import", () => importPending()));
      view.append(U.button("Cancel import", () => { pending = undefined; render(); }));
    }

    function objectURL(slot, bytes, mime) {
      const previous = objectURLs.get(slot);
      if (previous) URL.revokeObjectURL(previous);
      const url = URL.createObjectURL(new Blob([bytes], {type: mime}));
      objectURLs.set(slot, url);
      return url;
    }

    function renderDetail(item) {
      const detail = U.element("div");
      view.append(U.button("Back to Files", () => {
        selected = undefined;
        clearPreview();
        render();
      }), U.element("h2", item.name), U.element("p", new Intl.NumberFormat().format(item.size) + " bytes"), detail);
      if (images.has(item.mime) || item.mime.startsWith("text/")) {
        view.append(U.button("Preview", () => act(async start => {
          detail.replaceChildren();
          const bytes = await vault.read(item.id);
          if (generation !== start || !detail.isConnected) return;
          if (images.has(item.mime)) {
            const image = U.element("img");
            image.className = "file-preview";
            image.alt = "Archived image";
            image.src = objectURL("preview", bytes, item.mime);
            detail.replaceChildren(image);
          } else {
            const end = Math.min(bytes.length, 128 * 1024);
            const preview = U.element("pre", new TextDecoder().decode(bytes.subarray(0, end)));
            preview.className = "file-preview";
            detail.replaceChildren(preview);
            if (end < bytes.length) detail.append(U.element("p", "Preview truncated."));
          }
        })));
      }
      const exportBox = U.element("details");
      const download = U.element("div");
      exportBox.append(U.element("summary", "Export file"),
        U.element("p", "Export creates an unencrypted copy. Choose a destination you trust."),
        U.button("Prepare download", () => act(async start => {
          download.replaceChildren();
          const bytes = await vault.read(item.id);
          if (generation !== start || !download.isConnected) return;
          const link = U.element("a", "Download file");
          link.className = "download";
          link.download = filename(item.name);
          link.href = objectURL("export", bytes, "application/octet-stream");
          download.append(link);
        })), download);
      const deletion = U.element("details");
      deletion.append(U.element("summary", "Delete file"),
        U.button("Confirm deletion", () => act(async start => {
          await vault.delete(item.id);
          if (start !== generation) return;
          selected = undefined;
          clearPreview();
          render();
          return "File deleted.";
        })));
      view.append(exportBox, deletion);
    }

    function selectSection(value) {
      if (!vault.unlocked) return;
      section = value;
      selected = undefined;
      clearPreview();
      render();
    }

    function choose(kind) {
      if (running) return;
      picking = true;
      pickers.get(kind).click();
    }

    function render() {
      if (!vault.unlocked) {
        if (navigable) navigation.show([
          ["Passphrase", () => view.querySelector("input[type=password]")?.focus()],
          ["Close", () => lock("Archive closed.")]
        ]);
        renderLocked();
        return;
      }
      navigation.show([
        ["Files", () => selectSection("files")], ["Import", () => selectSection("import")],
        ["Lock", () => lock()], ["Close", () => lock("Archive closed.")]
      ], section === "files" ? "Files" : "Import");
      view.replaceChildren();
      if (section === "import") {
        view.append(U.element("h2", "Import"), U.button("Import from Files", () => choose("file")),
          U.button("Import from Photos", () => choose("photo")),
          U.element("p", "25 MiB per file. Safari may supply a Photos representation that differs from the original asset."),
          U.button("Import native transfer", () => choose("transfer")));
        renderPending();
        return;
      }
      const item = vault.items.find(value => value.id === selected);
      if (item) {
        renderDetail(item);
        return;
      }
      view.append(U.element("h2", "Files"));
      const files = U.element("ul");
      const items = vault.items;
      if (!items.length) files.append(U.element("li", "No files imported."));
      for (const entry of items) {
        const item = U.element("li");
        item.append(U.button(entry.name, () => {
          selected = entry.id;
          render();
        }));
        files.append(item);
      }
      view.append(files);
    }

    for (const event of ["pointerdown", "keydown", "scroll"]) {
      document.addEventListener(event, activity, {capture: true, passive: true, signal: listeners.signal});
    }
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") lock("Archive locked.", picking || !!pending);
    }, {signal: listeners.signal});
    window.addEventListener("pagehide", () => lock(), {signal: listeners.signal});
    act(async () => {
      exists = await vault.exists();
      if (!disposed) render();
    });
    return () => {
      disposed = true;
      listeners.abort();
      lock();
      root.replaceChildren();
    };
  }

  return {mount};
})();
