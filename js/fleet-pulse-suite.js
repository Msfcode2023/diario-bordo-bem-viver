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
  queueMicrotask(() => renderTripEntryForms(document.getElementById('fleetPulseSuiteCard') || document.body));
  queueMicrotask(() => syncPulseBadgeWithSupabase(document.getElementById('fleetPulseSuiteCard') || document.body, typeof trips !== 'undefined' ? trips : []));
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
        <strong data-pulse-title>Pulse • Modo Local</strong>
        <div data-pulse-sub style="opacity:.75;font-size:13px;">Sem Supabase ativo — dados persistidos no navegador (localStorage)</div>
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

async function syncPulseBadgeWithSupabase(cardEl, localRows) {
  if (!cardEl) return;
  try {
    const bridge = await import('./supabase-bridge.js');
    if (typeof bridge.fetchPanelView !== 'function') return;
    const res = await bridge.fetchPanelView(undefined, localRows);
    if (res && res.ok && res.source === 'supabase') {
      const titleEl = cardEl.querySelector('[data-pulse-title]');
      const subEl = cardEl.querySelector('[data-pulse-sub]');
      if (titleEl) titleEl.textContent = 'Pulse • Supabase (Cloud)';
      if (subEl) subEl.textContent = `Conectado ao Supabase (${Array.isArray(res.rows) ? res.rows.length : 0} veículos)`;
    }
  } catch (_) {
    // Mantém o estado local silenciosamente em modo offline
  }
}

function renderTripEntryForms(container) {
  if (!container || container.querySelector('#fleetPulseTripForms')) return;
  const wrap = document.createElement('section');
  wrap.id = 'fleetPulseTripForms';
  wrap.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;margin-top:16px;';
  wrap.innerHTML = `
    <form id="formTripDeparture" style="border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:16px;display:grid;gap:10px;">
      <strong>Registrar Saída de Viagem</strong>
      <label style="display:none" aria-hidden="true">Veículo <select name="veiculo_codigo"></select></label>
      <label>Condutor <input type="text" name="condutor_nome" placeholder="Nome do condutor" required /></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <label>Saída (data/hora) <input type="datetime-local" name="saida_em" required /></label>
        <label>KM saída <input type="number" step="0.1" min="0" name="km_saida" required /></label>
      </div>
      <label>Destino <input type="text" name="destino" placeholder="Origem -> Destino" required /></label>
      <label>Finalidade <input type="text" name="finalidade" placeholder="Ex.: Entrega, plantão, vistoria" required /></label>
      <fieldset style="border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:8px 10px;display:flex;flex-wrap:wrap;gap:10px;font-size:13px;">
        <legend>Checklist saída</legend>
        <label><input type="checkbox" name="chk_pneus" /> Pneus</label>
        <label><input type="checkbox" name="chk_oleo" /> Óleo/fluidos</label>
        <label><input type="checkbox" name="chk_luzes" /> Luzes/freios</label>
        <label><input type="checkbox" name="chk_docs" /> Documentos</label>
      </fieldset>
      <label>Observações <textarea name="observacoes" rows="2" placeholder="Opcional"></textarea></label>
      <button type="submit">Salvar saída</button>
    </form>
    <form id="formTripReturn" style="border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:16px;display:grid;gap:10px;">
      <strong>Registrar Retorno de Viagem</strong>
      <label>Viagem em andamento <select name="viagem_id" required></select></label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <label>Retorno (data/hora) <input type="datetime-local" name="retorno_em" required /></label>
        <label>KM retorno <input type="number" step="0.1" min="0" name="km_retorno" required /></label>
      </div>
      <fieldset style="border:1px solid rgba(255,255,255,.1);border-radius:8px;padding:8px 10px;display:flex;flex-wrap:wrap;gap:10px;font-size:13px;">
        <legend>Checklist retorno</legend>
        <label><input type="checkbox" name="chk_ret_pneus" /> Pneus ok</label>
        <label><input type="checkbox" name="chk_avarias" /> Avarias</label>
        <label><input type="checkbox" name="chk_limpeza" /> Limpeza ok</label>
      </fieldset>
      <label>Observações do retorno <textarea name="observacoes_retorno" rows="2" placeholder="Opcional"></textarea></label>
      <button type="submit">Confirmar retorno</button>
    </form>
  `;
  container.appendChild(wrap);
  populateTripFormSelects(wrap);
  bindTripFormEvents(wrap);
  attachQrScannerControls(wrap);
}

