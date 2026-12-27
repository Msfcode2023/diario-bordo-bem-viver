export function renderPulseDashboard(container, { veiculos = [], viagens = [], abastecimentos = [] }) {
  if (!container) return;

  const ativos = veiculos.filter(v => (v.status || "ativo") !== "baixado");
  const baixados = veiculos.filter(v => v.status === "baixado");
  const emAndamento = viagens.filter(t => t.status === "em_andamento");
  const totalLitros = abastecimentos.reduce((acc, a) => acc + Number(a.litros || 0), 0);
  const totalGasto = abastecimentos.reduce((acc, a) => acc + Number(a.valor_total || (Number(a.litros || 0) * Number(a.preco_litro || 0)) || 0), 0);

  const kmPorVeiculo = veiculos.map(v => {
    const vViagens = viagens.filter(t => t.veiculo_id === v.id);
    const km = vViagens.reduce((sum, t) => {
      if (t.km_retorno != null && t.km_saida != null) return sum + Math.max(0, Number(t.km_retorno) - Number(t.km_saida));
      return sum;
    }, 0);
    const litros = abastecimentos.filter(a => a.veiculo_id === v.id).reduce((s, a) => s + Number(a.litros || 0), 0);
    return { id: v.id, label: `${v.codigo || v.placa || "VEIC"} — ${v.modelo || ""}`, km, litros, status: v.status || "ativo" };
  }).sort((a, b) => b.km - a.km);

  const maxKm = Math.max(1, ...kmPorVeiculo.map(x => x.km));

  container.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px;margin-bottom:18px;">
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Frota Ativa</div>
        <div style="font-size:28px;font-weight:700;color:#38bdf8;">${ativos.length}</div>
        <div style="font-size:12px;color:#64748b;">${baixados.length} baixado(s)</div>
      </div>
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Viagens em Andamento</div>
        <div style="font-size:28px;font-weight:700;color:#f59e0b;">${emAndamento.length}</div>
        <div style="font-size:12px;color:#64748b;">${viagens.length} total registradas</div>
      </div>
      <div style="background:linear-gradient(135deg,#0f172a,#1e293b);border:1px solid #334155;border-radius:14px;padding:16px;">
        <div style="font-size:12px;color:#94a3b8;">Volume Abastecido</div>
        <div style="font-size:28px;font-weight:700;color:#22c55e;">${totalLitros.toFixed(1)} L</div>
        <div style="font-size:12px;color:#64748b;">R$ ${totalGasto.toFixed(2)}</div>
      </div>
    </div>

    <div style="background:#0f172a;border:1px solid #334155;border-radius:14px;padding:18px;">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
        <strong>KM Rodado por Veículo (Viagens Fechadas)</strong>
        <span style="font-size:12px;color:#94a3b8;">Bem Viver • Fleet Pulse</span>
      </div>
      ${kmPorVeiculo.slice(0, 8).map(item => {
        const pct = Math.round((item.km / maxKm) * 100);
        return `
          <div style="margin-bottom:10px;">
            <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
              <span>${item.label} ${item.status === "baixado" ? '<em style="color:#f87171;">(baixado)</em>' : ""}</span>
              <span><strong>${item.km.toFixed(1)} km</strong> · ${item.litros.toFixed(1)} L</span>
            </div>
            <div style="height:8px;background:#1e293b;border-radius:999px;overflow:hidden;">
              <div style="width:${pct}%;height:100%;background:linear-gradient(90deg,#0ea5e9,#22c55e);"></div>
            </div>
          </div>
        `;
      }).join("") || '<div style="color:#94a3b8;font-size:13px;">Sem viagens para calcular KM ainda.</div>'}
    </div>
  `;
}

export async function salvarMotorista(supabase, { id, nome_completo, role = "motorista", cnh_mascarada, validade_cnh, ativo = true }) {
  const payload = {
    nome_completo: String(nome_completo || "").trim(),
    role,
    cnh_mascarada: cnh_mascarada ? String(cnh_mascarada).trim() : null,
    validade_cnh: validade_cnh || null,
    ativo: Boolean(ativo)
  };
  if (!payload.nome_completo) throw new Error("Informe o nome completo do motorista.");

  if (id) {
    const { data, error } = await supabase.from("perfis").update(payload).eq("id", id).select().single();
    if (error) throw error;
    return data;
  }
  const { data, error } = await supabase.from("perfis").insert([payload]).select().single();
  if (error) throw error;
  return data;
}

export async function cadastrarTrajetoViagem(supabase, { veiculo_id, condutor_id, destino, finalidade, km_saida, observacoes }) {
  if (!veiculo_id) throw new Error("Selecione o veículo.");
  if (!condutor_id) throw new Error("Selecione o motorista.");
  if (!destino?.trim()) throw new Error("Informe o destino/trajeto.");
  if (!finalidade?.trim()) throw new Error("Informe a finalidade.");

  const { data, error } = await supabase
    .from("viagens")
    .insert([{
      veiculo_id,
      condutor_id,
      destino: destino.trim(),
      finalidade: finalidade.trim(),
      km_saida: Number(km_saida),
      status: "em_andamento",
      observacoes: observacoes ? observacoes.trim() : null
    }])
    .select()
    .single();
  if (error) throw error;
  return data;
}
