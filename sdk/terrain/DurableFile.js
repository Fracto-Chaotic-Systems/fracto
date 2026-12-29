import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

// A staged file is private until the owner has recorded intent and checked
// the destination. Always discard in finally, including rejected queue entries.
export async function stage_file(file, data, capture = true) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  const handle = await fs.open(temporary, "wx");
  let written;
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
      if (capture) written = await handle.stat({ bigint: true });
    } finally {
      await handle.close();
    }
  } catch (error) {
    await fs.rm(temporary, { force: true });
    throw error;
  }
  let installed = false;
  return {
    async discard() {
      if (!installed) await fs.rm(temporary, { force: true });
    },
    async install(beforeRename, directories) {
      if (beforeRename) await beforeRename();
      await fs.rename(temporary, file);
      installed = true;
      const parent = path.dirname(file);
      if (directories) directories.set(parent, () => sync_directory(parent));
      else await sync_directory(parent);
      return written;
    },
  };
}

async function sync_directory(parent) {
  let directory;
  try {
    directory = await fs.open(parent, "r");
    await directory.sync();
  } catch (error) {
    if (!["EINVAL", "ENOTSUP", "EISDIR", "EPERM", "EACCES"].includes(error.code))
      throw error;
  } finally {
    await directory?.close();
  }
}

export async function durable_replace(file, data, beforeRename, capture = false) {
  const staged = await stage_file(file, data, capture);
  try {
    return await staged.install(beforeRename);
  } finally {
    await staged.discard();
  }
}