function populateTripFormSelects(wrap) {
  const vehSelect = wrap.querySelector('#formTripDeparture select[name="veiculo_codigo"]');
  const tripSelect = wrap.querySelector('#formTripReturn select[name="viagem_id"]');
  const vehicles = typeof readList === 'function' ? readList('fleetpulse_vehicles_v1') : [];
  const trips = typeof readList === 'function' ? readList('fleetpulse_trips_v1') : [];
  if (vehSelect) {
    vehSelect.innerHTML = '<option value="">Selecione...</option>' + vehicles.map(v => {
      const code = v.codigo || v.code || v.id || '';
      const label = [code, v.placa || v.plate, v.modelo || v.model].filter(Boolean).join(' — ');
      return `<option value="${code}">${label}</option>`;
    }).join('');
  }
  if (tripSelect) {
    const openTrips = trips.filter(t => t && (t.status === 'em_andamento' || t.status === 'aberta' || !t.retorno_em));
    tripSelect.innerHTML = '<option value="">Selecione viagem aberta...</option>' + openTrips.map(t => {
      const code = t.veiculo_codigo || t.vehicleCode || '';
      const dest = t.destino || t.destination || '';
      return `<option value="${t.id || ''}">${code} — ${dest}</option>`;
    }).join('');
  }
}

function bindTripFormEvents(wrap) {
  const depForm = wrap.querySelector('#formTripDeparture');
  const retForm = wrap.querySelector('#formTripReturn');
  depForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(depForm);
    const kmSaida = Number(fd.get('km_saida'));
    const payload = {
      id: 'VG-' + Date.now(),
      veiculo_codigo: String(fd.get('veiculo_codigo') || ''),
      condutor_nome: String(fd.get('condutor_nome') || '').trim(),
      status: 'em_andamento',
      saida_em: String(fd.get('saida_em') || ''),
      retorno_em: null,
      km_saida: kmSaida,
      km_retorno: null,
      destino: String(fd.get('destino') || '').trim(),
      finalidade: String(fd.get('finalidade') || '').trim(),
      checklist_saida: {
        pneus: fd.has('chk_pneus'),
        oleo: fd.has('chk_oleo'),
        luzes: fd.has('chk_luzes'),
        documentos: fd.has('chk_docs')
      },
      observacoes: String(fd.get('observacoes') || '').trim()
    };
    if (!payload.veiculo_codigo || Number.isNaN(kmSaida)) return;
    const trips = typeof readList === 'function' ? readList('fleetpulse_trips_v1') : [];
    trips.unshift(payload);
    localStorage.setItem('fleetpulse_trips_v1', JSON.stringify(trips));
    window.dispatchEvent(new CustomEvent('fleetpulse:trip-submit', { detail: { type: 'departure', record: payload } }));
    depForm.reset();
    populateTripFormSelects(wrap);
  });
  retForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(retForm);
    const tripId = String(fd.get('viagem_id') || '');
    const kmRetorno = Number(fd.get('km_retorno'));
    const retornoEm = String(fd.get('retorno_em') || '');
    const trips = typeof readList === 'function' ? readList('fleetpulse_trips_v1') : [];
    const idx = trips.findIndex(t => String(t.id) === tripId);
    if (idx === -1) return;
    const kmSaida = Number(trips[idx].km_saida ?? trips[idx].kmStart ?? 0);
    if (Number.isNaN(kmRetorno) || kmRetorno < kmSaida) return;
    const saidaRef = trips[idx].saida_em || trips[idx].departureAt;
    if (saidaRef && retornoEm && new Date(retornoEm) < new Date(saidaRef)) return;
    trips[idx] = {
      ...trips[idx],
      status: 'concluida',
      retorno_em: retornoEm,
      km_retorno: kmRetorno,
      km: Math.max(0, kmRetorno - kmSaida),
      checklist_retorno: {
        pneus: fd.has('chk_ret_pneus'),
        avarias: fd.has('chk_avarias'),
        limpeza: fd.has('chk_limpeza')
      },
      observacoes_retorno: String(fd.get('observacoes_retorno') || '').trim()
    };
    localStorage.setItem('fleetpulse_trips_v1', JSON.stringify(trips));
    window.dispatchEvent(new CustomEvent('fleetpulse:trip-submit', { detail: { type: 'return', record: trips[idx] } }));
    retForm.reset();
    populateTripFormSelects(wrap);
  });
}

