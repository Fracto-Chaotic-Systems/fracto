import fs from "node:fs";
import readline from "node:readline";
import { chain } from "stream-chain";
import { parser } from "stream-json";
import pick from "stream-json/filters/pick.js";
import streamArray from "stream-json/streamers/stream-array.js";
import streamValues from "stream-json/streamers/stream-values.js";

async function* values(file, field, array = false) {
  const selected = chain([
    fs.createReadStream(file),
    parser(),
    pick({ filter: field }),
  ]);
  let present = false;
  selected.on("data", () => {
    present = true;
  });
  const stream = chain([selected, array ? streamArray() : streamValues()]);
  for await (const item of stream) yield item.value;
  if (
    !present &&
    !["inventory.epoch", "validations", "intents", "sources"].includes(field)
  )
    throw Error(`Missing legacy field: ${field}`);
}
async function scalar(file, field) {
  let value;
  for await (const item of values(file, field)) value = item;
  return value;
}

/** One bounded-memory, transactional migration. Legacy files are retained untouched. */
export async function migrate_inventory(journal, snapshot, log) {
  if (!fs.existsSync(snapshot)) return false;
  const schema = await scalar(snapshot, "schema_version");
  const sequence = await scalar(snapshot, "sequence");
  const epoch = await scalar(snapshot, "inventory.epoch");
  const revision = await scalar(snapshot, "inventory.revision");
  if (
    schema !== 1 ||
    !Number.isSafeInteger(sequence) ||
    sequence < 0 ||
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    (epoch !== undefined && !/^[a-f0-9-]{36}$/.test(epoch))
  )
    throw Error("Invalid legacy mesh inventory");
  journal.db.exec("BEGIN IMMEDIATE");
  try {
    let count = 0;
    for await (const record of values(snapshot, "inventory.records", true)) {
      if (journal.inventory.has(record.short_code))
        throw Error("Duplicate mesh inventory record");
      journal.inventory.upsert(record);
      count++;
    }
    if (revision < count) throw Error("Invalid legacy inventory revision");
    if (epoch) journal.meta.set("epoch", epoch);
    journal.meta.set("revision", revision);
    journal.meta.set("sequence", sequence);
    for (const field of [
      "pending",
      "signatures",
      "validations",
      "intents",
      "sources",
    ]) {
      for await (const item of values(snapshot, field, true)) {
        if (field === "pending") {
          journal.inventory.has(item);
          journal.pending.add(item);
        } else {
          if (!Array.isArray(item) || item.length !== 2)
            throw Error("Invalid legacy inventory entry");
          if (field === "sources") {
            if (
              !/^[a-f0-9]{32}\/[01][0-3]{1,33}$/.test(item[0]) ||
              !(item[1] === null || /^[a-f0-9]{64}$/.test(item[1]))
            )
              throw Error("Invalid source digest");
            journal.sources.set(...item);
            continue;
          }
          journal.inventory.has(item[0]);
          if (field === "intents") journal.intents.set(...item);
          else if (field === "signatures") {
            if (typeof item[1] !== "string")
              throw Error("Invalid file signature");
            journal.signatures.set(...item);
          } else if (journal.matches_validation(...item))
            journal.validations.set(...item);
        }
      }
    }
    let current = sequence;
    if (fs.existsSync(log)) {
      const lines = readline.createInterface({
        input: fs.createReadStream(log),
        crlfDelay: Infinity,
      });
      for await (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (!Number.isSafeInteger(event.sequence) || event.sequence < 1)
          throw Error("Invalid journal sequence");
        if (event.sequence <= sequence) continue;
        if (event.sequence !== current + 1)
          throw Error("Mesh journal sequence gap");
        journal.apply(event);
        current = event.sequence;
      }
    }
    journal.meta.set("sequence", current);
    journal.meta.set("initialized", true);
    journal.db.exec("COMMIT");
    return true;
  } catch (error) {
    journal.db.exec("ROLLBACK");
    throw error;
  }
}
