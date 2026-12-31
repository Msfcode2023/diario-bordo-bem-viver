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