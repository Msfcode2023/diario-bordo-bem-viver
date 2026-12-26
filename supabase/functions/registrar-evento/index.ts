import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Não autenticado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Sessão inválida" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const acao = body.acao;

    if (acao === "abrir_viagem") {
      const { veiculo_id, km_saida, destino, finalidade, checklist_saida, observacoes } = body;

      const { data: abertas } = await supabase
        .from("viagens")
        .select("id")
        .eq("veiculo_id", veiculo_id)
        .eq("status", "em_andamento")
        .limit(1);

      if (abertas && abertas.length > 0) {
        return new Response(JSON.stringify({ error: "Já existe viagem em andamento para este veículo." }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data, error } = await supabase
        .from("viagens")
        .insert({
          veiculo_id,
          condutor_id: user.id,
          status: "em_andamento",
          km_saida,
          destino,
          finalidade,
          checklist_saida: checklist_saida ?? {},
          observacoes: observacoes ?? null,
        })
        .select()
        .single();

      if (error) throw error;
      return new Response(JSON.stringify({ viagem: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (acao === "fechar_viagem") {
      const { viagem_id, km_retorno, checklist_retorno, observacoes } = body;

      const { data: viagem, error: fetchErr } = await supabase
        .from("viagens")
        .select("*")
        .eq("id", viagem_id)
        .single();

      if (fetchErr || !viagem) {
        return new Response(JSON.stringify({ error: "Viagem não encontrada." }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (Number(km_retorno) < Number(viagem.km_saida)) {
        return new Response(JSON.stringify({ error: "KM de retorno não pode ser menor que o KM de saída." }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data, error } = await supabase
        .from("viagens")
        .update({
          status: "concluida",
          retorno_em: new Date().toISOString(),
          km_retorno,
          checklist_retorno: checklist_retorno ?? {},
          observacoes: observacoes ?? viagem.observacoes,
        })
        .eq("id", viagem_id)
        .select()
        .single();

      if (error) throw error;
      return new Response(JSON.stringify({ viagem: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Ação inválida" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
