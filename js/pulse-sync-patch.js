(() => {
  if (window.__pulseSyncPatchV1) return;
  window.__pulseSyncPatchV1 = true;

  const PROJECT_REF = "aigtimkrxaguyvdegxnj";
  const cache = { viagens: null, abastecimentos: null, veiculos: null, oficina: null };

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const captureJson = (url, data) => {
    if (!Array.isArray(data)) return;
    if (url.includes("/rest/v1/viagens")) cache.viagens = data;
    else if (url.includes("/rest/v1/abastecimentos")) cache.abastecimentos = data;
    else if (url.includes("/rest/v1/veiculos")) cache.veiculos = data;
    else if (/\/rest\/v1\/(oficina|os|manutencoes)/.test(url)) cache.oficina = data;
  };

  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
    const res = await origFetch(input, init);

    if (res.ok && method === "GET" && url.includes(`${PROJECT_REF}.supabase.co/rest/v1/`)) {
      res.clone().json().then((d) => {
        captureJson(url, d);
        scheduleSync();
      }).catch(() => {});
    }
    return res;
  };

    const syncPulseTextFallback = () => {
    const resumo = document.getElementById("pulseResumo");
    const abast = Array.isArray(cache.abastecimentos) ? cache.abastecimentos : [];
    const viagens = Array.isArray(cache.viagens) ? cache.viagens : [];
    const veics = Array.isArray(cache.veiculos) ? cache.veiculos : [];

    // Expõe caches para loadLocalTrips() e bloqueio de saída
    if (viagens.length) window.__fleetPulseViagensCache = viagens;
    if (abast.length) window.__fleetPulseAbastCache = abast;
    if (veics.length) window.__fleetPulseVeiculosCache = veics;

    if (resumo && (abast.length || viagens.length)) {
      const ativos = veics.filter((v) => (v.status || "ativo") === "ativo").length || veics.length;
      const totalComb = abast.reduce((acc, r) => acc + (num(r.total) || num(r.litros) * (num(r.valor_litro) || num(r.preco_litro))), 0);
      const kmViagens = viagens.reduce((acc, v) => {
        const ini = num(v.km_saida);
        const fim = num(v.km_chegada ?? v.km_retorno);
        return acc + (fim > ini ? fim - ini : 0);
      }, 0);
      resumo.textContent =
        `Veículos ativos: ${ativos} de ${veics.length || ativos} • ` +
        `Abastecimentos carregados: ${abast.length} (R$ ${totalComb.toFixed(2)}) • ` +
        `Viagens: ${viagens.length} (${kmViagens.toFixed(1)} km)`;
    }

    if (typeof window.buildPulseDashboard === "function") {
      try { window.buildPulseDashboard(); } catch (_) {}
    }
  };

  let timer = null;
  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(syncPulseTextFallback, 180);
  };

  window.addEventListener("fleetpulse:pulse-refresh", scheduleSync);
  document.addEventListener("DOMContentLoaded", () => setTimeout(scheduleSync, 500));
})();

