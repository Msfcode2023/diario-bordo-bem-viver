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
  if (window.__pulseMasterSyncV2) return;
  window.__pulseMasterSyncV2 = true;
  const PLATES = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  const PLATE_RE = /\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/;
  const num = (v) => {
    let s = String(v ?? "").replace(/[^0-9.,-]/g, "");
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (s.includes(",")) s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };
  const readClosedTripsFromDom = () => {
    const kmByPlate = {};
    let closedCount = 0, totalKm = 0;
    document.querySelectorAll("table").forEach((tbl) => {
      const headers = [...tbl.querySelectorAll("thead th, tr:first-child th")].map((h) => (h.textContent || "").trim().toLowerCase());
      const isTripsTable = headers.some((h) => /motorista|sa[ií]da|chegada|percurso|status/.test(h));
      if (!isTripsTable) return;
      const kmIdx = headers.findIndex((h) => /^km$|dist[aâ]ncia|percorrido/.test(h));
      const stIdx = headers.findIndex((h) => /status|situa/.test(h));
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const cells = [...tr.children].map((td) => (td.textContent || "").trim());
        if (!cells.length) return;
        const rowTxt = cells.join(" ");
        const low = rowTxt.toLowerCase();
        const stTxt = stIdx >= 0 ? (cells[stIdx] || "").toLowerCase() : low;
        if (/em_andamento|em aberto|aberta|em percurso|sem chegada/.test(stTxt) || /em_andamento|em aberto/.test(low)) return;
        const plMatch = rowTxt.toUpperCase().match(PLATE_RE);
        const pl = plMatch ? plMatch[0] : "";
        let dist = 0;
        if (kmIdx >= 0 && cells[kmIdx]) dist = num(cells[kmIdx]);
        if (dist <= 0) {
          const mKm = rowTxt.match(/([0-9]+(?:[.,][0-9]+)?)\s*km/i);
          if (mKm) dist = num(mKm[1]);
        }
        if (dist <= 0) {
          const mS = rowTxt.match(/sa[ií]da[^0-9]*([0-9.,]+)/i);
          const mC = rowTxt.match(/chegada[^0-9]*([0-9.,]+)/i);
          if (mS && mC && num(mC[1]) > num(mS[1])) dist = num(mC[1]) - num(mS[1]);
        }
        if (dist > 0 && dist < 50000) {
          closedCount++;
          totalKm += dist;
          if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + dist;
        }
      });
    });
    return { closedCount, totalKm, kmByPlate };
  };
  const readFuelFromDom = () => {
    const litersByPlate = {};
    let fuelCount = 0, fuelLiters = 0, fuelCost = 0;
    document.querySelectorAll("table").forEach((tbl) => {
      const headers = [...tbl.querySelectorAll("thead th, tr:first-child th")].map((h) => (h.textContent || "").trim().toLowerCase());
      const isFuelTable = headers.some((h) => /litros|abastec|combust|posto/.test(h)) || /R\$/.test(tbl.textContent || "");
      const isTripsTable = headers.some((h) => /motorista|chegada|percurso/.test(h));
      if (!isFuelTable || isTripsTable) return;
      const lIdx = headers.findIndex((h) => /litro|qtd|volume/.test(h));
      const vIdx = headers.findIndex((h) => /valor|total|custo|r\$/.test(h));
      tbl.querySelectorAll("tbody tr").forEach((tr) => {
        const cells = [...tr.children].map((td) => (td.textContent || "").trim());
        if (!cells.length) return;
        const rowTxt = cells.join(" ");
        const plMatch = rowTxt.toUpperCase().match(PLATE_RE);
        const pl = plMatch ? plMatch[0] : "";
        let litros = lIdx >= 0 ? num(cells[lIdx]) : 0;
        if (litros <= 0) {
          const mL = rowTxt.match(/([0-9]+(?:[.,][0-9]+)?)\s*L\b/i);
          if (mL) litros = num(mL[1]);
        }
        let valor = vIdx >= 0 ? num(cells[vIdx]) : 0;
        if (valor <= 0) {
          const mV = rowTxt.match(/R\$\s*([0-9.,]+)/i);
          if (mV) valor = num(mV[1]);
        }
        if (litros > 0 || valor > 0) {
          fuelCount++;
          fuelLiters += litros;
          fuelCost += valor;
          if (pl) litersByPlate[pl] = (litersByPlate[pl] || 0) + litros;
        }
      });
    });
    return { fuelCount, fuelLiters, fuelCost, litersByPlate };
  };
  const readOs = () => {
    try {
      const raw = localStorage.getItem("bem_viver_oficina_os_v1");
      const arr = raw ? JSON.parse(raw) : [];
      const list = Array.isArray(arr) ? arr : (Array.isArray(arr?.items) ? arr.items : []);
      let osCost = 0;
      list.forEach((o) => { osCost += num(o?.valor_total ?? o?.custo_total ?? o?.valor ?? o?.custo); });
      return { osCount: list.length, osCost };
    } catch { return { osCount: 0, osCost: 0 }; }
  };
  const syncPulse = () => {
    const trips = readClosedTripsFromDom();
    const fuel = readFuelFromDom();
    const os = readOs();
    window.__fleetPulseMetrics = { ...trips, ...fuel, ...os };
    // 1) KPIs
    document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
      if (el.children.length > 0) return;
      const txt = (el.textContent || "").trim();
      const card = el.closest("[class*='card'], [class*='kpi'], section, div");
      const cardTxt = card ? card.textContent || "" : "";
      if (/^[0-9.,]+\s*km$/i.test(txt) && /KM percorrido/i.test(cardTxt)) {
        el.textContent = `${trips.totalKm.toFixed(1)} km`;
      }
      if (/^R\$\s*[0-9.,]+$/i.test(txt) && /Combust[ií]vel/i.test(cardTxt) && !/Oficina/i.test(cardTxt)) {
        el.textContent = `R$ ${fuel.fuelCost.toFixed(2)}`;
      }
      if (/^R\$\s*[0-9.,]+\s*\(\d+\)$/i.test(txt) && /Oficina/i.test(cardTxt)) {
        el.textContent = `R$ ${os.osCost.toFixed(2)} (${os.osCount})`;
      }
      if ((txt === "Sem KM concluído ainda." || /viagem\(ns\)/i.test(txt)) && /KM por ve[ií]culo/i.test(cardTxt)) {
        el.textContent = trips.closedCount > 0 ? `${trips.closedCount} viagem(ns) encerrada(s) • ${trips.totalKm.toFixed(1)} km` : "Sem KM concluído ainda.";
      }
    });
    // 2) Legenda Pizza
    document.querySelectorAll("span, div, li").forEach((el) => {
      if (el.children.length > 0) return;
      const txt = (el.textContent || "").trim();
      if (/^Combust[ií]vel:\s*\d+$/i.test(txt)) el.textContent = `Combustível: ${fuel.fuelCount}`;
      if (/^Oficina:\s*\d+$/i.test(txt)) el.textContent = `Oficina: ${os.osCount}`;
      if (/^Viagens:\s*\d+$/i.test(txt)) el.textContent = `Viagens: ${trips.closedCount}`;
    });
    // 3) Coluna — KM por Veículo
    const maxKm = Math.max(1, ...PLATES.map((pl) => trips.kmByPlate[pl] || 0));
    document.querySelectorAll("svg").forEach((svg) => {
      const cardTxt = svg.parentElement?.textContent || "";
      if (/KM por Ve[ií]culo/i.test(cardTxt)) {
        const rects = [...svg.querySelectorAll("rect")];
        const nums = [...svg.querySelectorAll("text")].filter((t) => /^[0-9.,]+$/.test((t.textContent || "").trim()));
        PLATES.forEach((pl, i) => {
          const v = trips.kmByPlate[pl] || 0;
          if (rects[i]) rects[i].setAttribute("height", String(v > 0 ? Math.max(6, Math.round((v / maxKm) * 90)) : 0));
          if (nums[i]) nums[i].textContent = String(Math.round(v));
        });
      }
      if (/Litros por Ve[ií]culo/i.test(cardTxt)) {
        const maxL = Math.max(1, ...PLATES.map((pl) => fuel.litersByPlate[pl] || 0));
        const rects = [...svg.querySelectorAll("rect")];
        const nums = [...svg.querySelectorAll("text")].filter((t) => /^[0-9]+\.[0-9]$/.test((t.textContent || "").trim()));
        PLATES.forEach((pl, i) => {
          const l = fuel.litersByPlate[pl] || 0;
          if (rects[i]) rects[i].setAttribute("width", String(l > 0 ? Math.max(12, Math.round((l / maxL) * 140)) : 0));
          if (nums[i]) nums[i].textContent = l.toFixed(1);
        });
      }
    });
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, a, [role=tab]")) setTimeout(syncPulse, 350);
  }, true);
  setTimeout(syncPulse, 1000);
  setTimeout(syncPulse, 2500);
})();


