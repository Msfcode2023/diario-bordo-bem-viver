import {
  loadQrMap,
  resolveVehicleFromQr,
  getLastArrivalKm,
  hasOpenWorkshop,
  createTrip,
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

function renderSvgCharts(container) {
  const trips = readJson(KEYS.trips, []);
  const workshops = readJson(KEYS.workshops, []);
  const fuelings = readJson(KEYS.fuelings, []);

  const kmByPlate = {};
  for (const t of trips) {
    const p = (t.placa || "SEM-PLACA").toUpperCase();
    kmByPlate[p] = (kmByPlate[p] || 0) + (Number(t.km_rodado) || 0);
  }
  const entries = Object.entries(kmByPlate).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxKm = Math.max(1, ...entries.map(([, v]) => v));

  const custoOficina = workshops.reduce((s, w) => s + (Number(w.custo) || 0), 0);
  const custoComb = fuelings.reduce((s, f) => s + (Number(f.total) || 0), 0);
  const totalCusto = Math.max(1, custoOficina + custoComb);
  const pctOficina = Math.round((custoOficina / totalCusto) * 100);

  const barsSvg = entries.length
    ? entries.map(([plate, km], i) => {
        const y = 24 + i * 34;
        const w = Math.max(8, Math.round((km / maxKm) * 240));
        return `
          <text x="0" y="${y + 14}" fill="#cbd5e1" font-size="12">${plate}</text>
          <rect x="82" y="${y}" width="${w}" height="20" rx="4" fill="#38bdf8" />
          <text x="${90 + w}" y="${y + 14}" fill="#f8fafc" font-size="12">${km} km</text>
        `;
      }).join("")
    : `<text x="0" y="45" fill="#94a3b8" font-size="13">Sem KM concluído ainda</text>`;

  container.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px;margin-top:12px;">
      <div style="border:1px solid rgba(148,163,184,.25);border-radius:12px;padding:12px;">
        <div style="font-size:13px;opacity:.85;margin-bottom:6px;">KM por veículo (top 5)</div>
        <svg viewBox="0 0 400 ${Math.max(90, 28 + entries.length * 34)}" style="width:100%;height:auto;">${barsSvg}</svg>
      </div>
      <div style="border:1px solid rgba(148,163,184,.25);border-radius:12px;padding:12px;">
        <div style="font-size:13px;opacity:.85;margin-bottom:6px;">Custos: Oficina vs. Combustível</div>
        <svg viewBox="0 0 360 110" style="width:100%;height:auto;">
          <rect x="0" y="18" width="360" height="24" rx="6" fill="#22c55e" />
          <rect x="0" y="18" width="${Math.round((pctOficina / 100) * 360)}" height="24" rx="6" fill="#f59e0b" />
          <text x="0" y="68" fill="#fde68a" font-size="12">Oficina: R$ ${custoOficina.toFixed(2)} (${pctOficina}%)</text>
          <text x="0" y="90" fill="#bbf7d0" font-size="12">Combustível: R$ ${custoComb.toFixed(2)} (${100 - pctOficina}%)</text>
        </svg>
      </div>
    </div>
  `;
}

async function init() {
  const drivers = await ensureDefaultDrivers();
  const qrMap = await loadQrMap();
  const session = readJson(KEYS.session, null);

  const bar = document.createElement("div");
  bar.id = "fpDriverBar";
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 12px;margin:10px 0;border:1px solid rgba(148,163,184,.25);border-radius:12px;";
  bar.innerHTML = session
    ? `<span>Motorista ativo: <strong>${session.name}</strong> (${session.user})</span>
       <button type="button" id="fpLogoutDriver">Trocar motorista</button>`
    : `<input id="fpDriverUser" placeholder="Usuário (ex: motorista1)" style="padding:6px 8px;">
       <input id="fpDriverPass" type="password" placeholder="Senha" style="padding:6px 8px;">
       <button type="button" id="fpLoginDriver">Entrar (Motorista)</button>
       <button type="button" id="fpRegisterDriver">Cadastrar motorista</button>
       <span id="fpDriverMsg" style="font-size:12px;"></span>`;

  const host = document.querySelector("main") || document.body;
  host.prepend(bar);

  const metrics = getDashboardMetrics();
  const chartsBox = document.createElement("div");
  chartsBox.id = "fpChartsBox";
  chartsBox.innerHTML = `<div style="font-size:12px;opacity:.8;">Resumo: ${metrics.viagensAbertas} viagem(ns) aberta(s) • ${metrics.oficinasAbertas} OS aberta(s)</div>`;
  bar.insertAdjacentElement("afterend", chartsBox);
  renderSvgCharts(chartsBox);

  bar.querySelector("#fpLogoutDriver")?.addEventListener("click", () => {
    localStorage.removeItem(KEYS.session);
    location.reload();
  });

  const authAction = async (isRegister) => {
    const user = bar.querySelector("#fpDriverUser").value.trim().toLowerCase();
    const pass = bar.querySelector("#fpDriverPass").value;
    const msg = bar.querySelector("#fpDriverMsg");
    if (!user || !pass) {
      msg.textContent = "Informe usuário e senha.";
      return;
    }
    const passHash = await sha256(pass);
    const list = readJson(KEYS.drivers, drivers);
    if (isRegister) {
      if (list.some(d => d.user === user)) {
        msg.textContent = "Usuário já existe.";
        return;
      }
      const novo = { user, name: user, passHash };
      list.push(novo);
      localStorage.setItem(KEYS.drivers, JSON.stringify(list));
      localStorage.setItem(KEYS.session, JSON.stringify({ user: novo.user, name: novo.name }));
      location.reload();
      return;
    }
    const found = list.find(d => d.user === user && d.passHash === passHash);
    if (!found) {
      msg.textContent = "Login ou senha inválidos.";
      return;
    }
    localStorage.setItem(KEYS.session, JSON.stringify({ user: found.user, name: found.name }));
    location.reload();
  };

  bar.querySelector("#fpLoginDriver")?.addEventListener("click", () => authAction(false));
  bar.querySelector("#fpRegisterDriver")?.addEventListener("click", () => authAction(true));

  // Autocompletar QR + KM inicial na aba de viagem existente
  const plateInput = document.querySelector("#viagemPlaca, #placaViagem, input[name*='placa' i]");
  const kmInput = document.querySelector("#viagemKmInicial, #kmInicial, input[name*='km_inicial' i], input[name*='km_saida' i]");
  const driverInput = document.querySelector("#viagemMotorista, #motoristaViagem, input[name*='motorista' i]");
  if (session && driverInput && !driverInput.value) {
    driverInput.value = session.name;
  }

  const qrDatalist = document.createElement("datalist");
  qrDatalist.id = "fpQrPlatesList";
  qrDatalist.innerHTML = Object.entries(qrMap || {})
    .map(([plate, code]) => `<option value="${plate}">${code}</option>`)
    .join("");
  document.body.appendChild(qrDatalist);

  if (plateInput) {
    plateInput.setAttribute("list", "fpQrPlatesList");
    const sync = () => {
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
    };
    plateInput.addEventListener("change", sync);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
