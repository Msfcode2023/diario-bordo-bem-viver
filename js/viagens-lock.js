(() => {
  if (window.__viagensOpenLock) return;
  window.__viagensOpenLock = true;

  const PROJECT_REF = "aigtimkrxaguyvdegxnj";
  const STORAGE_KEY = "db_vg_v5";

  const norm = (v) => String(v || "").trim().toUpperCase();

  const isTripOpen = (row) => {
    if (!row || typeof row !== "object") return false;
    const status = String(row.status || "").trim().toLowerCase();
    const closed = /conclu[íi]d|finalizad|encerrad/.test(status);
    const hasArrival = Boolean(row.chegada_em || row.retorno_em || row.data_chegada || row.hora_chegada);
    return !closed && !hasArrival;
  };

  const getLocalOpenTrip = ({ veiculo, motorista }) => {
    let list = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (Array.isArray(parsed)) list = parsed;
    } catch (_) {}

    const vKey = norm(veiculo);
    const mKey = norm(motorista);

    return (
      list.find((row) => {
        if (!isTripOpen(row)) return false;
        const rv = norm(row.veiculo_id || row.veiculo_placa || row.placa || row.veiculo);
        const rm = norm(row.motorista_id || row.motorista_nome || row.motorista);
        return (vKey && rv && vKey === rv) || (mKey && rm && mKey === rm);
      }) || null
    );
  };

  const notify = (msg) => {
    window.dispatchEvent(new CustomEvent("fleetpulse:toast", { detail: { message: msg } }));
    const toast = document.getElementById("toast");
    if (toast) {
      toast.textContent = msg;
      toast.classList.remove("hidden");
    }
    alert(msg);
  };

  // 1) Bloqueia o envio do formulário de saída no DOM (fase de captura)
  document.addEventListener(
    "submit",
    (ev) => {
      const form = ev.target;
      if (!(form instanceof HTMLFormElement) || form.id !== "formViagemSaida") return;

      const veiculo = form.querySelector("#vgVeiculoSaida")?.value || "";
      const motorista = form.querySelector("#vgMotoristaSaida")?.value || "";
        const __normPlate = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const __getOpenCacheTrips = () => {
    const arr = Array.isArray(window.__fleetPulseViagensCache) ? window.__fleetPulseViagensCache : [];
    return arr.filter((t) => {
      const st = String((t && t.status) || "").toLowerCase();
      const closed = Boolean(t && (t.retorno_em || t.chegada_em || t.data_chegada)) || st === "concluida" || st === "finalizada" || st === "fechada";
      return !closed;
    });
  };
  const __syncSelectLock = () => {
    const openPlates = new Set();
    for (const t of __getOpenCacheTrips()) {
      [t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo, t.veiculo_id].forEach((k) => {
        const n = __normPlate(k);
        if (n) openPlates.add(n);
      });
    }
    document.querySelectorAll("select").forEach((sel) => {
      const card = sel.closest(".card, form, section");
      const ctx = ((sel.id || "") + " " + (sel.name || "") + " " + (card ? card.textContent : "")).toLowerCase();
      if (!ctx.includes("saída") && !ctx.includes("saida")) return;
      if (ctx.includes("chegada") || ctx.includes("retorno")) return;
      for (const opt of sel.options) {
        if (!opt.value) continue;
        const txt = __normPlate(opt.textContent);
        const val = __normPlate(opt.value);
        const blocked = Array.from(openPlates).some((pKey) => (val && val === pKey) || (pKey.length >= 5 && txt.includes(pKey)));
        opt.disabled = blocked;
        if (blocked && sel.value === opt.value) sel.value = "";
      }
    });
  };
  setInterval(__syncSelectLock, 800);
  window.addEventListener("fleetpulse:pulse-refresh", () => setTimeout(__syncSelectLock, 150));
  const cacheOpen = __getOpenCacheTrips().find((t) => {
    const keys = [t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo, t.veiculo_id].map(__normPlate).filter(Boolean);
    return false;
  });
  const open = getLocalOpenTrip({ veiculo, motorista });

      const openByCache = __getOpenCacheTrips().some((t) => {
    const raw = (init && init.body) || "";
    const up = String(raw).toUpperCase();
    return [t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo].filter(Boolean).some((k) => up.includes(String(k).toUpperCase()));
  });
  if (open || openByCache) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        notify("Bloqueado: já existe viagem em aberto para este veículo/motorista. Registe a chegada primeiro.");
      }
    },
    true
  );

  // 2) Bloqueia POST /rest/v1/viagens se já houver viagem aberta no cache local
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();

    if (url.includes("/rest/v1/viagens") && method === "POST") {
      let payload = null;
      try {
        const raw = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
        payload = Array.isArray(raw) ? raw[0] : raw;
      } catch (_) {}

      const open = getLocalOpenTrip({
        veiculo: payload?.veiculo_id || payload?.veiculo_placa || payload?.placa,
        motorista: payload?.motorista_id || payload?.motorista_nome
      });

      if (open) {
        const msg = "Bloqueado: registe a chegada da viagem em aberto antes de abrir outra.";
        notify(msg);
        return new Response(JSON.stringify({ code: "OPEN_TRIP_EXISTS", message: msg }), {
          status: 409,
          headers: { "Content-Type": "application/json" }
        });
      }
    }

    return origFetch(input, init);
  };
})();

