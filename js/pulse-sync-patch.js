(() => {
  if (window.__pulseSyncPatchV2) return;
  window.__pulseSyncPatchV2 = true;

  const PROJECT_REF = "aigtimkrxaguyvdegxnj";
  const cache = { viagens: null, abastecimentos: null, veiculos: null, oficina: null };

  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const mirrorLocal = (key, arr) => {
    try {
      if (Array.isArray(arr) && arr.length > 0) {
        localStorage.setItem(key, JSON.stringify(arr));
      }
    } catch (_) {}
  };

  const captureJson = (url, data) => {
    if (!Array.isArray(data)) return;
    if (url.includes("/rest/v1/viagens")) {
      cache.viagens = data;
      window.__fleetPulseViagensCache = data;
      mirrorLocal("db_vg_v5", data);
    } else if (url.includes("/rest/v1/abastecimentos")) {
      cache.abastecimentos = data;
      mirrorLocal("db_ab_v5", data);
    } else if (url.includes("/rest/v1/veiculos")) {
      cache.veiculos = data;
      mirrorLocal("db_v_v5", data);
    } else if (/\/rest\/v1\/(oficina|os|manutencoes)/.test(url)) {
      cache.oficina = data;
      mirrorLocal("db_mn_v5", data);
    }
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
  };

  let timer = null;
  const scheduleSync = () => {
    clearTimeout(timer);
    timer = setTimeout(syncPulseTextFallback, 180);
  };

  window.addEventListener("fleetpulse:pulse-refresh", scheduleSync);
  document.addEventListener("DOMContentLoaded", () => setTimeout(scheduleSync, 500));
})();