(() => {
  if (window.__pulseChartsBridgeInstalled) return;
  window.__pulseChartsBridgeInstalled = true;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const plate = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const hydratePulse = () => {
    const trips = Array.isArray(window.__fleetPulseViagensCache) ? window.__fleetPulseViagensCache : [];
    const fuels = Array.isArray(window.__fleetPulseAbastCache) ? window.__fleetPulseAbastCache : (window.__FLEET_ABASTECIMENTOS__ || []);
    const osList = Array.isArray(window.__fleetPulseOsCache) ? window.__fleetPulseOsCache : (window.__FLEET_OS__ || []);
    const kmByPlate = {};
    let totalKm = 0;
    for (const t of trips) {
      const kmIni = num(t.km_saida ?? t.km_inicial ?? t.hodometro_saida);
      const kmFim = num(t.km_chegada ?? t.km_final ?? t.hodometro_chegada);
      const dist = num(t.distancia_km ?? t.km_percorrido ?? (kmFim > kmIni ? kmFim - kmIni : 0));
      const pl = plate(t.veiculo_placa || t.placa || t.veiculo_id);
      if (dist > 0) {
        totalKm += dist;
        if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + dist;
      }
    }
    let fuelCost = 0;
    const litersByPlate = {};
    for (const f of fuels) {
      const litros = num(f.litros ?? f.volume ?? f.quantidade);
      const total = num(f.valor_total ?? f.total ?? (litros * num(f.preco_litro ?? f.valor_litro)));
      const pl = plate(f.veiculo_placa || f.placa || f.veiculo_id);
      fuelCost += total;
      if (pl) litersByPlate[pl] = (litersByPlate[pl] || 0) + litros;
    }
    let osCost = 0;
    for (const o of osList) {
      osCost += num(o.valor_total ?? o.custo_total ?? o.valor ?? o.custo);
    }
    window.__fleetPulseMetrics = {
      tripsCount: trips.length,
      totalKm,
      fuelCost,
      osCost,
      osCount: osList.length,
      kmByPlate,
      litersByPlate
    };
    const pulseTab = document.getElementById("tabPulse") || document.querySelector("[data-tab='pulse'], #pulseSection");
    if (pulseTab && pulseTab.offsetParent !== null) {
      document.querySelectorAll("*").forEach((el) => {
        if (el.children.length > 0) return;
        const txt = (el.textContent || "").trim();
        if (txt === "0.0 km" && totalKm > 0) el.textContent = `${totalKm.toFixed(1)} km`;
        if (txt === "R$ 0.00" && el.closest(".card, .kpi, [class*='kpi']") && /combust/i.test(el.parentElement?.textContent || "") && fuelCost > 0) {
          el.textContent = `R$ ${fuelCost.toFixed(2)}`;
        }
      });
    }
  };
  window.addEventListener("fleetpulse:pulse-refresh", () => setTimeout(hydratePulse, 120));
  setTimeout(hydratePulse, 1000);
})();


(() => {
  if (window.__pulseRealSourcesWired) return;
  window.__pulseRealSourcesWired = true;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const norm = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const readOs = () => {
    try {
      const raw = localStorage.getItem("bem_viver_oficina_os_v1");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    } catch { return []; }
  };
  const syncRealPulse = () => {
    const vehicles = Array.isArray(window.__FLEET_VEICULOS__) ? window.__FLEET_VEICULOS__ : [];
    const trips = Array.isArray(window.__FLEET_VIAGENS__) ? window.__FLEET_VIAGENS__ : (window.__fleetPulseViagensCache || []);
    const fuels = Array.isArray(window.__FLEET_ABAST__) ? window.__FLEET_ABAST__ : [];
    const osList = readOs();
    const kmByPlate = {};
    let totalKm = 0;
    for (const t of trips) {
      const kmIni = num(t.km_saida ?? t.km_inicial ?? t.hodometro_saida);
      const kmFim = num(t.km_chegada ?? t.km_final ?? t.hodometro_chegada);
      const dist = num(t.distancia_km ?? t.km_percorrido ?? (kmFim > kmIni ? kmFim - kmIni : 0));
      const pl = norm(t.veiculo_placa || t.placa || t.veiculo_id);
      if (dist > 0) { totalKm += dist; if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + dist; }
    }
    let fuelCost = 0, fuelLiters = 0;
    const litersByPlate = {};
    for (const f of fuels) {
      const l = num(f.litros ?? f.volume ?? f.quantidade);
      const tot = num(f.total ?? f.valor_total ?? (l * num(f.valor_litro ?? f.preco_litro)));
      const pl = norm(f.veiculo_placa || f.placa || f.veiculo_id);
      fuelLiters += l; fuelCost += tot;
      if (pl) litersByPlate[pl] = (litersByPlate[pl] || 0) + l;
    }
    let osCost = 0;
    for (const o of osList) osCost += num(o.valor_total ?? o.custo_total ?? o.valor ?? o.custo);
    window.__fleetPulseMetrics = {
      vehiclesCount: vehicles.length, tripsCount: trips.length, totalKm,
      fuelCount: fuels.length, fuelCost, fuelLiters, osCount: osList.length, osCost,
      kmByPlate, litersByPlate
    };
    const textNodes = [...document.querySelectorAll("div, span, p, h1, h2, h3, strong, td")].filter((el) => el.children.length === 0);
    for (const el of textNodes) {
      const txt = (el.textContent || "").trim();
      if (txt === "0.0 km" && totalKm > 0) el.textContent = `${totalKm.toFixed(1)} km`;
      if (txt === "R$ 0.00" && fuelCost > 0 && el.closest(".card, [class*='card'], [class*='kpi']")?.textContent?.match(/combust/i)) {
        el.textContent = `R$ ${fuelCost.toFixed(2)}`;
      }
      if (/^R\$ 0\.00 \(0\)$/.test(txt) && osList.length > 0) {
        el.textContent = `R$ ${osCost.toFixed(2)} (${osList.length})`;
      }
    }
  };
  window.addEventListener("fleetpulse:pulse-refresh", () => setTimeout(syncRealPulse, 150));
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, [role=tab]")) setTimeout(syncRealPulse, 250);
  }, true);
  setTimeout(syncRealPulse, 900);
  setTimeout(syncRealPulse, 2200);
})();


