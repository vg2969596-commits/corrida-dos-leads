import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
import { montarAviso } from "./aviso.js";

const ADMIN = "admin@corridadosleads.local";
const SITE = "https://vg2969596-commits.github.io";
const cors = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, content-type",
};
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const responder = (dados: unknown, status = 200) => Response.json(dados, { status, headers: cors });

// O par de chaves nasce aqui na primeira vez e a parte privada nunca sai do banco.
async function lerChaves() {
  const ler = () => db.from("push_chaves").select("publica, privada").eq("id", 1).maybeSingle();
  let { data, error } = await ler();
  if (error) throw error;
  if (!data) {
    const nova = webpush.generateVAPIDKeys();
    await db.from("push_chaves").insert({ id: 1, publica: nova.publicKey, privada: nova.privateKey });
    ({ data, error } = await ler());
    if (error || !data) throw error ?? new Error("sem chaves");
  }
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const chaves = await lerChaves();
    if (req.method === "GET") return responder({ chavePublica: chaves.publica });
    if (req.method !== "POST") return responder({ erro: "Método inválido" }, 405);

    const { acao } = await req.json().catch(() => ({}));
    const agora = acao === "agora";
    if (agora) {
      const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
      const { data } = await db.auth.getUser(token);
      if (data.user?.email !== ADMIN) return responder({ erro: "Acesso negado" }, 403);
    } else if (acao !== "diario") {
      return responder({ erro: "Ação inválida" }, 400);
    }

    const [config, equipe] = await Promise.all([
      db.from("configuracoes").select("*").eq("id", 1).single(),
      db.from("recepcionistas").select("leads_mes").eq("ativo", true),
    ]);
    if (config.error || equipe.error) throw config.error ?? equipe.error;
    const total = equipe.data.reduce((soma, r) => soma + r.leads_mes, 0);
    const { hoje, hora, aviso } = montarAviso(config.data, total, new Date(), agora);
    if (!aviso) return responder({ erro: "Não há meta ativa hoje. Confira as datas da meta." }, agora ? 409 : 200);

    if (!agora) {
      // O agendador chama de hora em hora; só envia na hora escolhida, uma vez por dia.
      if (!config.data.aviso_ativo || hora !== config.data.aviso_hora) return responder({ erro: "Fora do horário" });
      const { error } = await db.from("push_envios").insert({ data: hoje });
      if (error) return responder({ erro: "Aviso de hoje já enviado" });
    }

    webpush.setVapidDetails(SITE, chaves.publica, chaves.privada);
    const { data: aparelhos, error } = await db.from("push_inscricoes").select("*");
    if (error) throw error;
    const vencidos: string[] = [];
    let enviados = 0;
    await Promise.all(aparelhos.map(async (a) => {
      try {
        await webpush.sendNotification(
          { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
          JSON.stringify(aviso),
          { TTL: 43200, urgency: "high", timeout: 10000 },
        );
        enviados++;
      } catch (e) {
        if ([404, 410].includes(e.statusCode)) vencidos.push(a.endpoint);
        else console.error("falha no envio", e.statusCode ?? e.message);
      }
    }));
    if (vencidos.length) await db.from("push_inscricoes").delete().in("endpoint", vencidos);
    return responder({ enviados, aparelhos: aparelhos.length });
  } catch (e) {
    console.error(e);
    return responder({ erro: "Erro interno no serviço de avisos" }, 500);
  }
});
