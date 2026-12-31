(() => {
  if (window.__pulseSyncCleanV6) return;
  window.__pulseSyncCleanV6 = true;

  const PLATES = ["SPV5D04", "SPV5D33", "SPW0J16", "SQB2D99"];
  let applying = false;
  let timer = null;

  const num = (v) => {
    let s = String(v ?? "").replace(/[^0-9.,-]/g, "");
    if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
    else if (s.includes(",")) s = s.replace(",", ".");
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  };

  const readFooterTrips = () => {
    const txt = document.body ? (document.body.innerText || "") : "";
    const m = txt.match(/Viagens:\s*(\d+)\s*\(([0-9.,]+)\s*km\)/i);
    if (!m) return null;
    return { closedCount: Math.round(num(m[1])), totalKm: num(m[2]) };
  };

  const readCacheTrips = () => {
    const list = Array.isArray(window.__FLEET_VIAGENS__) ? window.__FLEET_VIAGENS__ : [];
    if (!list.length) return null;
    const kmByPlate = {};
    let closedCount = 0;
    let totalKm = 0;
    for (const r of list) {
      const st = String(r?.status || "").toLowerCase();
      if (st !== "concluida" && st !== "encerrada" && st !== "finalizada") continue;
      const ini = Number(r?.km_saida ?? r?.odometro_saida ?? r?.saida_km);
      const fim = Number(r?.km_chegada ?? r?.odometro_chegada ?? r?.chegada_km);
      const diff = (Number.isFinite(ini) && Number.isFinite(fim) && fim > ini)
        ? (fim - ini)
        : Number(r?.km_rodado ?? r?.distancia_km ?? 0);
      if (!Number.isFinite(diff) || diff <= 0 || diff > 20000) continue;
      const pl = String(r?.placa || r?.veiculo_placa || r?.veiculo || "")
        .toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
      closedCount++;
      totalKm += diff;
      if (pl) kmByPlate[pl] = (kmByPlate[pl] || 0) + diff;
    }
    if (!closedCount) return null;
    return { closedCount, totalKm, kmByPlate };
  };

  const syncPulse = () => {
    if (applying) return;
    applying = true;
    try {
      const cache = readCacheTrips() || window.__fleetPulseClosedTrips || null;
      const footer = readFooterTrips();
      const closedCount = cache?.closedCount ?? footer?.closedCount ?? 0;
      const totalKm = cache?.totalKm ?? footer?.totalKm ?? 0;
      const kmByPlate = cache?.kmByPlate || {};
      if (closedCount <= 0 && totalKm <= 0) return;

      // 1) KPI KM percorrido e resumo top 5
      document.querySelectorAll("div, span, p, h1, h2, h3, strong").forEach((el) => {
        if (el.children.length > 0) return;
        const t = (el.textContent || "").trim();
        const card = el.closest("section, article, [class*='card'], [class*='kpi'], div");
        const ctxt = card ? (card.textContent || "") : "";
        if (/KM percorrido/i.test(ctxt) && /^[0-9.,]+\s*km$/i.test(t)) {
          const next = `${totalKm.toFixed(1)} km`;
          if (t !== next) el.textContent = next;
        }
        if (/Sem KM conclu[ií]do ainda\./i.test(t)) {
          el.textContent = `${closedCount} viagem(ns) concluída(s) • ${totalKm.toFixed(1)} km`;
        }
      });

      // 2) Gráfico Coluna — KM por Veículo (apenas barras pequenas, nunca o fundo)
      const vals = PLATES.map((pl) => num(kmByPlate[pl] || 0));
      const hasRealSplit = vals.some((v) => v > 0);
      const maxVal = Math.max(1, ...vals);

      document.querySelectorAll("svg").forEach((svg) => {
        const card = svg.closest("section, article, div");
        if (!/KM por Ve[ií]culo/i.test(card?.textContent || "")) return;
        svg.style.overflow = "hidden";
        svg.style.maxHeight = "190px";

        const vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number);
        const vbH = vb.length === 4 && Number.isFinite(vb[3]) && vb[3] > 0 ? vb[3] : 180;
        const vbW = vb.length === 4 && Number.isFinite(vb[2]) && vb[2] > 0 ? vb[2] : 320;

        const allRects = [...svg.querySelectorAll("rect")];
        const bars = allRects.filter((r) => {
          const w = Number(r.getAttribute("width") || 0);
          const h = Number(r.getAttribute("height") || 0);
          return w > 8 && w < vbW * 0.45 && h < vbH * 0.95;
        }).slice(0, PLATES.length);

        if (!bars.length || !hasRealSplit) return;

        const baseline = Math.min(vbH - 28, 138);
        const maxBarH = Math.max(24, baseline - 28);

        bars.forEach((r, i) => {
          const v = vals[i] || 0;
          const h = v > 0 ? Math.max(6, Math.round((v / maxVal) * maxBarH)) : 0;
          const y = baseline - h;
          r.setAttribute("y", String(y));
          r.setAttribute("height", String(h));
        });

        const numTexts = [...svg.querySelectorAll("text")].filter((t) => {
          const s = (t.textContent || "").trim();
          return /^[0-9]+([.,][0-9]+)?$/.test(s) && Number(s) < 10000;
        }).slice(0, PLATES.length);

        numTexts.forEach((t, i) => {
          const v = vals[i] || 0;
          t.textContent = String(Math.round(v));
          const r = bars[i];
          if (r) {
            const x = Number(r.getAttribute("x") || 0) + Number(r.getAttribute("width") || 0) / 2;
            const y = Number(r.getAttribute("y") || baseline);
            t.setAttribute("x", String(x));
            t.setAttribute("y", String(Math.max(14, y - 6)));
            t.setAttribute("text-anchor", "middle");
          }
        });
      });
    } finally {
      applying = false;
    }
  };

  const obs = new MutationObserver(() => {
    if (applying) return;
    clearTimeout(timer);
    timer = setTimeout(syncPulse, 250);
  });

  const start = () => {
    obs.observe(document.documentElement, { childList: true, subtree: true });
    setTimeout(syncPulse, 300);
    setTimeout(syncPulse, 1200);
    setTimeout(syncPulse, 2600);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();

(() => {
  if (window.__pulsePdfButtonV1) return;
  window.__pulsePdfButtonV1 = true;
  const mountPdf = () => {
    if (document.getElementById("btnExportPdf")) return;
    const csvBtn = Array.from(document.querySelectorAll("button, a")).find((el) => /^csv$/i.test((el.textContent || "").trim()));
    if (!csvBtn) return;
    const btn = document.createElement("button");
    btn.id = "btnExportPdf";
    btn.type = "button";
    btn.textContent = "PDF";
    btn.className = csvBtn.className || "";
    btn.style.marginLeft = "6px";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof window.exportPdf === "function") window.exportPdf();
      else window.print();
    });
    csvBtn.insertAdjacentElement("afterend", btn);
  };
  new MutationObserver(mountPdf).observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(mountPdf, 200);
  setTimeout(mountPdf, 1000);
})();
