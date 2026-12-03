// Shared boundary checks.
//
// Two levels:
// - checkShape: structure every stored record must have (an object, text where text is
//   expected, a known status). Applies to everything, including imported legacy data.
// - validateRecord: also requires real YYYY-MM-DD dates and well-formed emails. Applies to
//   values a person types into the app. Existing legacy values (e.g. "8.17.26", "n\a")
//   are not re-checked when someone edits a different field.
// Imports clean up what can be cleaned (normalizeRecord) and report the rest instead of
// rejecting the whole import.
const fail = (message) => Object.assign(new Error(message), { status: 400 });
export const STATUSES = ["In Stock", "Allocated", "Under Repair", "Lost", "Unreturned", "Disabled", "Decommissioned"];
export const DATE_FIELDS = ["since", "ship_date", "expected_delivery", "delivered_date", "recovery_requested", "recovery_due"];
const TEXT_FIELDS = {
  Asset: ["tag", "serial", "type", "entity", "person_email", "person_name", "parent_tag", "notes", "ticket", "model", "mac"],
  Person: ["name", "email"],
};
const EMAIL_FIELDS = { Asset: ["person_email"], Person: ["email"] };
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const isIsoDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const iso = (y, m, d) => {
  const s = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(s) ? s : null;
};

// Converts the date spellings found in the spreadsheets to YYYY-MM-DD.
// Returns null when the value can't be read as a date with confidence.
// Month-first (US) is assumed for 8.17.26 / 10-12-2026; day-first only when the
// first number can't be a month (17.8.26).
export function normalizeDate(value) {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return null;
  const v = value.trim().replace(/^[^0-9A-Za-z]+|[^0-9A-Za-z]+$/g, "");
  if (!v) return null;
  if (isIsoDate(v)) return v;
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ]\d{2}:\d{2}/);
  if (m) return iso(m[1], m[2], m[3]);
  m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return iso(m[1], m[2], m[3]);
  m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/);
  if (m) {
    let [a, b, y] = [+m[1], +m[2], +m[3]];
    if (m[3].length === 2) y += 2000;
    if (a > 12 && b <= 12) [a, b] = [b, a];
    return iso(y, a, b);
  }
  // Excel date serial number (days since 1899-12-30), within 1990..2100.
  if (/^\d{5}$/.test(v) && +v >= 32874 && +v <= 73415) return new Date(Date.UTC(1899, 11, 30) + +v * 864e5).toISOString().slice(0, 10);
  return null;
}

export function checkShape(entity, data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw fail("A record must be a JSON object");
  for (const [key, value] of Object.entries(data)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) throw fail("Invalid field");
    if (typeof value === "string" && value.length > 100000) throw fail(`${key} is too long`);
  }
  if (entity === "Asset" && data.status !== undefined && !STATUSES.includes(data.status)) throw fail("Invalid asset status");
  for (const key of TEXT_FIELDS[entity] || []) {
    if (data[key] !== undefined && data[key] !== null && typeof data[key] !== "string") throw fail(`${key} must be text`);
  }
  return data;
}

// Strict check. `fields` limits the date/email checks to those fields (the ones being changed).
export function validateRecord(entity, data, fields) {
  checkShape(entity, data);
  const check = (key) => !fields || fields.includes(key);
  if (entity === "Asset") {
    for (const key of DATE_FIELDS) {
      const value = data[key];
      if (!check(key) || value === undefined || value === null || value === "") continue;
      if (!isIsoDate(value)) throw fail(`${key} must be a valid YYYY-MM-DD date`);
    }
  }
  for (const key of EMAIL_FIELDS[entity] || []) {
    if (check(key) && data[key] && !EMAIL.test(data[key])) throw fail(`Invalid ${key}`);
  }
  return data;
}

// For imports and typed input: convert readable dates, keep everything else as it is,
// and list what couldn't be cleaned so a person can fix it later.
export function normalizeRecord(entity, data) {
  const record = { ...data }, issues = [];
  if (entity === "Asset") {
    for (const key of DATE_FIELDS) {
      const value = record[key];
      if (value === undefined || value === null || value === "" || isIsoDate(value)) continue;
      const fixed = normalizeDate(value);
      if (fixed) { record[key] = fixed; issues.push({ field: key, value, fixed }); }
      else issues.push({ field: key, value });
    }
  }
  for (const key of EMAIL_FIELDS[entity] || []) {
    const value = record[key];
    if (typeof value === "string" && value && !EMAIL.test(value)) issues.push({ field: key, value });
  }
  return { record, issues };
}

// Rolls a list of issues up into counts plus a few examples for the import summary.
export function summarizeIssues(list) {
  const out = { dates_fixed: 0, dates_kept: 0, emails_kept: 0, examples: [] };
  for (const i of list) {
    if (i.fixed) out.dates_fixed++;
    else if (DATE_FIELDS.includes(i.field)) out.dates_kept++;
    else out.emails_kept++;
    if (!i.fixed && out.examples.length < 10) out.examples.push({ field: i.field, value: i.value, where: i.where || "" });
  }
  return out;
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
