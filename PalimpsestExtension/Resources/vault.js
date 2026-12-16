"use strict";

globalThis.ArchiveVault = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const {Conflict} = globalThis.VaultDatabase ?? require("./vault-db.js");
  const timeout = 60_000;
  const invalid = "The encrypted Archive could not be verified. Its data has been preserved.";

  function validHeader(header) {
    return header?.version === C.version && Number.isSafeInteger(header.revision) && header.revision >= 0 &&
      C.bytes(header.salt).length === C.saltBytes && C.bytes(header.catalog).length >= C.ivBytes + C.tagBytes;
  }

  class Vault {
    #db;
    #key;
    #header;
    #items = [];
    #epoch = 0;
    #deadline = 0;
    #busy = false;

    constructor(database) { this.#db = database; }
    get unlocked() { return !!this.#key; }
    get items() { return this.#items.slice(); }

    async exists() {
      const {header, ids} = await this.#db.snapshot();
      if (header === undefined && ids.length) throw new Error(invalid);
      return header !== undefined;
    }

    lock() {
      this.#epoch++;
      this.#key = undefined;
      this.#header = undefined;
      this.#items = [];
      this.#deadline = 0;
    }

    touch() {
      if (!this.#key || Date.now() >= this.#deadline) {
        if (this.#key) this.lock();
        return false;
      }
      this.#deadline = Date.now() + timeout;
      return true;
    }

    #active(epoch) {
      if (epoch !== this.#epoch || !this.#key || Date.now() >= this.#deadline) {
        if (epoch === this.#epoch) this.lock();
        throw new Error("The Archive locked. Unlock it and try again.");
      }
    }

    async #run(operation) {
      if (this.#busy) throw new Error("Wait for the current Archive operation to finish.");
      this.#busy = true;
      try {
        return await operation(this.#epoch);
      } finally {
        this.#busy = false;
      }
    }

    async unlock(passphrase, initialize = false) {
      return this.#run(async epoch => {
        if (this.#key) throw new Error("The Archive is already unlocked.");
        const {header, ids} = await this.#db.snapshot();
        let key;
        let head;
        let items;
        const current = () => {
          if (epoch !== this.#epoch) throw new Error("The Archive locked. Unlock it and try again.");
        };
        if (initialize && header === undefined && ids.length === 0) {
          if (!C.validPassphrase(passphrase)) {
            throw new Error("Use a strong passphrase of at least 16 characters and at most 1,024 UTF-8 bytes.");
          }
          const salt = C.random(C.saltBytes);
          key = await C.derive(passphrase, salt);
          items = [];
          head = await this.#sealCatalog(items, key, salt, 0);
          current();
          await this.#db.commit(null, head, null, current);
        } else {
          if (initialize) throw new Error("An Archive already exists or its storage is incomplete.");
          if (header === undefined) throw new Error(ids.length ? invalid : "Set up the Archive first.");
          try {
            if (!validHeader(header)) throw new Error();
            key = await C.derive(passphrase, header.salt);
            const clear = await C.unseal(key, header.catalog, C.aad("catalog", header.revision));
            items = JSON.parse(C.decoder.decode(clear));
            const expected = new Set(ids);
            if (!Array.isArray(items) || items.length !== expected.size ||
                !items.every(item => C.validMetadata(item) && expected.delete(item.id))) throw new Error();
            head = header;
          } catch {
            throw new Error("The passphrase was incorrect or the encrypted Archive could not be verified.");
          }
        }
        current();
        this.#header = head;
        this.#key = key;
        this.#items = items;
        this.#deadline = Date.now() + timeout;
      });
    }

    async #sealCatalog(items, key, salt, revision) {
      const catalog = await C.seal(key, C.encoder.encode(JSON.stringify(items)), C.aad("catalog", revision));
      return {version: C.version, revision, salt, catalog};
    }

    async #commit(epoch, items, change) {
      this.#active(epoch);
      const head = this.#header;
      const next = await this.#sealCatalog(items, this.#key, head.salt, head.revision + 1);
      this.#active(epoch);
      try {
        await this.#db.commit(head, next, change, () => this.#active(epoch));
      } catch (error) {
        if (error instanceof Conflict) this.lock();
        throw error;
      }
      this.#active(epoch);
      this.#header = next;
      this.#items = items;
    }

    async importFile(file, transferPassphrase) {
      return this.#run(async epoch => {
        this.#active(epoch);
        const migrating = transferPassphrase !== undefined;
        if (file.size > (migrating ? C.transferLimit : C.fileLimit)) {
          throw new Error(migrating ? "The native transfer exceeds the supported size." : "Files must be 25 MiB or smaller.");
        }
        const buffer = await file.arrayBuffer();
        this.#active(epoch);
        let contents = new Uint8Array(buffer);
        const mime = !file.type && /\.(?:txt|text|md|csv|log)$/i.test(file.name) ? "text/plain" : C.safeMIME(file.type);
        let item = {name: file.name, mime, size: contents.length, importedAt: new Date().toISOString()};
        if (migrating) {
          const transfer = await C.openTransfer(buffer, transferPassphrase);
          this.#active(epoch);
          item = transfer.record;
          contents = transfer.contents;
          if (this.#items.some(entry => entry.nativeID === item.nativeID)) {
            throw new Error("This native file has already been migrated to this Archive.");
          }
        }
        item.id = crypto.randomUUID();
        if (!C.validMetadata(item)) throw new Error("The selected file information is unsupported or the file is too large.");
        const ciphertext = await C.seal(this.#key, contents, C.aad("file", item.id));
        await this.#commit(epoch, [item, ...this.#items], {id: item.id, ciphertext});
      });
    }

    async read(id) {
      return this.#run(async epoch => {
        this.#active(epoch);
        const item = this.#items.find(value => value.id === id);
        if (!item) throw new Error("The file is unavailable.");
        let bytes;
        try {
          const ciphertext = await this.#db.read(this.#header, id);
          this.#active(epoch);
          bytes = await C.unseal(this.#key, ciphertext, C.aad("file", id));
          if (bytes.length !== item.size) throw new Error();
        } catch (error) {
          if (epoch !== this.#epoch) throw error;
          this.lock();
          if (error instanceof Conflict) throw error;
          throw new Error(invalid);
        }
        this.#active(epoch);
        return bytes;
      });
    }

    async delete(id) {
      return this.#run(async epoch => {
        this.#active(epoch);
        if (!this.#items.some(item => item.id === id)) throw new Error("The file is unavailable.");
        await this.#commit(epoch, this.#items.filter(item => item.id !== id), {id});
      });
    }
  }

  return {Vault, timeout};
})();

if (typeof module !== "undefined") module.exports = globalThis.ArchiveVault;