(() => {
  if (window.__pulseDomHydratorV1) return;
  window.__pulseDomHydratorV1 = true;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const plate = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const parseFooter = () => {
    const bodyTxt = document.body ? document.body.innerText : "";
    const kmMatch = bodyTxt.match(/Viagens:\s*\d+\s*\(([0-9.,]+)\s*km\)/i);
    const totalKm = kmMatch ? num(kmMatch[1]) : 0;
    const kmByPlate = {};
    const litersByPlate = {};
    const plates = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
    document.querySelectorAll("table tbody tr").forEach((tr) => {
      const cells = [...tr.children].map((td) => (td.textContent || "").trim());
      const rowTxt = cells.join(" ");
      const plMatch = rowTxt.toUpperCase().match(/\b(SPV5D04|SPV5D33|SPW0J16|SQB2D99)\b/);
      const pl = plMatch ? plate(plMatch[1]) : "";
      const kmCell = cells.find((c) => /km/i.test(c) || /^\d+[.,]?\d*$/.test(c));
      if (pl && kmCell) {
        const v = num(kmCell);
        if (v > 0 && v < 50000) kmByPlate[pl] = (kmByPlate[pl] || 0) + v;
      }
    });
    return { totalKm, kmByPlate, litersByPlate, plates };
  };
  const applyHydration = () => {
    const { totalKm, kmByPlate, plates } = parseFooter();
    const m = window.__fleetPulseMetrics || {};
    const effectiveKm = Math.max(totalKm, num(m.totalKm));
    // 1) KPI KM percorrido
    if (effectiveKm > 0) {
      [...document.querySelectorAll("div, span, p, h1, h2, h3, strong")].forEach((el) => {
        if (el.children.length === 0 && (el.textContent || "").trim() === "0.0 km") {
          el.textContent = `${effectiveKm.toFixed(1)} km`;
        }
      });
    }
    // 2) Barras/colunas simples se existirem valores por placa
    const maxKm = Math.max(1, ...plates.map((p) => kmByPlate[p] || 0));
    plates.forEach((pl) => {
      const val = kmByPlate[pl] || 0;
      if (!val) return;
      document.querySelectorAll("[data-plate], [data-veiculo]").forEach((node) => {
        if (plate(node.getAttribute("data-plate") || node.getAttribute("data-veiculo")) === pl) {
          if (node.style && "width" in node.style && node.className.match(/bar|fill|progress/i)) {
            node.style.width = `${Math.min(100, (val / maxKm) * 100)}%`;
          }
        }
      });
    });
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, [role=tab]")) setTimeout(applyHydration, 300);
  }, true);
  setTimeout(applyHydration, 900);
  setTimeout(applyHydration, 2400);
})();
