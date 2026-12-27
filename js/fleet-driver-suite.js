import {
  loadQrMap,
  resolveVehicleFromQr,
  getLastArrivalKm,
  hasOpenWorkshop,
  getDashboardMetrics
} from "./fleet-local-core.js";

const KEYS = {
  drivers: "fleetpulse_drivers_v1",
  session: "fleetpulse_driver_session_v1",
  trips: "fleetpulse_trips_v1",
  workshops: "fleetpulse_workshops_v1",
  fuelings: "fleetpulse_fuelings_v1"
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

async function ensureDefaultDrivers() {
  const current = readJson(KEYS.drivers, []);
  if (current.length) return current;
  const seeded = [
    { user: "motorista1", name: "Motorista Padrão", passHash: await sha256("1234") }
  ];
  localStorage.setItem(KEYS.drivers, JSON.stringify(seeded));
  return seeded;
}

function getPulseTabContainer() {
  return (
    document.querySelector("#tab-pulse") ||
    document.querySelector("[data-tab-panel='pulse']") ||
    [...document.querySelectorAll("section, div")].find(
      el => el.querySelector("h2, h3")?.textContent?.trim() === "Pulse"
    ) ||
    null
  );
}

function isPulseActive() {
  const tab = getPulseTabContainer();
  if (!tab) return false;
  if (tab.classList.contains("hidden") || tab.hidden) return false;
  const activeBtn = [...document.querySelectorAll("button, [role='tab']")].find(
    b => b.textContent?.trim() === "Pulse"
  );
  if (!activeBtn) return true;
  return (
    activeBtn.classList.contains("active") ||
    activeBtn.getAttribute("aria-selected") === "true" ||
    getComputedStyle(activeBtn).backgroundColor !== "rgba(0, 0, 0, 0)"
  );
}

function injectScopedStyles() {
  if (document.getElementById("fpScopedStyle")) return;
  const style = document.createElement("style");
  style.id = "fpScopedStyle";
  style.textContent = `
    .fp-header-auth {
      display:inline-flex; flex-wrap:wrap; gap:6px; align-items:center;
      margin-left:auto; font-size:12px;
    }
    .fp-header-auth input {
      width:128px; padding:5px 8px; border-radius:8px;
      border:1px solid rgba(148,163,184,.28); background:#0b1220; color:#f8fafc;
    }
    .fp-header-auth button {
      padding:5px 10px; border-radius:8px; cursor:pointer;
      border:1px solid rgba(148,163,184,.28); background:#172338; color:#f8fafc;
    }
    #fpPulseCharts {
      display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr));
      gap:12px; margin-top:12px;
    }
    .fp-pulse-card {
      border:1px solid rgba(148,163,184,.18); border-radius:12px;
      padding:12px; background:rgba(15,23,42,.45);
    }
    .fp-pulse-card h4 { margin:0 0 8px; font-size:13px; font-weight:600; color:#e2e8f0; }
    .fp-bar-track { height:10px; border-radius:999px; background:#1e293b; overflow:hidden; display:flex; margin:6px 0; }
    .fp-muted { color:#94a3b8; font-size:12px; }
  `;
  document.head.appendChild(style);
}

function renderPulseCharts(container) {
  const trips = readJson(KEYS.trips, []);
  const workshops = readJson(KEYS.workshops, []);
  const fuelings = readJson(KEYS.fuelings, []);
  const m = getDashboardMetrics();

  const kmByPlate = {};
  for (const t of trips) {
    const p = (t.placa || "").toUpperCase().trim();
    const km = Number(t.km_rodado) || 0;
    if (p && km > 0) kmByPlate[p] = (kmByPlate[p] || 0) + km;
  }
  const topPlates = Object.entries(kmByPlate).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxKm = Math.max(1, ...topPlates.map(([, v]) => v));

  const custoOficina = workshops.reduce((s, w) => s + (Number(w.custo) || 0), 0);
  const custoComb = fuelings.reduce((s, f) => s + (Number(f.total) || 0), 0);
  const total = custoOficina + custoComb;
  const pctOficina = total > 0 ? Math.round((custoOficina / total) * 100) : 0;
  const pctComb = total > 0 ? 100 - pctOficina : 0;

  const kmHtml = topPlates.length
    ? topPlates.map(([plate, km]) => `
        <div style="margin-bottom:7px;font-size:12px;">
          <div style="display:flex;justify-content:space-between;"><span>${plate}</span><strong>${km} km</strong></div>
          <div class="fp-bar-track"><div style="width:${Math.round((km / maxKm) * 100)}%;background:#38bdf8;"></div></div>
        </div>
      `).join("")
    : `<div class="fp-muted">Sem KM concluído ainda.</div>`;

  const costHtml = total > 0
    ? `
      <div class="fp-bar-track">
        <div style="width:${pctOficina}%;background:#f59e0b;"></div>
        <div style="width:${pctComb}%;background:#22c55e;"></div>
      </div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:#cbd5e1;">
        <span>Oficina: R$ ${custoOficina.toFixed(2)} (${pctOficina}%)</span>
        <span>Combustível: R$ ${custoComb.toFixed(2)} (${pctComb}%)</span>
      </div>
    `
    : `
      <div class="fp-bar-track"></div>
      <div class="fp-muted">Sem custos registrados no modo local.</div>
    `;

  container.innerHTML = `
    <div class="fp-pulse-card">
      <h4>KM por veículo (top 5)</h4>
      ${kmHtml}
    </div>
    <div class="fp-pulse-card">
      <h4>Oficina vs. Combustível</h4>
      ${costHtml}
      <div class="fp-muted" style="margin-top:8px;">
        Abertas: ${m.viagensAbertas} viagem(ns) • ${m.oficinasAbertas} OS
      </div>
    </div>
  `;
}

function mountHeaderAuth(drivers, session) {
  document.getElementById("fpDriverBar")?.remove();
  document.querySelector(".fp-header-auth")?.remove();

  const actionsHost =
    document.querySelector(".header-actions") ||
    document.querySelector("header") ||
    document.body;

  const box = document.createElement("div");
  box.className = "fp-header-auth";
  box.innerHTML = session
    ? `<span>Motorista: <strong>${session.name}</strong></span>
       <button type="button" id="fpLogoutDriver">Sair</button>`
    : `<input id="fpDriverUser" placeholder="Motorista" autocomplete="username">
       <input id="fpDriverPass" type="password" placeholder="Senha" autocomplete="current-password">
       <button type="button" id="fpLoginDriver">Entrar</button>
       <button type="button" id="fpRegisterDriver">Criar</button>`;

  actionsHost.appendChild(box);

  box.querySelector("#fpLogoutDriver")?.addEventListener("click", async () => {
    localStorage.removeItem(KEYS.session);
    window.__FLEET_ACCESS_TOKEN__ = "";
    try {
      const sb = window.supabaseClient || window.sb || window.supabase;
      if (sb?.auth?.signOut) await sb.auth.signOut();
    } catch (_) {}
    location.reload();
  });

  const authAction = async (isRegister) => {
    const user = box.querySelector("#fpDriverUser").value.trim().toLowerCase();
    const pass = box.querySelector("#fpDriverPass").value;
    if (!user || !pass) return;

    const sb = window.supabaseClient || window.sb || window.supabase;
    if (user.includes("@") && sb?.auth) {
      try {
        const res = isRegister
          ? await sb.auth.signUp({ email: user, password: pass })
          : await sb.auth.signInWithPassword({ email: user, password: pass });

        if (res?.error) {
          alert(`Falha no login Supabase: ${res.error.message}`);
          return;
        }

        const sessionData = res?.data?.session;
        if (sessionData?.access_token) {
          window.__FLEET_ACCESS_TOKEN__ = sessionData.access_token;
        }
        const displayName = res?.data?.user?.email || user;
        localStorage.setItem(KEYS.session, JSON.stringify({ user, name: displayName }));
        location.reload();
        return;
      } catch (err) {
        alert(`Erro ao autenticar no Supabase: ${err?.message || err}`);
        return;
      }
    }

    const passHash = await sha256(pass);
    const list = readJson(KEYS.drivers, drivers);

    if (isRegister) {
      if (list.some(d => d.user === user)) return;
      const novo = { user, name: user, passHash };
      list.push(novo);
      localStorage.setItem(KEYS.drivers, JSON.stringify(list));
      localStorage.setItem(KEYS.session, JSON.stringify({ user: novo.user, name: novo.name }));
      location.reload();
      return;
    }

    const found = list.find(d => d.user === user && d.passHash === passHash);
    if (!found) return;
    localStorage.setItem(KEYS.session, JSON.stringify({ user: found.user, name: found.name }));
    location.reload();
  };

  box.querySelector("#fpLoginDriver")?.addEventListener("click", () => authAction(false));
  box.querySelector("#fpRegisterDriver")?.addEventListener("click", () => authAction(true));
}

function syncPulseTab() {
  document.getElementById("fpChartsBox")?.remove();
  const pulseTab = getPulseTabContainer();
  if (!pulseTab) return;

  const loadingNode = [...pulseTab.querySelectorAll("p, div, span")].find(
    el => el.children.length === 0 && (el.textContent || "").includes("Carregando indicadores")
  );
  if (loadingNode) {
    loadingNode.textContent = "Indicadores locais ativos (sem Supabase conectado).";
    loadingNode.classList.add("fp-muted");
  }

  let charts = document.getElementById("fpPulseCharts");
  if (!charts) {
    charts = document.createElement("div");
    charts.id = "fpPulseCharts";
    pulseTab.appendChild(charts);
  }
  charts.hidden = !isPulseActive();
  if (!charts.hidden) {
    renderPulseCharts(charts);
  }
}

async function init() {
  injectScopedStyles();
  const drivers = await ensureDefaultDrivers();
  const qrMap = await loadQrMap();
  const session = readJson(KEYS.session, null);

  mountHeaderAuth(drivers, session);
  syncPulseTab();

  document.addEventListener("click", () => {
    setTimeout(syncPulseTab, 0);
  });

  const plateInput = document.querySelector("#viagemPlaca, #placaViagem, input[name*='placa' i]");
  const kmInput = document.querySelector("#viagemKmInicial, #kmInicial, input[name*='km_inicial' i], input[name*='km_saida' i]");
  const driverInput = document.querySelector("#viagemMotorista, #motoristaViagem, input[name*='motorista' i]");
  if (session && driverInput && !driverInput.value) {
    driverInput.value = session.name;
  }

  document.getElementById("fpQrPlatesList")?.remove();
  const qrDatalist = document.createElement("datalist");
  qrDatalist.id = "fpQrPlatesList";
  qrDatalist.innerHTML = Object.entries(qrMap || {})
    .map(([plate, code]) => `<option value="${plate}">${code}</option>`)
    .join("");
  document.body.appendChild(qrDatalist);

  if (plateInput) {
    plateInput.setAttribute("list", "fpQrPlatesList");
    plateInput.addEventListener("change", () => {
      const vehicles = readJson("fleetpulse_vehicles_v1", []);
      const trips = readJson(KEYS.trips, []);
      const workshops = readJson(KEYS.workshops, []);
      const resolved = resolveVehicleFromQr(plateInput.value, vehicles, qrMap);
      const plate = (resolved?.placa || plateInput.value || "").toUpperCase().trim();
      if (!plate) return;
      plateInput.value = plate;
      if (kmInput) kmInput.value = getLastArrivalKm(plate, trips, vehicles);
      if (hasOpenWorkshop(plate, workshops)) {
        alert(`Atenção: o veículo ${plate} está com OS aberta em oficina.`);
      }
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