(() => {
  const norm = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const getOpenTrips = () => {
    const arr = Array.isArray(window.__fleetPulseViagensCache) ? window.__fleetPulseViagensCache : [];
    return arr.filter((t) => {
      const st = String((t && t.status) || "").toLowerCase();
      const closed = Boolean(t && (t.retorno_em || t.chegada_em || t.data_chegada)) || st === "concluida" || st === "finalizada" || st === "fechada";
      return !closed;
    });
  };
  const getOpenKeys = () => {
    const keys = new Set();
    for (const t of getOpenTrips()) {
      [t.veiculo_id, t.vehicle_id, t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo].forEach((k) => {
        const n = norm(k);
        if (n) keys.add(n);
      });
    }
    return keys;
  };
  const applyLockToSalidaSelect = () => {
    const sel = document.getElementById("vgVeiculoSaida");
    if (!sel) return;
    const openKeys = getOpenKeys();
    for (const opt of sel.options) {
      if (!opt.value) continue;
      const valKey = norm(opt.value);
      const txtKey = norm(opt.textContent);
      const isOpen = Array.from(openKeys).some((k) => (valKey && valKey === k) || (k.length >= 5 && txtKey.includes(k)));
      opt.disabled = isOpen;
      const baseTxt = String(opt.dataset.baseLabel || opt.textContent || "").replace(/\s*\(Em percurso\)\s*$/i, "");
      opt.dataset.baseLabel = baseTxt;
      opt.textContent = isOpen ? `${baseTxt} (Em percurso)` : baseTxt;
      if (isOpen && sel.value === opt.value) {
        sel.value = "";
        sel.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  };
  document.addEventListener("submit", (ev) => {
    const form = ev.target;
    if (!form || !form.querySelector || !form.querySelector("#vgVeiculoSaida")) return;
    const sel = form.querySelector("#vgVeiculoSaida");
    const openKeys = getOpenKeys();
    const valKey = norm(sel && sel.value);
    const txtKey = norm(sel && sel.selectedOptions && sel.selectedOptions[0] && sel.selectedOptions[0].textContent);
    const blocked = Boolean(valKey) && Array.from(openKeys).some((k) => (valKey === k) || (k.length >= 5 && txtKey.includes(k)));
    if (blocked) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      alert("Bloqueado: este veículo já possui viagem em andamento. Registe a chegada primeiro.");
    }
  }, true);
  const start = () => {
    applyLockToSalidaSelect();
    setInterval(applyLockToSalidaSelect, 600);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
  window.addEventListener("fleetpulse:pulse-refresh", () => setTimeout(applyLockToSalidaSelect, 100));
})();


(() => {
  const normPlate = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const getTableOpenPlates = () => {
    const plates = new Set();
    document.querySelectorAll("table tbody tr, tr").forEach((tr) => {
      const txt = (tr.textContent || "").toLowerCase();
      if (!txt.includes("em_andamento") && !txt.includes("em aberto")) return;
      const m = (tr.textContent || "").toUpperCase().match(/\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/g);
      if (m) m.forEach((p) => plates.add(normPlate(p)));
    });
    return plates;
  };
  const syncTableAndCacheLock = () => {
    const sel = document.getElementById("vgVeiculoSaida");
    if (!sel) return;
    const openPlates = getTableOpenPlates();
    const cache = Array.isArray(window.__fleetPulseViagensCache) ? window.__fleetPulseViagensCache : [];
    for (const t of cache) {
      const st = String((t && t.status) || "").toLowerCase();
      const closed = Boolean(t && (t.retorno_em || t.chegada_em || t.data_chegada)) || st === "concluida" || st === "finalizada";
      if (!closed && t) {
        [t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo].forEach((k) => {
          const n = normPlate(k);
          if (n) openPlates.add(n);
        });
      }
    }
    for (const opt of sel.options) {
      if (!opt.value) continue;
      const valKey = normPlate(opt.value);
      const txtKey = normPlate(opt.textContent);
      const blocked = Array.from(openPlates).some((k) => k && ((valKey === k) || (k.length >= 5 && txtKey.includes(k))));
      if (blocked) {
        opt.disabled = true;
        const base = String(opt.dataset.baseLabel || opt.textContent || "").replace(/\s*\(Em percurso\)\s*$/i, "");
        opt.dataset.baseLabel = base;
        opt.textContent = `${base} (Em percurso)`;
        if (sel.value === opt.value) sel.value = "";
      }
    }
  };
  setInterval(syncTableAndCacheLock, 500);
})();


(() => {
  const norm = (v) => String(v || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const collectOpenPlates = () => {
    const set = new Set();
    document.querySelectorAll("table tr").forEach((tr) => {
      const txt = (tr.textContent || "").toLowerCase();
      if (!txt.includes("em_andamento") && !txt.includes("em aberto")) return;
      const matches = (tr.textContent || "").toUpperCase().match(/\b[A-Z]{3}[0-9][A-Z0-9][0-9]{2}\b/g);
      if (matches) matches.forEach((m) => set.add(norm(m)));
    });
    const cache = Array.isArray(window.__fleetPulseViagensCache) ? window.__fleetPulseViagensCache : [];
    for (const t of cache) {
      const st = String((t && t.status) || "").toLowerCase();
      const closed = Boolean(t && (t.retorno_em || t.chegada_em || t.data_chegada)) || st === "concluida" || st === "finalizada";
      if (!closed && t) {
        [t.veiculo_placa, t.placa, t.veiculo_codigo, t.codigo].forEach((k) => {
          const n = norm(k);
          if (n) set.add(n);
        });
      }
    }
    return set;
  };
  const lockSelect = () => {
    const sel = document.getElementById("vgVeiculoSaida");
    if (!sel) return;
    const open = collectOpenPlates();
    for (const opt of sel.options) {
      if (!opt.value) continue;
      const vk = norm(opt.value);
      const tk = norm(opt.textContent);
      const blocked = Array.from(open).some((pKey) => pKey && (vk === pKey || (pKey.length >= 5 && tk.includes(pKey))));
      if (blocked) {
        opt.disabled = true;
        opt.setAttribute("disabled", "disabled");
        const base = String(opt.dataset.baseLabel || opt.textContent || "").replace(/\s*\(Em percurso\)\s*$/i, "");
        opt.dataset.baseLabel = base;
        if (!opt.textContent.includes("(Em percurso)")) opt.textContent = `${base} (Em percurso)`;
        if (sel.value === opt.value) {
          sel.value = "";
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }
    }
  };
  const attach = () => {
    lockSelect();
    const sel = document.getElementById("vgVeiculoSaida");
    if (sel && !sel.dataset.lockObserved) {
      sel.dataset.lockObserved = "1";
      new MutationObserver(lockSelect).observe(sel, { childList: true, subtree: true, attributes: true });
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", attach);
  else attach();
  new MutationObserver(attach).observe(document.body || document.documentElement, { childList: true, subtree: true });
  setInterval(lockSelect, 700);
})();
