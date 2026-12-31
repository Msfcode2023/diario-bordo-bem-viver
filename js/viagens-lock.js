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
      const open = getLocalOpenTrip({ veiculo, motorista });

      if (open) {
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

    if (url.includes(`${PROJECT_REF}.supabase.co/rest/v1/viagens`) && method === "POST") {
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