// Plain-language summary of what an import cleaned up or kept as written.
export function cleanupReport(c) {
  if (!c || !(c.dates_fixed || c.dates_kept || c.emails_kept)) return "";
  const lines = [];
  if (c.dates_fixed) lines.push(`${c.dates_fixed.toLocaleString()} dates were converted to YYYY-MM-DD (for example 8.17.26 became 2026-08-17).`);
  if (c.dates_kept) lines.push(`${c.dates_kept.toLocaleString()} dates couldn't be read and were kept exactly as written.`);
  if (c.emails_kept) lines.push(`${c.emails_kept.toLocaleString()} email addresses don't look valid and were kept exactly as written.`);
  if (c.examples?.length) lines.push("", "Examples to fix when convenient:", ...c.examples.map((x) => `  ${x.where || "(no tag)"}: ${x.field} = "${x.value}"`));
  return lines.join("\n");
}
