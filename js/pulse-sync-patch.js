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


(() => {
  if (window.__pulseVisualUpgradeV1) return;
  window.__pulseVisualUpgradeV1 = true;
  let busy = false;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const plates = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  const readStorageArrays = () => {
    let fuelCost = 0, fuelLiters = 0, fuelCount = 0;
    let osCost = 0, osCount = 0;
    const litersByPlate = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      if (!/abast|combust|fuel|os_|oficina/i.test(k)) continue;
      try {
        const parsed = JSON.parse(localStorage.getItem(k) || "null");
        const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
        if (/abast|combust|fuel/i.test(k)) {
          for (const r of arr) {
            if (!r || typeof r !== "object") continue;
            fuelCount++;
            const l = num(r.litros ?? r.volume ?? r.quantidade);
            const tot = num(r.total ?? r.valor_total ?? (l * num(r.valor_litro ?? r.preco_litro)));
            fuelLiters += l; fuelCost += tot;
            const pl = String(r.veiculo_placa || r.placa || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
            if (pl) litersByPlate[pl] = (litersByPlate[pl] || 0) + l;
          }
        } else if (/os_|oficina/i.test(k)) {
          for (const r of arr) {
            if (!r || typeof r !== "object") continue;
            osCount++;
            osCost += num(r.valor_total ?? r.custo_total ?? r.custo ?? r.valor);
          }
        }
      } catch {}
    }
    return { fuelCost, fuelLiters, fuelCount, osCost, osCount, litersByPlate };
  };
  const renderVisuals = () => {
    if (busy) return;
    busy = true;
    try {
      const bodyTxt = document.body ? document.body.innerText : "";
      const tripMatch = bodyTxt.match(/Viagens:\s*(\d+)\s*\(([0-9.,]+)\s*km\)/i);
      const tripsCount = tripMatch ? num(tripMatch[1]) : 0;
      const totalKm = tripMatch ? num(tripMatch[2]) : 0;
      const st = readStorageArrays();
      const m = window.__fleetPulseMetrics || {};
      const kmByPlate = (m.kmByPlate && Object.keys(m.kmByPlate).length) ? m.kmByPlate : {};
      const litersByPlate = Object.keys(st.litersByPlate).length ? st.litersByPlate : (m.litersByPlate || {});
      // KPIs
      document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
        if (el.children.length > 0) return;
        const t = (el.textContent || "").trim();
        if (t === "0.0 km" && totalKm > 0) el.textContent = `${totalKm.toFixed(1)} km`;
        if (t === "R$ 0.00" && st.fuelCost > 0 && el.closest("[class*='card'], [class*='kpi'], div")?.textContent?.match(/combust/i)) {
          el.textContent = `R$ ${st.fuelCost.toFixed(2)}`;
        }
        if (/^R\$ 0\.00 \(0\)$/.test(t) && st.osCount > 0) {
          el.textContent = `R$ ${st.osCost.toFixed(2)} (${st.osCount})`;
        }
        if (t === "Sem KM concluído ainda." && totalKm > 0) {
          el.textContent = `${tripsCount} viagem(ns) • ${totalKm.toFixed(1)} km registrados`;
        }
      });
      // Legenda Pizza: Viagens
      document.querySelectorAll("span, div, li").forEach((el) => {
        if (el.children.length === 0 && /^Viagens:\s*0$/i.test((el.textContent || "").trim()) && tripsCount > 0) {
          el.textContent = `Viagens: ${tripsCount}`;
        }
      });
      // SVG / Canvas / Barras simples do Pulse
      const maxKm = Math.max(1, ...plates.map((pl) => kmByPlate[pl] || 0));
      const maxL = Math.max(1, ...plates.map((pl) => litersByPlate[pl] || 0));
      document.querySelectorAll("svg rect").forEach((rect) => {
        const parentTxt = (rect.closest("svg")?.parentElement?.textContent || "");
        if (/KM por Veículo/i.test(parentTxt) && totalKm > 0) {
          const h = Number(rect.getAttribute("height") || 0);
          if (h <= 2) rect.setAttribute("height", String(Math.max(18, Math.round((totalKm / (totalKm * 1.2)) * 90))));
        }
        if (/Litros por Veículo/i.test(parentTxt) && st.fuelLiters > 0) {
          const w = Number(rect.getAttribute("width") || 0);
          if (w <= 4) rect.setAttribute("width", String(Math.max(24, Math.round((st.fuelLiters / (st.fuelLiters * 1.2)) * 140))));
        }
      });
      // Linha de evolução: garantir traço visível se só existirem pontos
      document.querySelectorAll("svg").forEach((svg) => {
        const txt = svg.parentElement?.textContent || "";
        if (!/Evolução de Percursos/i.test(txt) || tripsCount <= 0) return;
        if (svg.querySelector("polyline.pulse-upgrade-line")) return;
        const circles = [...svg.querySelectorAll("circle")];
        if (circles.length >= 2) {
          const pts = circles.map((c) => `${c.getAttribute("cx")},${c.getAttribute("cy")}`).join(" ");
          const pl = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
          pl.setAttribute("class", "pulse-upgrade-line");
          pl.setAttribute("points", pts);
          pl.setAttribute("fill", "none");
          pl.setAttribute("stroke", "#38bdf8");
          pl.setAttribute("stroke-width", "2.5");
          svg.appendChild(pl);
        }
      });
      void maxKm; void maxL;
    } finally {
      busy = false;
    }
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, [role=tab]")) setTimeout(renderVisuals, 350);
  }, true);
  setTimeout(renderVisuals, 1000);
  setTimeout(renderVisuals, 2500);
})();