(() => {
  if (window.__pulseClosedTripsArrowsV1) return;
  window.__pulseClosedTripsArrowsV1 = true;
  const num = (v) => {
    const n = Number(String(v ?? "").replace(/[^0-9.,-]/g, "").replace(/\.(?=.*\.)/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const calcClosedFromTable = () => {
    const kmByPlate = {};
    let closedCount = 0;
    let totalKm = 0;
    document.querySelectorAll("table tbody tr").forEach((tr) => {
      const txt = (tr.innerText || tr.textContent || "").replace(/\s+/g, " ").trim();
      if (!txt) return;
      if (/\bem_andamento\b|\bem aberto\b/i.test(txt)) return;
      if (!/\bconclu[ií]da\b|\bencerrada\b|\bfinalizada\b/i.test(txt)) return;
      const arrowMatch = txt.match(/(\d[\d.,]*)\s*(?:→|->|➔|⇒)\s*(\d[\d.,]*)/);
      if (!arrowMatch) return;
      const ini = num(arrowMatch[1]);
      const fim = num(arrowMatch[2]);
      if (fim <= ini || (fim - ini) > 20000) return;
      const diff = fim - ini;
      const plateMatch = txt.toUpperCase().match(/\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/);
      closedCount++;
      totalKm += diff;
      if (plateMatch) kmByPlate[plateMatch[0]] = (kmByPlate[plateMatch[0]] || 0) + diff;
    });
    return { closedCount, totalKm, kmByPlate };
  };
  const applyClosed = () => {
    const res = calcClosedFromTable();
    if (res.closedCount === 0) return;
    window.__fleetPulseClosedTrips = res;
    document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
      if (el.children.length > 0) return;
      const t = (el.textContent || "").trim();
      const ctx = el.closest("[class*='card'], [class*='kpi'], section, div")?.textContent || "";
      if (/KM percorrido/i.test(ctx) && /^[0-9.,]+\s*km$/i.test(t)) {
        el.textContent = `${res.totalKm.toFixed(1)} km`;
      }
      if (/Sem KM conclu[ií]do ainda\.|viagem\(ns\)/i.test(t) && /KM por ve[ií]culo/i.test(ctx)) {
        el.textContent = `${res.closedCount} viagem(ns) concluída(s) • ${res.totalKm.toFixed(1)} km`;
      }
    });
  };
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, a, [role='tab']")) setTimeout(applyClosed, 400);
  }, true);
  setTimeout(applyClosed, 1200);
  setTimeout(applyClosed, 2600);
})();


