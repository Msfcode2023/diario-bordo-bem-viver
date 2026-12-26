import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export function criarClienteBackend({ url, anonKey }) {
  if (!url || !anonKey) return null;
  const supabase = createClient(url, anonKey);

  return {
    supabase,
    async login(email, password) {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return data;
    },
    async logout() {
      await supabase.auth.signOut();
    },
    async sessaoAtual() {
      const { data } = await supabase.auth.getSession();
      return data.session;
    },
    async perfilAtual() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return null;
      const { data, error } = await supabase
        .from("perfis")
        .select("*")
        .eq("id", user.id)
        .single();
      if (error) throw error;
      return data;
    },
    async listarVeiculos() {
      const { data, error } = await supabase.from("veiculos").select("*").order("nome");
      if (error) throw error;
      return data;
    },
    async painelGerencial() {
      const { data, error } = await supabase.from("vw_painel_gerencial").select("*");
      if (error) throw error;
      return data;
    },
    async listarViagens(veiculoId = null) {
      let query = supabase
        .from("viagens")
        .select("*, veiculos(nome, placa, codigo_qr), perfis(nome_completo, role)")
        .order("saida_em", { ascending: false })
        .limit(100);
      if (veiculoId) query = query.eq("veiculo_id", veiculoId);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
    async abrirViagem(payload) {
      const { data, error } = await supabase.functions.invoke("registrar-evento", {
        body: { acao: "abrir_viagem", ...payload },
      });
      if (error) throw error;
      return data.viagem;
    },
    async fecharViagem(payload) {
      const { data, error } = await supabase.functions.invoke("registrar-evento", {
        body: { acao: "fechar_viagem", ...payload },
      });
      if (error) throw error;
      return data.viagem;
    },
    async registrarAbastecimento(payload) {
      const { data, error } = await supabase.from("abastecimentos").insert(payload).select().single();
      if (error) throw error;
      return data;
    },
    async registrarManutencao(payload) {
      const { data, error } = await supabase.from("manutencoes").insert(payload).select().single();
      if (error) throw error;
      return data;
    },
    async listarAuditoria() {
      const { data, error } = await supabase
        .from("auditoria_lgpd")
        .select("*")
        .order("ocorrido_em", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data;
    },
  };
}