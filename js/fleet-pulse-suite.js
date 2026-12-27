import {
  loadQrMap,
  resolveVehicleFromQr,
  getLastArrivalKm,
  hasOpenWorkshop,
  createTrip,
  finishTrip,
  addWorkshopOrder,
  closeWorkshopOrder,
  getDashboardMetrics,
  exportBackupJson,
  importBackupJson
} from "./fleet-local-core.js";

function ensureStyles() {
  if (document.getElementById("fleetPulseSuiteStyle")) return;
  const style = document.createElement("style");
  style.id = "fleetPulseSuiteStyle";
  style.textContent = `
    .fp-grid-kpi { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; margin:14px 0; }
    .fp-kpi { background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:12px 14px; }
    .fp-kpi small { display:block; opacity:.75; font-size:12px; }
    .fp-kpi strong { font-size:20px; display:block; margin-top:4px; }
    .fp-panel { background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.12); border-radius:14px; padding:16px; margin:16px 0; }
    .fp-row { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:10px; margin-bottom:10px; }
    .fp-panel input, .fp-panel select, .fp-panel textarea { width:100%; padding:8px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.18); background:#0f172a; color:#f8fafc; }
    .fp-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
    .fp-btn { padding:8px 12px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#f8fafc; cursor:pointer; }
    .fp-btn.primary { background:#2563eb; border-color:#3b82f6; }
    .fp-btn.ok { background:#15803d; border-color:#22c55e; }
    .fp-table-wrap { overflow-x:auto; margin-top:12px; }
    .fp-table { width:100%; border-collapse:collapse; font-size:13px; }
    .fp-table th, .fp-table td { border-bottom:1px solid rgba(255,255,255,0.1); padding:8px; text-align:left; }
    .fp-badge { padding:2px 8px; border-radius:999px; font-size:11px; background:#334155; }
    .fp-badge.open { background:#92400e; color:#fde68a; }
    .fp-badge.done { background:#14532d; color:#bbf7d0; }
  `;
  document.head.appendChild(style);
}

function readVehiclesFallback() {
  try {
    const local = JSON.parse(localStorage.getItem("fleetpulse_vehicles_v1") || "[]");
    if (Array.isArray(local) && local.length) return local;
  } catch {}
  const select = document.querySelector("select[name*='veiculo' i], select[id*='veiculo' i], #viagemVeiculo, #veiculoSelect");
  if (!select) return [];
  return [...select.options]
    .filter(o => o.value)
    .map(o => ({ placa: o.textContent.trim().split(" ")[0], nome: o.textContent.trim(), km_atual: 0 }));
}

function readTrips() {
  try { return JSON.parse(localStorage.getItem("fleetpulse_trips_v1") || "[]"); } catch { return []; }
}

function readWorkshops() {
  try { return JSON.parse(localStorage.getItem("fleetpulse_workshops_v1") || "[]"); } catch { return []; }
}

function fmtMoney(v) {
  return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString("pt-BR");
}