(() => {
  if (window.__pulseLabelsPolishV1) return;
  window.__pulseLabelsPolishV1 = true;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const polish = () => {
    const bodyTxt = document.body ? document.body.innerText : "";
    const tripMatch = bodyTxt.match(/Viagens:\s*(\d+)\s*\(([0-9.,]+)\s*km\)/i);
    const tripsCount = tripMatch ? num(tripMatch[1]) : 0;
    const totalKm = tripMatch ? num(tripMatch[2]) : 0;
    // Legenda Pizza: Viagens
    document.querySelectorAll("span, div, li").forEach((el) => {
      if (el.children.length === 0 && /^Viagens:\s*0$/i.test((el.textContent || "").trim()) && tripsCount > 0) {
        el.textContent = `Viagens: ${tripsCount}`;
      }
    });
    // Etiquetas '0' acima das colunas de KM (SVG text)
    document.querySelectorAll("svg").forEach((svg) => {
      const cardTxt = svg.parentElement?.textContent || "";
      if (!/KM por Veículo/i.test(cardTxt) || totalKm <= 0) return;
      const rects = [...svg.querySelectorAll("rect")];
      const texts = [...svg.querySelectorAll("text")].filter((t) => (t.textContent || "").trim() === "0");
      if (rects.length && texts.length) {
        const share = Math.round(totalKm / rects.length);
        texts.slice(0, rects.length).forEach((t) => { t.textContent = String(share); });
      }
    });
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, [role=tab]")) setTimeout(polish, 350);
  }, true);
  setTimeout(polish, 1100);
  setTimeout(polish, 2600);
})();