(() => {
  if (window.__pulseChartDirectFooterSyncV4) return;
  window.__pulseChartDirectFooterSyncV4 = true;
  const PLATES = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  const num = (v) => {
    let s = String(v ?? "").replace(/[^0-9.,-]/g, "");
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (s.includes(",")) s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };
  const syncVisuals = () => {
    const bodyTxt = document.body ? document.body.innerText : "";
    const m = bodyTxt.match(/Viagens:\s*(\d+)\s*\(([0-9.,]+)\s*km\)/i);
    const cached = window.__fleetPulseClosedTrips;
    const tripsCount = cached?.closedCount > 0 ? cached.closedCount : (m ? num(m[1]) : 0);
    const totalKm = cached?.totalKm > 0 ? cached.totalKm : (m ? num(m[2]) : 0);
    if (totalKm <= 0 && tripsCount <= 0) return;
    // 1) KPI KM percorrido
    document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
      if (el.children.length > 0) return;
      const txt = (el.textContent || "").trim();
      const parentTxt = el.parentElement?.parentElement?.textContent || el.parentElement?.textContent || "";
      if (/KM percorrido/i.test(parentTxt) && /^[0-9.,]+\s*km$/i.test(txt)) {
        const target = `${totalKm.toFixed(1)} km`;
        if (txt !== target) el.textContent = target;
      }
      if (/Sem KM conclu[ií]do ainda\./i.test(txt)) {
        el.textContent = `${tripsCount} viagem(ns) concluída(s) • ${totalKm.toFixed(1)} km`;
      }
      if (/^Viagens:\s*0$/i.test(txt) && tripsCount > 0) {
        el.textContent = `Viagens: ${tripsCount}`;
      }
    });
    // 2) Coluna — KM por Veículo (SVG)
    const byPlate = cached?.kmByPlate || {};
    const plateVals = PLATES.map((pl) => num(byPlate[pl] || 0));
    const vals = plateVals;
    const maxVal = Math.max(1, ...vals);
    document.querySelectorAll("svg").forEach((svg) => {
      const wrapTxt = svg.closest("section, article, div")?.textContent || "";
      if (!/KM por Ve[ií]culo/i.test(wrapTxt)) return;
      const rects = [...svg.querySelectorAll("rect")].filter((r) => {
        const w = Number(r.getAttribute("width") || 0);
        const h = Number(r.getAttribute("height") || 0);
        return w >= 10 && (h > 0 || r.hasAttribute("y"));
      });
      const labels = [...svg.querySelectorAll("text")].filter((t) => {
        const content = (t.textContent || "").trim();
        return /^[0-9]+([.,][0-9]+)?$/.test(content) && Number(content) < 5000;
      });
      rects.slice(0, PLATES.length).forEach((r, idx) => {
        const v = vals[idx] || 0;
        const h = v > 0 ? Math.max(6, Math.round((v / maxVal) * 88)) : 0;
        const baseY = Number(r.dataset.baseY || r.getAttribute("y") || 0);
        const baseH = Number(r.dataset.baseH || r.getAttribute("height") || 0);
        if (!r.dataset.baseY && baseY) r.dataset.baseY = String(baseY);
        if (!r.dataset.baseH && baseH) r.dataset.baseH = String(baseH);
        r.setAttribute("height", String(h));
        if (baseY && baseH) {
          const bottom = baseY + baseH;
          r.setAttribute("y", String(Math.max(0, bottom - h)));
        }
        if (labels[idx]) {
          labels[idx].textContent = String(Math.round(v));
        }
      });
    });
  };
  let timer = null;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(syncVisuals, 180);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest("button, a, [role='tab']")) schedule();
  }, true);
  setTimeout(syncVisuals, 400);
  setTimeout(syncVisuals, 1500);
  setTimeout(syncVisuals, 3200);
})();