async function initSuite() {
  ensureStyles();
  const qrMap = await loadQrMap();
  const qrCodesList = Object.entries(qrMap || {});

  const host = document.querySelector("main") || document.body;
  const section = document.createElement("section");
  section.id = "fleetPulseSuite";
  section.className = "fp-panel";
  section.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
      <div>
        <h2 style="margin:0;">Central Operacional • Viagens, QR Code & Oficinas</h2>
        <small style="opacity:.75;">KM inicial puxado automaticamente da última chegada • Bloqueio de saída em oficina</small>
      </div>
      <div class="fp-actions">
        <button type="button" class="fp-btn" id="fpExportJson">Exportar JSON</button>
        <label class="fp-btn" style="margin:0;">Importar JSON <input type="file" id="fpImportJson" accept=".json" hidden></label>
      </div>
    </div>

    <div class="fp-grid-kpi" id="fpKpis"></div>

    <div class="fp-actions" style="margin-bottom:12px;">
      <button type="button" class="fp-btn primary" data-fp-tab="viagens">Viagens & Retornos</button>
      <button type="button" class="fp-btn" data-fp-tab="oficinas">Oficinas & OS</button>
    </div>

    <div id="fpTabViagens">
      <form id="fpTripForm">
        <div class="fp-row">
          <div>
            <label>QR Code / Placa Rápida</label>
            <select id="fpQrSelect">
              <option value="">Selecionar QR cadastrado...</option>
              ${qrCodesList.map(([plate, code]) => `<option value="${code}">${plate} (${code})</option>`).join("")}
            </select>
          </div>
          <div>
            <label>Placa do Veículo</label>
            <input id="fpTripPlaca" placeholder="Ex: SPV5D04" required />
          </div>
          <div>
            <label>Motorista</label>
            <input id="fpTripMotorista" placeholder="Nome do motorista" required />
          </div>
          <div>
            <label>Destino</label>
            <input id="fpTripDestino" placeholder="Cidade / Rota" required />
          </div>
          <div>
            <label>KM Inicial (auto última chegada)</label>
            <input id="fpTripKmSaida" type="number" step="1" min="0" required />
          </div>
        </div>
        <div class="fp-row">
          <div>
            <label>Saída em</label>
            <input id="fpTripSaidaEm" type="datetime-local" />
          </div>
          <div style="grid-column:span 2;">
            <label>Observação</label>
            <input id="fpTripObs" placeholder="Carga, passageiros, conferência..." />
          </div>
        </div>
        <div class="fp-actions">
          <button type="submit" class="fp-btn ok">Registrar Saída</button>
          <button type="button" class="fp-btn" id="fpScanQrBtn">Ler QR pela Câmera</button>
          <span id="fpTripMsg" style="font-size:13px;"></span>
        </div>
      </form>

      <div class="fp-table-wrap">
        <table class="fp-table">
          <thead>
            <tr>
              <th>Placa</th><th>Motorista</th><th>Destino</th><th>Saída</th><th>KM Ini</th><th>KM Fim</th><th>Rodado</th><th>Status</th><th>Ação</th>
            </tr>
          </thead>
          <tbody id="fpTripsBody"></tbody>
        </table>
      </div>
    </div>

    <div id="fpTabOficinas" hidden>
      <form id="fpWorkshopForm">
        <div class="fp-row">
          <div>
            <label>Placa</label>
            <input id="fpWsPlaca" placeholder="Ex: SPW0J16" required />
          </div>
          <div>
            <label>Oficina</label>
            <input id="fpWsOficina" placeholder="Nome da oficina" required />
          </div>
          <div>
            <label>Tipo</label>
            <select id="fpWsTipo">
              <option>Preventiva</option>
              <option>Corretiva</option>
              <option>Pneus</option>
              <option>Elétrica</option>
            </select>
          </div>
          <div>
            <label>KM Entrada</label>
            <input id="fpWsKm" type="number" min="0" />
          </div>
          <div>
            <label>Custo Estimado (R$)</label>
            <input id="fpWsCusto" type="number" step="0.01" min="0" value="0" />
          </div>
        </div>
        <div class="fp-row">
          <div style="grid-column:span 2;">
            <label>Serviço / Defeito</label>
            <input id="fpWsDesc" placeholder="Troca de óleo, pastilhas, revisão..." />
          </div>
        </div>
        <div class="fp-actions">
          <button type="submit" class="fp-btn primary">Abrir OS na Oficina</button>
          <span id="fpWsMsg" style="font-size:13px;"></span>
        </div>
      </form>

      <div class="fp-table-wrap">
        <table class="fp-table">
          <thead>
            <tr>
              <th>Placa</th><th>Oficina</th><th>Tipo</th><th>Entrada</th><th>Retorno</th><th>Custo</th><th>Status</th><th>Ação</th>
            </tr>
          </thead>
          <tbody id="fpWorkshopsBody"></tbody>
        </table>
      </div>
    </div>
  `;
  host.appendChild(section);

  const placaInput = section.querySelector("#fpTripPlaca");
  const kmSaidaInput = section.querySelector("#fpTripKmSaida");
  const qrSelect = section.querySelector("#fpQrSelect");

  function syncKmFromPlate(plate) {
    const clean = String(plate || "").trim().toUpperCase();
    if (!clean) return;
    const vehicles = readVehiclesFallback();
    const trips = readTrips();
    kmSaidaInput.value = getLastArrivalKm(clean, trips, vehicles);
  }

  qrSelect.addEventListener("change", () => {
    if (!qrSelect.value) return;
    const resolved = resolveVehicleFromQr(qrSelect.value, readVehiclesFallback(), qrMap);
    const plate = resolved?.placa || qrSelect.value;
    placaInput.value = plate;
    syncKmFromPlate(plate);
  });

  placaInput.addEventListener("change", () => syncKmFromPlate(placaInput.value));

  section.querySelector("#fpScanQrBtn").addEventListener("click", async () => {
    const msg = section.querySelector("#fpTripMsg");
    if (!("BarcodeDetector" in window) || !navigator.mediaDevices?.getUserMedia) {
      msg.textContent = "Câmera/BarcodeDetector indisponível neste navegador; use o seletor de QR ou digite a placa.";
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.playsInline = true;
      await video.play();
      const detector = new BarcodeDetector({ formats: ["qr_code"] });
      msg.textContent = "Aponte a câmera para o QR Code do veículo...";
      const timer = setInterval(async () => {
        const codes = await detector.detect(video);
        if (codes.length) {
          clearInterval(timer);
          stream.getTracks().forEach(t => t.stop());
          const raw = codes[0].rawValue;
          const resolved = resolveVehicleFromQr(raw, readVehiclesFallback(), qrMap);
          const plate = resolved?.placa || raw;
          placaInput.value = plate;
          syncKmFromPlate(plate);
          msg.textContent = `QR lido: ${plate}`;
        }
      }, 450);
      setTimeout(() => { clearInterval(timer); stream.getTracks().forEach(t => t.stop()); }, 12000);
    } catch (e) {
      msg.textContent = `Falha na câmera: ${e.message}`;
    }
  });

  section.querySelectorAll("[data-fp-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.fpTab;
      section.querySelectorAll("[data-fp-tab]").forEach(b => b.classList.toggle("primary", b === btn));
      section.querySelector("#fpTabViagens").hidden = tab !== "viagens";
      section.querySelector("#fpTabOficinas").hidden = tab !== "oficinas";
    });
  });

  function renderAll() {
    const m = getDashboardMetrics();
    section.querySelector("#fpKpis").innerHTML = `
      <div class="fp-kpi"><small>KM Rodado Total</small><strong>${m.kmTotal.toLocaleString("pt-BR")} km</strong></div>
      <div class="fp-kpi"><small>Viagens em Andamento</small><strong>${m.viagensAbertas}</strong></div>
      <div class="fp-kpi"><small>Veículos em Oficina</small><strong>${m.oficinasAbertas}</strong></div>
      <div class="fp-kpi"><small>Custo Oficinas</small><strong>${fmtMoney(m.custoOficinas)}</strong></div>
      <div class="fp-kpi"><small>Custo Total (Ofic. + Comb.)</small><strong>${fmtMoney(m.custoTotal)}</strong></div>
    `;

    const trips = readTrips();
    section.querySelector("#fpTripsBody").innerHTML = trips.map(t => `
      <tr>
        <td><strong>${t.placa}</strong></td>
        <td>${t.motorista}</td>
        <td>${t.destino}</td>
        <td>${fmtDate(t.saida_em)}</td>
        <td>${t.km_saida}</td>
        <td>${t.km_chegada ?? "-"}</td>
        <td>${t.km_rodado ?? 0} km</td>
        <td><span class="fp-badge ${t.status === "Concluída" ? "done" : "open"}">${t.status}</span></td>
        <td>${t.status !== "Concluída" ? `<button type="button" class="fp-btn ok" data-finish-trip="${t.id}" data-min-km="${t.km_saida}">Registrar Retorno</button>` : "-"}</td>
      </tr>
    `).join("") || `<tr><td colspan="9">Nenhuma viagem registrada.</td></tr>`;

    const workshops = readWorkshops();
    section.querySelector("#fpWorkshopsBody").innerHTML = workshops.map(w => `
      <tr>
        <td><strong>${w.placa}</strong></td>
        <td>${w.oficina}</td>
        <td>${w.tipo}</td>
        <td>${fmtDate(w.entrada_em)}</td>
        <td>${w.saida_em ? fmtDate(w.saida_em) : "-"}</td>
        <td>${fmtMoney(w.custo)}</td>
        <td><span class="fp-badge ${w.status === "Concluída" ? "done" : "open"}">${w.status}</span></td>
        <td>${w.status !== "Concluída" ? `<button type="button" class="fp-btn" data-close-ws="${w.id}">Concluir OS</button>` : "-"}</td>
      </tr>
    `).join("") || `<tr><td colspan="8">Nenhuma OS de oficina registrada.</td></tr>`;
  }

  section.querySelector("#fpTripForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const msg = section.querySelector("#fpTripMsg");
    try {
      const trip = createTrip({
        placa: placaInput.value,
        motorista: section.querySelector("#fpTripMotorista").value,
        destino: section.querySelector("#fpTripDestino").value,
        km_saida: kmSaidaInput.value,
        saida_em: section.querySelector("#fpTripSaidaEm").value || new Date().toISOString(),
        observacao: section.querySelector("#fpTripObs").value
      });
      msg.textContent = `Saída registrada para ${trip.placa} (KM inicial ${trip.km_saida}).`;
      e.target.reset();
      renderAll();
    } catch (err) {
      msg.textContent = err.message;
    }
  });

  section.querySelector("#fpWorkshopForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const msg = section.querySelector("#fpWsMsg");
    const plate = section.querySelector("#fpWsPlaca").value.trim().toUpperCase();
    const workshops = readWorkshops();
    if (hasOpenWorkshop(plate, workshops)) {
      msg.textContent = `Já existe OS aberta para ${plate}.`;
      return;
    }
    addWorkshopOrder({
      placa: plate,
      oficina: section.querySelector("#fpWsOficina").value,
      tipo: section.querySelector("#fpWsTipo").value,
      km_entrada: section.querySelector("#fpWsKm").value,
      custo: section.querySelector("#fpWsCusto").value,
      descricao: section.querySelector("#fpWsDesc").value
    });
    msg.textContent = `OS aberta para ${plate}.`;
    e.target.reset();
    renderAll();
  });

  section.addEventListener("click", (e) => {
    const tripBtn = e.target.closest("[data-finish-trip]");
    if (tripBtn) {
      const minKm = Number(tripBtn.dataset.minKm || 0);
      const kmFim = prompt(`Informe o KM de retorno (mínimo ${minKm}):`, String(minKm));
      if (kmFim === null) return;
      const ocorrencia = prompt("Ocorrência no retorno (opcional):", "") || "";
      try {
        finishTrip(tripBtn.dataset.finishTrip, { km_chegada: Number(kmFim), ocorrencia });
        renderAll();
      } catch (err) {
        alert(err.message);
      }
      return;
    }

    const wsBtn = e.target.closest("[data-close-ws]");
    if (wsBtn) {
      const custoFinal = prompt("Custo final da OS (R$, deixe vazio para manter):", "");
      if (custoFinal === null) return;
      closeWorkshopOrder(wsBtn.dataset.closeWs, custoFinal === "" ? {} : { custo: Number(custoFinal) });
      renderAll();
    }
  });

  section.querySelector("#fpExportJson").addEventListener("click", () => {
    const blob = new Blob([exportBackupJson()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fleetpulse-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  section.querySelector("#fpImportJson").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    importBackupJson(await file.text());
    renderAll();
  });

  renderAll();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSuite);
} else {
  initSuite();
}