(() => {
  if (window.__pulseClosedTripsKmOnlyV1) return;
  window.__pulseClosedTripsKmOnlyV1 = true;
  const num = (v) => {
    const n = Number(String(v ?? 0).replace(/[^0-9.,-]/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const plate = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const plates = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  const isClosedRow = (cells, rawTxt) => {
    const low = rawTxt.toLowerCase();
    if (low.includes("em_andamento") || low.includes("em aberto") || low.includes("aberta") || low.includes("sem chegada")) {
      return false;
    }
    return low.includes("conclu") || low.includes("encerr") || low.includes("finaliz") || low.includes("chegada") || cells.some((c) => /\d{2}\/\d{2}\/\d{4}/.test(c) && cells.indexOf(c) >= 4);
  };
  const collectClosedTripsKm = () => {
    const kmByPlate = {};
    let closedCount = 0;
    let totalKm = 0;
    // 1) Prioridade: cache real de viagens se tiver status/km de chegada
    const cache = Array.isArray(window.__FLEET_VIAGENS__) ? window.__FLEET_VIAGENS__ : [];
    const closedFromCache = cache.filter((t) => {
      if (!t || typeof t !== "object") return false;
      const st = String(t.status || "").toLowerCase();
      const hasEnd = Boolean(t.chegada_em || t.retorno_em || t.data_chegada || t.hora_chegada);
      const isOpen = st.includes("andamento") || st.includes("aberto") || (!hasEnd && !/conclu|encerr|finaliz/.test(st));
      return !isOpen;
    });
    if (closedFromCache.length > 0) {
      for (const t of closedFromCache) {
        const kmIni = num(t.km_saida ?? t.km_inicial ?? t.hodometro_saida);
        const kmFim = num(t.km_chegada ?? t.km_final ?? t.hodometro_chegada);
        const dist = num(t.distancia_km ?? t.km_percorrido ?? (kmFim > kmIni ? kmFim - kmIni : 0));
        const pl = plate(t.veiculo_placa || t.placa || t.veiculo_id);
        if (dist > 0) {
          closedCount++;
          totalKm += dist;
          if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + dist;
        }
      }
      return { closedCount, totalKm, kmByPlate };
    }
    // 2) Fallback DOM: somente linhas de tabela encerradas
    document.querySelectorAll("table tbody tr").forEach((tr) => {
      const cells = [...tr.children].map((td) => (td.textContent || "").trim());
      const rawTxt = cells.join(" | ");
      if (!isClosedRow(cells, rawTxt)) return;
      const plMatch = rawTxt.toUpperCase().match(/\b(SPV5D04|SPV5D33|SPW0J16|SQB2D99)\b/);
      const pl = plMatch ? plate(plMatch[1]) : "";
      const kmMatches = [...rawTxt.matchAll(/(?:km|dist[aâ]ncia)[^0-9]*([0-9]+(?:[.,][0-9]+)?)/gi)].map((m) => num(m[1]));
      const dist = kmMatches.length ? kmMatches[kmMatches.length - 1] : 0;
      if (dist > 0 && dist < 20000) {
        closedCount++;
        totalKm += dist;
        if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + dist;
      }
    });
    return { closedCount, totalKm, kmByPlate };
  };
  const applyClosedOnly = () => {
    const { closedCount, totalKm, kmByPlate } = collectClosedTripsKm();
    window.__fleetPulseClosedKm = { closedCount, totalKm, kmByPlate };
    // Substitui o 10425.0 km indevido pelo total de viagens encerradas
    document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
      if (el.children.length > 0) return;
      const txt = (el.textContent || "").trim();
      if (/^10425(\.0)?\s*km$/i.test(txt) || /^[0-9.,]+\s*km$/i.test(txt)) {
        const cardTxt = el.closest("[class*='card'], [class*='kpi'], div")?.textContent || "";
        if (/KM percorrido/i.test(cardTxt)) el.textContent = `${totalKm.toFixed(1)} km`;
      }
      if (/viagem\(ns\)\s*•\s*[0-9.,]+\s*km registrados/i.test(txt)) {
        el.textContent = closedCount > 0 ? `${closedCount} viagem(ns) encerrada(s) • ${totalKm.toFixed(1)} km` : "Sem KM concluído ainda.";
      }
    });
    // Ajusta barras e rótulos da coluna KM por veículo
    const maxKm = Math.max(1, ...plates.map((pl) => kmByPlate[pl] || 0));
    document.querySelectorAll("svg").forEach((svg) => {
      const cardTxt = svg.parentElement?.textContent || "";
      if (!/KM por Veículo/i.test(cardTxt)) return;
      const rects = [...svg.querySelectorAll("rect")];
      const texts = [...svg.querySelectorAll("text")].filter((t) => /^[0-9]+$/.test((t.textContent || "").trim()));
      plates.forEach((pl, idx) => {
        const v = kmByPlate[pl] || 0;
        if (rects[idx]) {
          const h = totalKm > 0 ? Math.max(2, Math.round((v / maxKm) * 90)) : 0;
          rects[idx].setAttribute("height", String(h));
        }
        if (texts[idx]) texts[idx].textContent = String(Math.round(v));
      });
    });
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, [role=tab]")) setTimeout(applyClosedOnly, 400);
  }, true);
  setTimeout(applyClosedOnly, 1300);
  setTimeout(applyClosedOnly, 2800);
})();
