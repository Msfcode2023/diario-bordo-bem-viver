import {
  loadQrMap,
  resolveVehicleFromQr,
  getLastArrivalKm,
  hasOpenWorkshop,
  getDashboardMetrics
} from "./fleet-local-core.js";

function readList(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function hydratePulseCard() {
  const pulseSection = document.querySelector("#tab-pulse, [data-tab='pulse']") || document.body;
  const text = pulseSection.textContent || "";
  if (!text.includes("Carregando indicadores")) return;

  const m = getDashboardMetrics();
  const target = [...document.querySelectorAll("section, div, article")].find(
    el => el.children.length <= 4 && (el.textContent || "").includes("Carregando indicadores")
  );
  if (!target) return;

  target.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
      <div>
        <strong>Pulse • Modo Local</strong>
        <div style="opacity:.75;font-size:13px;">Sem Supabase ativo — dados persistidos no navegador (localStorage)</div>
      </div>
      <div style="display:flex;gap:16px;flex-wrap:wrap;font-size:13px;">
        <span><strong>KM:</strong> ${m.kmTotal.toLocaleString("pt-BR")}</span>
        <span><strong>Viagens abertas:</strong> ${m.viagensAbertas}</span>
        <span><strong>Oficinas abertas:</strong> ${m.oficinasAbertas}</span>
        <span><strong>Custos:</strong> ${(m.custoTotal).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</span>
      </div>
    </div>
  `;
}

async function bindNativeInputs() {
  const qrMap = await loadQrMap();
  const vehicles = readList("fleetpulse_vehicles_v1");
  const trips = readList("fleetpulse_trips_v1");
  const workshops = readList("fleetpulse_workshops_v1");

  const plateInput = document.querySelector("#viagemPlaca, #placaViagem, input[name*='placa' i]");
  const kmInput = document.querySelector("#viagemKmInicial, #kmInicial, input[name*='km_inicial' i], input[name*='km_saida' i]");
  const qrInput = document.querySelector("#viagemQr, input[name*='qr' i]");

  const applyPlate = (raw) => {
    const resolved = resolveVehicleFromQr(raw, vehicles, qrMap);
    const plate = (resolved?.placa || raw || "").toString().trim().toUpperCase();
    if (!plate) return;
    if (plateInput && !plateInput.value) plateInput.value = plate;
    if (kmInput) kmInput.value = getLastArrivalKm(plate, trips, vehicles);
    if (hasOpenWorkshop(plate, workshops)) {
      console.warn(`Veículo ${plate} possui OS aberta em oficina.`);
    }
  };

  qrInput?.addEventListener("change", () => applyPlate(qrInput.value));
  plateInput?.addEventListener("change", () => applyPlate(plateInput.value));
}

function init() {
  document.getElementById("fleetPulseSuite")?.remove();
  document.getElementById("fleetPulseSuiteStyle")?.remove();
  hydratePulseCard();
  bindNativeInputs();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
