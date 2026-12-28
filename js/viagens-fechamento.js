export function formatarDataHoraLocal(isoString) {
  if (!isoString) return "—";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return String(isoString);
  return d.toLocaleString("pt-BR");
}

export function agoraParaDatetimeLocal() {
  const agora = new Date();
  agora.setMinutes(agora.getMinutes() - agora.getTimezoneOffset());
  return agora.toISOString().slice(0, 16);
}

export async function listarViagens(supabase, veiculos = []) {
  const { data, error } = await supabase
    .from("viagens")
    .select("*")
    .order("criado_em", { ascending: false })
    .limit(150);

  if (error) throw error;

  const mapaVeiculos = new Map(veiculos.map((v) => [String(v.id), v]));
  return (data || []).map((v) => {
    const veic = mapaVeiculos.get(String(v.veiculo_id));
    return {
      ...v,
      veiculo_label: veic ? `${[v.codigo, v.placa, v.modelo].filter(Boolean).join(" · ") || "Veículo"}` : (v.veiculo_label || v.veiculo_id || "—")
    };
  });
}

export async function registrarSaidaViagem(supabase, payload) {
  const kmIni = Number(payload.km_inicial);
  if (Number.isNaN(kmIni) || kmIni < 0) {
    throw new Error("Informe um KM inicial válido.");
  }

  const registro = {
    veiculo_id: payload.veiculo_id,
    motorista: String(payload.motorista || "").trim(),
    saida_em: payload.saida_em ? new Date(payload.saida_em).toISOString() : new Date().toISOString(),
    trajeto: String(payload.trajeto || "").trim(),
    km_inicial: kmIni,
    status: "em_andamento"
  };

  const { data, error } = await supabase
    .from("viagens")
    .insert([registro])
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function fecharViagem(supabase, { id, kmInicial, chegadaLocal, kmFinal, obs }) {
  if (!id) throw new Error("Viagem não identificada.");

  const kmIniNum = Number(kmInicial ?? 0);
  const kmFimNum = Number(kmFinal);
  if (Number.isNaN(kmFimNum) || kmFimNum < kmIniNum) {
    throw new Error(`KM final (${kmFimNum}) não pode ser menor que o KM inicial (${kmIniNum}).`);
  }

  if (!chegadaLocal) {
    throw new Error("Informe a data e hora de chegada.");
  }

  const chegadaIso = new Date(chegadaLocal).toISOString();

  const { data: viagem, error } = await supabase
    .from("viagens")
    .update({
      chegada_em: chegadaIso,
      km_final: kmFimNum,
      observacao_chegada: obs?.trim() || null,
      status: "encerrada"
    })
    .eq("id", id)
    .eq("status", "em_andamento")
    .select("id, veiculo_id, km_final, chegada_em")
    .single();

  if (error) throw error;

  if (viagem?.veiculo_id) {
    const { error: vErr } = await supabase
      .from("veiculos")
      .update({ km_atual: kmFimNum })
      .eq("id", viagem.veiculo_id);
    if (vErr) {
      console.warn("Não foi possível atualizar km_atual do veículo:", vErr.message);
    }
  }

  return viagem;
}

export async function excluirViagem(supabase, id) {
  const { error } = await supabase.from("viagens").delete().eq("id", id);
  if (error) throw error;
}

export function renderTabelaViagens(tbodyEl, viagens, { isAdmin = false } = {}) {
  if (!tbodyEl) return;

  if (!viagens.length) {
    tbodyEl.innerHTML = `<tr><td colspan="9">Nenhuma viagem registrada.</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = viagens.map((v) => {
    const aberta = (v.status || "em_andamento") === "em_andamento";
    const statusBadge = aberta
      ? `<span class="status-pill status-ativo">Em andamento</span>`
      : `<span class="status-pill status-baixado">Encerrada</span>`;

    const acaoHtml = aberta
      ? `<button class="primary" type="button" data-fechar-viagem="${v.id}">Fechar viagem</button>`
      : (isAdmin
          ? `<button class="danger" type="button" data-excluir-viagem="${v.id}">Excluir</button>`
          : `<span>Concluída</span>`);

    const kmRodadosTxt = (v.km_final != null && v.km_inicial != null)
      ? `${Math.max(Number(v.km_final) - Number(v.km_inicial), 0)} km`
      : "—";

    return `
      <tr>
        <td>${v.veiculo_label}</td>
        <td>${v.motorista || "—"}</td>
        <td>${formatarDataHoraLocal(v.saida_em)}</td>
        <td>${formatarDataHoraLocal(v.chegada_em)}</td>
        <td title="${v.observacao_chegada || ""}">${v.trajeto || "—"}</td>
        <td>${v.km_inicial ?? "—"}</td>
        <td>${v.km_final ?? "—"} <small style="opacity:.75;">(${kmRodadosTxt})</small></td>
        <td>${statusBadge}</td>
        <td>${acaoHtml}</td>
      </tr>
    `;
  }).join("");
}

