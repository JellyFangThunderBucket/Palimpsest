"use strict";

globalThis.VaultDatabase = (() => {
  const C = globalThis.VaultCrypto ?? require("./vault-crypto.js");
  const catalogStore = "catalog";
  const fileStore = "files";
  const headKey = "head";

  class Conflict extends Error {
    constructor() { super("The Archive changed in another tab. Unlock again to reload it."); }
  }

  function matchesHeader(stored, expected) {
    return stored?.version === expected.version && stored?.revision === expected.revision &&
      C.equalBytes(stored.salt, expected.salt);
  }

  class Database {
    #connection;
    constructor() { this.#connection = null; }

    #open() {
      if (this.#connection) return this.#connection;
      this.#connection = new Promise((resolve, reject) => {
        const request = indexedDB.open("palimpsest-archive", 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(catalogStore);
          request.result.createObjectStore(fileStore);
        };
        request.onerror = request.onblocked = () => reject(new Error("The Archive database is unavailable."));
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            this.#connection = null;
          };
          resolve(request.result);
        };
      }).catch(error => {
        this.#connection = null;
        throw error;
      });
      return this.#connection;
    }

    async #transaction(mode, run) {
      const db = await this.#open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction([catalogStore, fileStore], mode);
        let result;
        let error;
        const fail = problem => {
          error = problem;
          tx.abort();
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(error ?? new Error("Archive storage could not complete the transaction."));
        // Queue dependent requests inside IndexedDB callbacks so Safari does not auto-close the transaction.
        function read(request, next) {
          request.onsuccess = () => {
            try { next(request.result); }
            catch (problem) { fail(problem); }
          };
        }
        try {
          run(tx.objectStore(catalogStore), tx.objectStore(fileStore), read, value => { result = value; });
        } catch (problem) {
          fail(problem);
        }
      });
    }

    snapshot() {
      return this.#transaction("readonly", (catalog, files, read, done) => {
        read(catalog.get(headKey), header => {
          read(files.getAllKeys(), ids => done({header, ids}));
        });
      });
    }

    read(expected, id) {
      return this.#transaction("readonly", (catalog, files, read, done) => {
        read(catalog.get(headKey), stored => {
          if (!matchesHeader(stored, expected)) throw new Conflict();
          read(files.get(id), done);
        });
      });
    }

    commit(expected, replacement, change, verifyActive) {
      return this.#transaction("readwrite", (catalog, files, read) => {
        read(catalog.get(headKey), stored => {
          if (expected === null) {
            read(files.count(), count => {
              verifyActive();
              if (stored !== undefined || count !== 0) throw new Conflict();
              catalog.add(replacement, headKey);
            });
          } else {
            verifyActive();
            if (!matchesHeader(stored, expected)) throw new Conflict();
            if (change?.ciphertext) files.add(change.ciphertext, change.id);
            else if (change) files.delete(change.id);
            catalog.put(replacement, headKey);
          }
        });
      });
    }
  }

  return {Database, Conflict};
})();

if (typeof module !== "undefined") module.exports = globalThis.VaultDatabase;
