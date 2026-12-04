// Small fetch wrapper for the local server's API.
export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch("/api" + path, {
    method,
    credentials: "same-origin",
    headers: body !== undefined || method !== "GET" ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : method !== "GET" ? "{}" : undefined,
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : null; }
  catch { throw Object.assign(new Error("The server returned an unexpected response. Check the connection and try again."), { status: res.status }); }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || res.statusText), { status: res.status });
  return data;
}

// Same calls the app made on Base44's entities, backed by /api/entities.
function entity(name) {
  const base = "/entities/" + name;
  const qs = (o) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== "") p.set(k, typeof v === "object" ? JSON.stringify(v) : v); const s = p.toString(); return s ? "?" + s : ""; };
  return {
    list: (sort, limit, skip) => api(base + qs({ sort, limit, skip })),
    filter: (q, sort, limit, skip) => api(base + qs({ q, sort, limit, skip })),
    get: (id) => api(`${base}/${encodeURIComponent(id)}`),
    create: (data) => api(base, { method: "POST", body: data }),
    bulkCreate: (list) => api(base, { method: "POST", body: list }),
    update: (id, data) => api(`${base}/${encodeURIComponent(id)}`, { method: "PUT", body: data }),
    delete: (id) => api(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" }),
  };
}

export const db = {
  // Saves device updates and history entries in one transaction: all or nothing.
  batch: ({ updates, events }) => api("/batch", { method: "POST", body: { updates, events } }),
  // Admins: sends a fixed test email to their own address.
  testEmail: () => api("/email/test", { method: "POST" }),
  replaceInventory: (data) => api("/import-excel", { method: "POST", body: { ...data, confirm_replace: true } }),
  Asset: entity("Asset"),
  Person: entity("Person"),
  AssetEvent: entity("AssetEvent"),
  AppSettings: entity("AppSettings"),
  StockAlert: entity("StockAlert"),
  User: { list: () => api("/users") },
};