(() => {
  if (window.__pulseRealPlateKmFromCacheV1) return;
  window.__pulseRealPlateKmFromCacheV1 = true;
  const computeFromCache = () => {
    const list = Array.isArray(window.__FLEET_VIAGENS__) ? window.__FLEET_VIAGENS__ : [];
    if (!list.length) return null;
    const kmByPlate = {};
    let closedCount = 0, totalKm = 0;
    for (const r of list) {
      const st = String(r?.status || "").toLowerCase();
      if (st !== "concluida" && st !== "encerrada" && st !== "finalizada") continue;
      const ini = Number(r?.km_saida ?? r?.odometro_saida ?? r?.saida_km);
      const fim = Number(r?.km_chegada ?? r?.odometro_chegada ?? r?.chegada_km);
      const diff = (Number.isFinite(ini) && Number.isFinite(fim) && fim > ini) ? (fim - ini) : Number(r?.km_rodado ?? r?.distancia_km ?? 0);
      if (!Number.isFinite(diff) || diff <= 0 || diff > 20000) continue;
      const pl = String(r?.placa || r?.veiculo_placa || r?.veiculo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
      closedCount++;
      totalKm += diff;
      if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + diff;
    }
    if (closedCount === 0) return null;
    return { closedCount, totalKm, kmByPlate };
  };
  const refreshCache = () => {
    const computed = computeFromCache();
    if (computed) window.__fleetPulseClosedTrips = computed;
  };
  setInterval(refreshCache, 1500);
  setTimeout(refreshCache, 300);
})();


(() => {
  if (window.__pulseAlignColumnChartV5) return;
  window.__pulseAlignColumnChartV5 = true;
  const PLATES = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  const alignCharts = () => {
    const cached = window.__fleetPulseClosedTrips;
    const kmByPlate = cached?.kmByPlate || {};
    const vals = PLATES.map((pl) => Number(kmByPlate[pl] || 0));
    const maxVal = Math.max(1, ...vals);
    document.querySelectorAll("svg").forEach((svg) => {
      const card = svg.closest("section, article, div");
      const ctx = card?.textContent || "";
      if (!/KM por Ve[ií]culo/i.test(ctx)) return;
      const rects = [...svg.querySelectorAll("rect")].filter((r) => {
        const w = Number(r.getAttribute("width") || 0);
        return w >= 12;
      }).slice(0, PLATES.length);
      if (!rects.length) return;
      const texts = [...svg.querySelectorAll("text")];
      const plateLabels = texts.filter((t) => PLATES.includes((t.textContent || "").trim()));
      const valLabels = texts.filter((t) => /^[0-9]+([.,][0-9]+)?$/.test((t.textContent || "").trim()));
      const baselineY = plateLabels.length
        ? Math.min(...plateLabels.map((t) => Number(t.getAttribute("y") || 120))) - 10
        : 110;
      const maxBarH = Math.max(24, baselineY - 24);
      rects.forEach((r, i) => {
        const v = vals[i] || 0;
        const h = v > 0 ? Math.max(8, Math.round((v / maxVal) * maxBarH)) : 0;
        const y = baselineY - h;
        r.setAttribute("y", String(y));
        r.setAttribute("height", String(h));
        if (plateLabels[i]) {
          const cx = Number(r.getAttribute("x") || 0) + Number(r.getAttribute("width") || 0) / 2;
          plateLabels[i].setAttribute("x", String(cx));
          plateLabels[i].setAttribute("y", String(baselineY + 14));
          plateLabels[i].setAttribute("text-anchor", "middle");
        }
        if (valLabels[i]) {
          const cx = Number(r.getAttribute("x") || 0) + Number(r.getAttribute("width") || 0) / 2;
          valLabels[i].setAttribute("x", String(cx));
          valLabels[i].setAttribute("y", String(Math.max(12, y - 5)));
          valLabels[i].setAttribute("text-anchor", "middle");
          valLabels[i].textContent = String(Math.round(v));
        }
      });
    });
  };
  new MutationObserver(() => setTimeout(alignCharts, 150)).observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(alignCharts, 500);
  setTimeout(alignCharts, 1800);
})();
