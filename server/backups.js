import fs from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";

// VACUUM INTO includes committed WAL content without copying a live database file.
export function makeBackups(db, directory, retention = 14) {
  const files = () => fs.existsSync(directory) ? fs.readdirSync(directory).filter((n) => /^inventory-[\w-]+\.db$/.test(n)).sort() : [];
  let lastTime = 0;
  return {
    create() {
      fs.mkdirSync(directory, { recursive: true });
      lastTime = Math.max(Date.now(), lastTime + 1);
      const name = `inventory-${new Date(lastTime).toISOString().replace(/[:.]/g, "-")}-${randomBytes(4).toString("hex")}.db`;
      db.exec(`VACUUM INTO '${path.join(directory, name).replace(/'/g, "''")}'`);
      for (const old of files().slice(0, -Math.max(1, retention))) fs.unlinkSync(path.join(directory, old));
      return { name, created: new Date().toISOString() };
    },
    status() {
      const names = files();
      const last = names.at(-1);
      return { count: names.length, last: last ? { name: last, created: fs.statSync(path.join(directory, last)).mtime.toISOString() } : null };
    },
  };
}
