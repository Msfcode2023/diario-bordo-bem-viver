function resolveBearerToken(fallbackKey = "") {
  try {
    if (window.__FLEET_ACCESS_TOKEN__) return window.__FLEET_ACCESS_TOKEN__;
    if (window.supabase?.auth?.getSession) {
      // Sessão sincronizada via cache local abaixo para chamadas síncronas
    }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
        const parsed = JSON.parse(localStorage.getItem(k) || "null");
        const token =
          parsed?.access_token ||
          parsed?.currentSession?.access_token ||
          parsed?.session?.access_token;
        if (token) return token;
      }
    }
  } catch (_) {}
  return fallbackKey || "";
}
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
        Authorization: `Bearer ${resolveBearerToken(cfg.anonKey)}`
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
      Authorization: `Bearer ${resolveBearerToken(cfg.anonKey)}`,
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
        Authorization: `Bearer ${resolveBearerToken(cfg.anonKey)}`,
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
        Authorization: `Bearer ${resolveBearerToken(cfg.anonKey)}`,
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


(() => {
  if (window.__fleetPulseTripBridgeBound) return;
  window.__fleetPulseTripBridgeBound = true;

  const vehicleUuidCache = new Map();
  let defaultPerfilCache = null;

  function getSessionUserId() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          const parsed = JSON.parse(localStorage.getItem(k) || 'null');
          const uid = parsed?.user?.id || parsed?.currentSession?.user?.id;
          if (uid) return uid;
        }
      }
    } catch (_) {}
    return null;
  }

  async function resolveCondutorId(record, url, key, bearer) {
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const direct = record?.condutor_id || getSessionUserId();
    if (direct && uuidRegex.test(String(direct))) return String(direct);
    if (defaultPerfilCache) return defaultPerfilCache;
    try {
      const res = await fetch(`${url}/rest/v1/perfis?select=id&limit=1`, {
        headers: { apikey: key, Authorization: `Bearer ${bearer}` }
      });
      if (!res.ok) return null;
      const rows = await res.json();
      const pid = rows?.[0]?.id || null;
      if (pid && uuidRegex.test(String(pid))) {
        defaultPerfilCache = String(pid);
        return defaultPerfilCache;
      }
    } catch (_) {}
    return null;
  }


  function getSupabaseConfig() {
    const bridge = window.supabaseBridge || window.__supabaseBridge || {};
    const url = (bridge.url || window.SUPABASE_URL || localStorage.getItem('supabase_url') || 'https://aigtimkrxaguyvdegxnj.supabase.co').replace(/\/+$/, '');
    const key = bridge.anonKey || bridge.key || window.SUPABASE_ANON_KEY || localStorage.getItem('supabase_anon_key') || '';
    return { url, key };
  }

  function getAuthToken(key) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i) || '';
        if (k.startsWith('sb-') && k.endsWith('-auth-token')) {
          const parsed = JSON.parse(localStorage.getItem(k) || 'null');
          const token = parsed?.access_token || parsed?.currentSession?.access_token;
          if (token) return token;
        }
      }
    } catch (_) {}
    return key;
  }

  async function resolveVeiculoId(codigo) {
    const code = String(codigo || '').trim();
    if (!code) return null;
    if (vehicleUuidCache.has(code)) return vehicleUuidCache.get(code);
    const { url, key } = getSupabaseConfig();
    if (!key) return null;
    const bearer = getAuthToken(key);
    const endpoint = `${url}/rest/v1/veiculos?select=id,codigo_qr&codigo_qr=eq.${encodeURIComponent(code)}&limit=1`;
    const res = await fetch(endpoint, {
      headers: { apikey: key, Authorization: `Bearer ${bearer}` }
    });
    if (!res.ok) return null;
    const rows = await res.json();
    const id = rows?.[0]?.id || null;
    if (id) vehicleUuidCache.set(code, id);
    return id;
  }

  function persistLocalTripSupabaseId(localId, supabaseId) {
    if (!localId || !supabaseId) return;
    try {
      const raw = localStorage.getItem('fleetpulse_trips_v1');
      const trips = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(trips)) return;
      const idx = trips.findIndex(t => String(t.id) === String(localId));
      if (idx !== -1) {
        trips[idx] = { ...trips[idx], supabase_id: supabaseId };
        localStorage.setItem('fleetpulse_trips_v1', JSON.stringify(trips));
      }
    } catch (_) {}
  }

  async function syncTripEvent(detail) {
    const { type, record } = detail || {};
    if (!record || (type !== 'departure' && type !== 'return')) return;
    const { url, key } = getSupabaseConfig();
    if (!key) return;
    const bearer = getAuthToken(key);
    const headers = {
      apikey: key,
      Authorization: `Bearer ${bearer}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    };

    if (type === 'departure') {
      const veiculoId = record.veiculo_id || await resolveVeiculoId(record.veiculo_codigo || record.vehicleCode);
      if (!veiculoId) return;
      const condutorId = await resolveCondutorId(record, url, key, bearer);
      if (!condutorId) {
        console.warn('[supabase-bridge] condutor_id não resolvido; mantendo viagem em localStorage.');
        return;
      }
      const body = {
        veiculo_id: veiculoId,
        condutor_id: condutorId,
        status: 'em_andamento',
        saida_em: record.saida_em ? new Date(record.saida_em).toISOString() : new Date().toISOString(),
        km_saida: Number(record.km_saida ?? record.kmStart ?? 0),
        destino: String(record.destino || record.destination || '').trim(),
        finalidade: String(record.finalidade || record.purpose || 'Operacional').trim(),
        checklist_saida: record.checklist_saida || {},
        observacoes: [record.condutor_nome ? `Condutor: ${record.condutor_nome}` : '', record.observacoes || ''].filter(Boolean).join(' | ') || null
      };
      const res = await fetch(`${url}/rest/v1/viagens`, { method: 'POST', headers, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`POST /viagens falhou (${res.status})`);
      const created = await res.json();
      const supaId = created?.[0]?.id;
      if (supaId) persistLocalTripSupabaseId(record.id, supaId);
      return;
    }

    if (type === 'return') {
      const targetId = record.supabase_id || record.id;
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(String(targetId || ''))) return;
      const body = {
        status: 'concluida',
        retorno_em: record.retorno_em ? new Date(record.retorno_em).toISOString() : new Date().toISOString(),
        km_retorno: Number(record.km_retorno ?? record.kmReturn ?? 0),
        checklist_retorno: record.checklist_retorno || {},
        observacoes: [record.observacoes || '', record.observacoes_retorno ? `Retorno: ${record.observacoes_retorno}` : ''].filter(Boolean).join(' | ') || null
      };
      const res = await fetch(`${url}/rest/v1/viagens?id=eq.${encodeURIComponent(targetId)}`, { method: 'PATCH', headers, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`PATCH /viagens falhou (${res.status})`);
    }
  }

  window.addEventListener('fleetpulse:trip-submit', (ev) => {
    syncTripEvent(ev.detail).catch((err) => {
      console.warn('[supabase-bridge] Falha ao sincronizar viagem (mantido em localStorage):', err);
    });
  });
})();


