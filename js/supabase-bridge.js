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
    const endpoint = `${cfg.url}/rest/v1/vw_painel_gerencial?select=veiculo_id,codigo_qr,placa,km_atual,viagens_abertas&limit=5`;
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

export async function fetchPanelView(cfg = getSupabaseConfig(), fallbackRows = []) {
  if (!cfg?.url || !cfg?.anonKey) {
    return { ok: false, status: 0, source: "local", rows: fallbackRows };
  }
  const endpoint = `${cfg.url}/rest/v1/vw_painel_gerencial?select=veiculo_id,codigo_qr,nome,categoria,placa,km_atual,viagens_abertas,viagens_30d,km_rodados_30d,gasto_combustivel_30d,gasto_manutencao_30d`;
  try {
    const res = await fetch(endpoint, {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
      },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, source: "local", rows: fallbackRows };
    }
    const rows = await res.json();
    return { ok: true, status: res.status, source: "supabase", rows: Array.isArray(rows) ? rows : fallbackRows };
  } catch (err) {
    return { ok: false, status: 0, error: String(err), source: "local", rows: fallbackRows };
  }
}

export async function fetchVehicles(cfg = getSupabaseConfig(), fallbackRows = []) {
  if (!cfg?.url || !cfg?.anonKey) {
    return { ok: false, status: 0, source: "local", rows: fallbackRows };
  }
  const endpoint = `${cfg.url}/rest/v1/veiculos?select=id,codigo_qr,placa,km_atual&order=codigo_qr.asc`;
  try {
    const res = await fetch(endpoint, {
      headers: {
        apikey: cfg.anonKey,
        Authorization: `Bearer ${cfg.anonKey}`,
      },
    });
    if (!res.ok) {
      return { ok: false, status: res.status, source: "local", rows: fallbackRows };
    }
    const rows = await res.json();
    return { ok: true, status: res.status, source: "supabase", rows: Array.isArray(rows) ? rows : fallbackRows };
  } catch (err) {
    return { ok: false, status: 0, error: String(err), source: "local", rows: fallbackRows };
  }
}