function parseBemViverQr(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const parts = text.split('|').map(s => s.trim());
  if (parts.length >= 3 && parts[0].toUpperCase() === 'BEMVIVER') {
    return { prefix: parts[0].toUpperCase(), placa: parts[1].toUpperCase(), codigo: parts[2].toUpperCase() };
  }
  const codeMatch = text.match(/VEICULO_\d+/i);
  return { prefix: 'BEMVIVER', placa: '', codigo: codeMatch ? codeMatch[0].toUpperCase() : text.toUpperCase() };
}

function applyQrToTripForms(wrap, parsed) {
  if (!wrap || !parsed) return;
  const depForm = wrap.querySelector('#formTripDeparture');
  const retForm = wrap.querySelector('#formTripReturn');
  const vehSelect = depForm?.querySelector('select[name="veiculo_codigo"]');
  if (vehSelect) {
    const opts = Array.from(vehSelect.options);
    const match = opts.find(o => o.value.toUpperCase() === parsed.codigo || o.textContent.toUpperCase().includes(parsed.placa));
    if (match) {
      vehSelect.value = match.value;
      vehSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  const tripSelect = retForm?.querySelector('select[name="viagem_id"]');
  if (tripSelect) {
    const openOpt = Array.from(tripSelect.options).find(o => o.value && o.textContent.toUpperCase().includes(parsed.codigo));
    if (openOpt) {
      tripSelect.value = openOpt.value;
      tripSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

function attachQrScannerControls(wrap) {
  if (!wrap || wrap.querySelector('#fleetPulseQrScanner')) return;
  const bar = document.createElement('div');
  bar.id = 'fleetPulseQrScanner';
  bar.style.cssText = 'grid-column:1/-1;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:12px 16px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;';
  bar.innerHTML = `
    <strong>QR da Frota:</strong>
    <button type="button" id="btnQrCameraStart">Ler QR pela câmera</button>
    <button type="button" id="btnQrCameraStop" disabled>Parar câmera</button>
    <label style="cursor:pointer;">Foto do QR <input type="file" id="inputQrImage" accept="image/*" capture="environment" /></label>
    <span id="qrScanStatus" style="font-size:13px;opacity:.85;">Aguardando leitura (BEMVIVER|PLACA|CODIGO)</span>
    <video id="qrScanVideo" playsinline muted style="display:none;width:100%;max-width:360px;border-radius:8px;border:1px solid rgba(255,255,255,.2);"></video>
  `;
  wrap.prepend(bar);

  const statusEl = bar.querySelector('#qrScanStatus');
  const videoEl = bar.querySelector('#qrScanVideo');
  const btnStart = bar.querySelector('#btnQrCameraStart');
  const btnStop = bar.querySelector('#btnQrCameraStop');
  const fileInput = bar.querySelector('#inputQrImage');
  let stream = null;
  let rafId = null;

  const stopCamera = () => {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (stream) stream.getTracks().forEach(t => t.stop());
    stream = null;
    videoEl.style.display = 'none';
    btnStart.disabled = false;
    btnStop.disabled = true;
  };

  const handleDecoded = (raw) => {
    const parsed = parseBemViverQr(raw);
    if (!parsed) return;
    applyQrToTripForms(wrap, parsed);
    statusEl.textContent = `Lido: ${parsed.codigo}${parsed.placa ? ' (' + parsed.placa + ')' : ''}`;
    stopCamera();
  };

  btnStart?.addEventListener('click', async () => {
    try {
      if (!('BarcodeDetector' in window)) {
        statusEl.textContent = 'BarcodeDetector indisponível neste navegador; use Foto do QR.';
        return;
      }
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      videoEl.srcObject = stream;
      videoEl.style.display = 'block';
      await videoEl.play();
      btnStart.disabled = true;
      btnStop.disabled = false;
      statusEl.textContent = 'Aponte a câmera para o QR Code...';
      const tick = async () => {
        if (!stream) return;
        try {
          const codes = await detector.detect(videoEl);
          if (codes && codes.length) { handleDecoded(codes[0].rawValue); return; }
        } catch (_) {}
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch (err) {
      statusEl.textContent = `Falha na câmera: ${err?.message || err}`;
      stopCamera();
    }
  });

  btnStop?.addEventListener('click', stopCamera);

  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      if (!('BarcodeDetector' in window)) {
        statusEl.textContent = 'Leitura de imagem indisponível neste navegador.';
        return;
      }
      const bitmap = await createImageBitmap(file);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const codes = await detector.detect(bitmap);
      if (codes && codes.length) handleDecoded(codes[0].rawValue);
      else statusEl.textContent = 'Nenhum QR Code encontrado na foto.';
    } catch (err) {
      statusEl.textContent = `Falha ao ler foto: ${err?.message || err}`;
    }
  });
}
