// Shared boundary checks. Preserve legacy spreadsheet fields without trusting their shapes.
const fail = (message) => Object.assign(new Error(message), { status: 400 });
export const STATUSES = ["In Stock", "Allocated", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
const dates = ["since", "ship_date", "expected_delivery", "delivered_date", "recovery_requested", "recovery_due"];

export function validateRecord(entity, data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw fail("A record must be a JSON object");
  for (const [key, value] of Object.entries(data)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) throw fail("Invalid field");
    if (typeof value === "string" && value.length > 100000) throw fail(`${key} is too long`);
  }
  if (entity === "Asset") {
    if (data.status !== undefined && !STATUSES.includes(data.status)) throw fail("Invalid asset status");
    for (const key of ["tag", "serial", "type", "entity", "person_email", "person_name", "parent_tag", "notes", "ticket", "model", "mac"]) {
      if (data[key] !== undefined && typeof data[key] !== "string") throw fail(`${key} must be text`);
    }
    for (const key of dates) {
      const value = data[key];
      if (value === undefined || value === "") continue;
      if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
          !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) throw fail(`${key} must be a valid YYYY-MM-DD date`);
    }
  }
  if (entity === "Person") {
    for (const key of ["name", "email"]) if (data[key] !== undefined && typeof data[key] !== "string") throw fail(`${key} must be text`);
  }
  for (const key of entity === "Person" ? ["email"] : entity === "Asset" ? ["person_email"] : []) {
    if (data[key] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(data[key])) throw fail(`Invalid ${key}`);
  }
  return data;
}

export function validateFilter(query, depth = 0) {
  if (!query || typeof query !== "object" || Array.isArray(query) || depth > 10) throw fail("Invalid filter");
  for (const [key, value] of Object.entries(query)) {
    if (key === "$or" || key === "$and") {
      if (!Array.isArray(value)) throw fail(`${key} requires an array`);
      value.forEach((q) => validateFilter(q, depth + 1));
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      for (const [op, operand] of Object.entries(value)) {
        if (!["$gt", "$gte", "$lt", "$lte", "$ne", "$in", "$nin", "$exists"].includes(op)) throw fail("Unknown filter operator");
        if ((op === "$in" || op === "$nin") && !Array.isArray(operand)) throw fail(`${op} requires an array`);
        if (op === "$exists" && typeof operand !== "boolean") throw fail("$exists requires a boolean");
      }
    }
  }
}
