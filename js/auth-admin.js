const LOGIN_ALIAS_EMAIL = {
  "COORDENACAO": "coordenacao@lardosidososbg.com.br",
  "COORDENAÇÃO": "coordenacao@lardosidososbg.com.br",
  "MARCOS FREITAS": "coordenacao@lardosidososbg.com.br"
};

export function resolverEmailLogin(loginInput) {
  const limpo = String(loginInput || "").trim();
  if (!limpo) return "";
  if (limpo.includes("@")) return limpo.toLowerCase();
  const chave = limpo.toUpperCase().replace(/\s+/g, " ");
  return LOGIN_ALIAS_EMAIL[chave] || limpo.toLowerCase();
}

export async function signInAdmin(supabase, loginOuEmail, password) {
  const email = resolverEmailLogin(loginOuEmail);
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;

  const { data: perfil, error: pErr } = await supabase
    .from("perfis")
    .select("role, nome, ativo")
    .eq("id", data.user.id)
    .single();

  if (pErr) throw pErr;
  if (perfil.ativo === false) throw new Error("Perfil inativo.");

  return { user: data.user, role: perfil.role, nome: perfil.nome };
}

export async function signOutAdmin(supabase) {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function adicionarVeiculo(supabase, { codigo, placa, modelo, status = "ativo" }) {
  const { data, error } = await supabase
    .from("veiculos")
    .insert([{ codigo, placa: placa.toUpperCase(), modelo, status }])
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function darBaixaVeiculo(supabase, id, motivoBaixa) {
  const { data, error } = await supabase
    .from("veiculos")
    .update({
      status: "baixado",
      motivo_baixa: motivoBaixa,
      baixado_em: new Date().toISOString()
    })
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function atualizarRegistro(supabase, tabela, id, patch) {
  const { data, error } = await supabase
    .from(tabela)
    .update(patch)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function excluirRegistro(supabase, tabela, id) {
  const { error } = await supabase.from(tabela).delete().eq("id", id);
  if (error) throw error;
}
