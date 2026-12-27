const CFG_KEY = "fleetpulse_supabase_cfg_v1";

export function getSupabaseConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(CFG_KEY) || "null");
    if (saved?.url && saved?.anonKey) return saved;
  } catch {}

  const winCfg = window.__FLEET_SUPABASE__ || window.SUPABASE_CONFIG || null;
  if (winCfg?.url && winCfg?.anonKey) {
    return { url: String(winCfg.url).trim(), anonKey: String(winCfg.anonKey).trim() };
  }
  return null;
}

export function saveSupabaseConfig(url, anonKey) {
  const clean = {
    url: String(url || "").trim().replace(/\/+$/, ""),
    anonKey: String(anonKey || "").trim()
  };
  if (!clean.url || !clean.anonKey) throw new Error("Informe URL e chave pública (anon) do Supabase.");
  localStorage.setItem(CFG_KEY, JSON.stringify(clean));
  return clean;
}

export function clearSupabaseConfig() {
  localStorage.removeItem(CFG_KEY);
}

export async function testSupabaseConnection(cfg = getSupabaseConfig()) {
  if (!cfg?.url || !cfg?.anonKey) {
    return { ok: false, mode: "local", message: "Sem configuração Supabase; usando localStorage." };
  }
  try {
    const endpoint = `${cfg.url}/rest/v1/veiculos?select=id&limit=1`;
    const res = await fetch(endpoint, {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`
      }
    });
    if (!res.ok) {
      return { ok: false, mode: "local", message: `Supabase respondeu HTTP ${res.status}.` };
    }
    return { ok: true, mode: "supabase", message: "Conectado ao Supabase." };
  } catch (err) {
    return { ok: false, mode: "local", message: `Sem acesso ao Supabase (${err.message}).` };
  }
}

export async function pushTableRows(table, rows, cfg = getSupabaseConfig()) {
  if (!cfg?.url || !cfg?.anonKey || !Array.isArray(rows) || !rows.length) return { ok: false, skipped: true };
  const res = await fetch(`${cfg.url}/rest/v1/${table}`, {
    method: "POST",
    headers: {
      apikey: cfg.anonKey,
      Authorization: `Bearer ${cfg.anonKey}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=minimal"
    },
    body: JSON.stringify(rows)
  });
  return { ok: res.ok, status: res.status };
}
