export function aplicarTravaAdminUI(isAdmin) {
  const locked = !Boolean(isAdmin);
  document.querySelectorAll("[data-admin-only]").forEach((el) => {
    el.classList.toggle("hidden", locked);
    if (el.tagName === "BUTTON" || el.tagName === "INPUT" || el.tagName === "SELECT" || el.tagName === "TEXTAREA") {
      el.disabled = locked;
    } else {
      el.querySelectorAll("button[type='submit'], [data-admin-action]").forEach((btn) => {
        btn.disabled = locked;
      });
    }
  });
}

export async function listarMotoristasInternos(supabase) {
  const { data, error } = await supabase
    .from("motoristas_internos")
    .select("id, nome_completo, cnh_mascarada, validade_cnh, ativo, observacoes, criado_em")
    .order("nome_completo", { ascending: true });
  if (error) throw error;
  return data || [];
}

export async function salvarMotoristaInterno(supabase, motorista) {
  const payload = {
    nome_completo: String(motorista.nome_completo || "").trim(),
    cnh_mascarada: motorista.cnh_mascarada ? String(motorista.cnh_mascarada).trim() : null,
    validade_cnh: motorista.validade_cnh || null,
    ativo: motorista.ativo !== false,
    observacoes: motorista.observacoes ? String(motorista.observacoes).trim() : null
  };
  if (!payload.nome_completo) throw new Error("Informe o nome completo do motorista.");

  if (motorista.id) {
    const { data, error } = await supabase
      .from("motoristas_internos")
      .update(payload)
      .eq("id", motorista.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from("motoristas_internos")
    .insert([payload])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function registrarSaidaRota(supabase, { veiculo_id, motorista_interno_id, origem, destino, finalidade, km_saida, observacoes }) {
  if (!veiculo_id) throw new Error("Selecione o veículo.");
  if (!motorista_interno_id) throw new Error("Selecione o motorista interno.");
  if (!destino?.trim()) throw new Error("Informe o destino/chegada.");
  if (km_saida === "" || km_saida == null || Number.isNaN(Number(km_saida))) throw new Error("Informe o KM de saída.");

  const obsFinal = [
    origem ? `Origem: ${String(origem).trim()}` : null,
    observacoes ? String(observacoes).trim() : null
  ].filter(Boolean).join(" | ") || null;

  const { data, error } = await supabase
    .from("viagens")
    .insert([{
      veiculo_id,
      condutor_id: motorista_interno_id,
      destino: destino.trim(),
      finalidade: (finalidade || "Rota interna").trim(),
      km_saida: Number(km_saida),
      status: "em_andamento",
      observacoes: obsFinal
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function registrarChegadaRota(supabase, { viagem_id, km_retorno, observacoes }) {
  if (!viagem_id) throw new Error("Selecione a viagem em andamento.");
  if (km_retorno === "" || km_retorno == null || Number.isNaN(Number(km_retorno))) throw new Error("Informe o KM de chegada.");

  const patch = {
    km_retorno: Number(km_retorno),
    retorno_em: new Date().toISOString(),
    status: "concluida"
  };
  if (observacoes) patch.observacoes = String(observacoes).trim();

  const { data, error } = await supabase
    .from("viagens")
    .update(patch)
    .eq("id", viagem_id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function registrarAbastecimentoAdmin(supabase, { veiculo_id, motorista_interno_id, data, posto, combustivel, litros, preco_litro, km }) {
  if (!veiculo_id) throw new Error("Selecione o veículo.");
  const l = Number(litros);
  const p = Number(preco_litro || 0);
  const payload = {
    veiculo_id,
    motorista_interno_id: motorista_interno_id || null,
    data: data || new Date().toISOString().slice(0, 10),
    posto: posto ? String(posto).trim() : null,
    combustivel: combustivel || "Diesel S10",
    litros: l,
    preco_litro: p,
    valor_total: Number((l * p).toFixed(2)),
    km: km !== "" && km != null ? Number(km) : null
  };
  const { data: row, error } = await supabase.from("abastecimentos").insert([payload]).select().single();
  if (error) throw error;
  return row;
}

export function renderPulseDashboard(container, { veiculos = [], viagens = [], abastecimentos = [], motoristas = [] }) {
  if (!container) return;

  const ativos = veiculos.filter(v => (v.status || "ativo") !== "baixado");
  const baixados = veiculos.filter(v => v.status === "baixado");
  const emAndamento = viagens.filter(t => t.status === "em_andamento");
  const motoristasAtivos = motoristas.filter(m => m.ativo !== false);

  const totalLitros = abastecimentos.reduce((acc, a) => acc + Number(a.litros || 0), 0);
  const totalGasto = abastecimentos.reduce(
    (acc, a) => acc + Number(a.valor_total ?? (Number(a.litros || 0) * Number(a.preco_litro || 0)) ?? 0),
    0
  );

  const hoje = new Date();
  const cnhAlerta = motoristas.filter(m => {
    if (!m.validade_cnh) return false;
    const diffDias = (new Date(m.validade_cnh) - hoje) / 86400000;
    return diffDias <= 30;
  });

  const kmPorVeiculo = veiculos.map(v => {
    const vViagens = viagens.filter(t => t.veiculo_id === v.id);
    const km = vViagens.reduce((sum, t) => {
      if (t.km_retorno != null && t.km_saida != null) {
        return sum + Math.max(0, Number(t.km_retorno) - Number(t.km_saida));
      }
      return sum;
    }, 0);
    const litros = abastecimentos
      .filter(a => a.veiculo_id === v.id)
      .reduce((s, a) => s + Number(a.litros || 0), 0);
    const media = litros > 0 && km > 0 ? (km / litros).toFixed(1) : "—";
    return {
      id: v.id,
      label: `${v.codigo || v.placa || "VEIC"} — ${v.modelo || ""}`,
      km,
      litros,
      media,
      status: v.status || "ativo"
    };
  }).sort((a, b) => b.km - a.km);

  const maxKm = Math.max(1, ...kmPorVeiculo.map(x => x.km));

  container.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:18px;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Frota Ativa</div>
        <div style="font-size:28px;font-weight:700;color:#38bdf8;">${ativos.length}</div>
        <div style="font-size:12px;color:#64748b;">${baixados.length} baixado(s)</div>
      </div>
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Rotas em Andamento</div>
        <div style="font-size:28px;font-weight:700;color:#f59e0b;">${emAndamento.length}</div>
        <div style="font-size:12px;color:#64748b;">${viagens.length} rota(s) no total</div>
      </div>
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Abastecimento</div>
        <div style="font-size:28px;font-weight:700;color:#22c55e;">${totalLitros.toFixed(1)} L</div>
        <div style="font-size:12px;color:#64748b;">R$ ${totalGasto.toFixed(2)}</div>
      </div>
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Motoristas Internos</div>
        <div style="font-size:28px;font-weight:700;color:#a78bfa;">${motoristasAtivos.length}</div>
        <div style="font-size:12px;color:${cnhAlerta.length ? "#f87171" : "#64748b"};">${cnhAlerta.length} CNH vencendo/vencida</div>
      </div>
    </div>

    <div style="background:#0f172a;border:1px solid #334155;border-radius:14px;padding:18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <strong>Desempenho por Veículo (KM / Litros / Média)</strong>
        <span style="font-size:12px;color:#94a3b8;">Bem Viver • Fleet Pulse</span>
      </div>
      ${kmPorVeiculo.slice(0, 10).map(item => {
        const pct = Math.round((item.km / maxKm) * 100);
        return `
          <div style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;margin-bottom:4px;">
              <span>${item.label} ${item.status === "baixado" ? '<em style="color:#f87171;">(baixado)</em>' : ""}</span>
              <span style="white-space:nowrap;"><strong>${item.km.toFixed(1)} km</strong> · ${item.litros.toFixed(1)} L · ${item.media} km/L</span>
            </div>
            <div style="height:8px;background:#1e293b;border-radius:999px;overflow:hidden;">
              <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#0ea5e9,#22c55e);"></div>
            </div>
          </div>
        `;
      }).join("") || '<div style="color:#94a3b8;font-size:13px;">Sem rotas concluídas ainda.</div>'}
    </div>
  `;
}
