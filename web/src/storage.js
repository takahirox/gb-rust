// Metadata and binary payloads share one transaction. The revision check and
// writes are serialized by IndexedDB, including across tabs and app windows.
export class Store {
  async open() {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(
        "gb-rust:" + new URL(".", location.href).pathname,
        1,
      );
      req.onupgradeneeded = () => req.result.createObjectStore("records");
      req.onerror = () => reject(req.error);
      req.onsuccess = () => resolve(req.result);
    });
    this.db = db;
    db.onversionchange = () => db.close();
    this.meta = (await this.get("meta")) || {
      rev: 0,
      library: {},
      games: {},
      settings: {},
      last: null,
    };
  }
  get(key) {
    return new Promise((resolve, reject) => {
      const q = this.db.transaction("records").objectStore("records").get(key);
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
  }
  async required(key) {
    const bytes = await this.get(key);
    if (!(bytes instanceof Uint8Array))
      throw Error("Local data missing. Restore a backup.");
    return bytes;
  }
  async write(next, changes) {
    await new Promise((resolve, reject) => {
      const tx = this.db.transaction("records", "readwrite"),
        s = tx.objectStore("records");
      let reason;
      tx.oncomplete = resolve;
      tx.onabort = () =>
        reject(reason || tx.error || Error("Storage write aborted"));
      const check = s.get("meta");
      check.onsuccess = () => {
        try {
          if ((check.result?.rev || 0) !== next.rev)
            throw Error(
              "Another tab saved changes. Export a backup before reloading.",
            );
          for (const [k, data] of changes)
            data == null ? s.delete(k) : s.put(data, k);
          next.rev++;
          s.put(next, "meta");
        } catch (e) {
          reason = e;
          tx.abort();
        }
      };
    });
    this.meta = next;
  }
}
export async function identify(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
