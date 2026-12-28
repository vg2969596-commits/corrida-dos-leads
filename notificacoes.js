// NOTIFICAÇÕES NO CELULAR
// Cada aparelho que ativa vira uma inscrição no banco; o serviço
// "avisar-meta" (Supabase) envia para todas elas.
const URL_AVISOS = `${SUPABASE_URL}/functions/v1/avisar-meta`;
const conviteAvisos = document.getElementById("convite-avisos");
const CONVITE_RESPONDIDO = "animaleads-convite-respondido";

function appInstalado() {
  return navigator.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

function chaveParaBytes(chave) {
  const base64 = chave.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function salvarInscricao(inscricao) {
  const { endpoint, keys } = inscricao.toJSON();
  const { error } = await supabaseClient.rpc("salvar_inscricao_push", {
    p_endpoint: endpoint,
    p_p256dh: keys.p256dh,
    p_auth: keys.auth,
  });
  if (error) throw error;
}

// Inscreve o aparelho (ou renova o cadastro, se já estiver inscrito).
async function inscreverAparelho() {
  const registro = await navigator.serviceWorker.ready;
  let inscricao = await registro.pushManager.getSubscription();
  if (!inscricao) {
    const resposta = await fetch(URL_AVISOS);
    if (!resposta.ok) throw new Error("serviço de avisos indisponível");
    const { chavePublica } = await resposta.json();
    inscricao = await registro.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: chaveParaBytes(chavePublica),
    });
  }
  await salvarInscricao(inscricao);
}

// Ao abrir: quem já ativou é renovado em silêncio; quem abriu o app
// instalado e nunca respondeu vê o convite. A resposta fica guardada porque
// alguns celulares voltam a dizer "default" mesmo depois de a pessoa responder.
async function prepararAvisos() {
  const suporta = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!suporta || !supabaseClient) return;
  const registro = await navigator.serviceWorker.register("sw.js");
  const jaInscrito = await registro.pushManager.getSubscription();
  if (Notification.permission === "granted" || jaInscrito) return inscreverAparelho();

  const respondeu = localStorage.getItem(CONVITE_RESPONDIDO);
  if (Notification.permission === "default" && appInstalado() && !respondeu) conviteAvisos.showModal();
}

// O celular só mostra o pedido de permissão depois de um toque da pessoa.
async function aceitarAvisos() {
  const botao = document.getElementById("btn-ativar-avisos");
  botao.disabled = true;
  try {
    const permissao = await Notification.requestPermission();
    localStorage.setItem(CONVITE_RESPONDIDO, "sim");
    conviteAvisos.close();
    if (permissao === "granted") await inscreverAparelho();
  } catch (erro) {
    console.error(erro);
    alert("Não foi possível ativar os avisos agora. Tente de novo em instantes.");
  } finally {
    botao.disabled = false;
  }
}

// PAINEL ADMIN: aviso automático e envio na hora
function textoProximoAviso() {
  if (!avisoAtivo) return "Aviso automático desligado.";
  if (!metaInicio || !metaFim) return "Escolha as datas da meta para o aviso automático funcionar.";
  const dia = new Date();
  if (dia.getHours() >= avisoHora) dia.setDate(dia.getDate() + 1);
  dia.setHours(0, 0, 0, 0);
  const inicio = lerData(metaInicio);
  const proximo = dia < inicio ? inicio : dia;
  if (proximo > lerData(metaFim)) return "A meta terminou: não há próximo aviso.";
  const data = proximo.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `Próximo aviso: ${data} às ${avisoHora}h. Depois, todo dia até ${formatarData(metaFim)}.`;
}

function renderConfigAvisos() {
  const hora = document.getElementById("aviso-hora");
  if (!hora.options.length) {
    for (let h = 7; h <= 21; h++) hora.add(new Option(`${h}h`, h));
  }
  hora.value = avisoHora;
  document.getElementById("aviso-ativo").checked = avisoAtivo;
  document.getElementById("aviso-situacao").textContent = textoProximoAviso();
}

async function salvarConfigAvisos() {
  const ativo = document.getElementById("aviso-ativo").checked;
  const hora = Number(document.getElementById("aviso-hora").value);
  const { data, error } = await supabaseClient
    .from("configuracoes")
    .update({ aviso_ativo: ativo, aviso_hora: hora })
    .eq("id", 1)
    .select("id");
  if (error) return alert("Erro ao salvar o aviso: " + error.message);
  if (data.length === 0) return alert(MSG_SESSAO);
  avisoAtivo = ativo;
  avisoHora = hora;
  renderConfigAvisos();
  alert("Aviso automático salvo!");
}

async function enviarAvisoAgora() {
  const { data } = await supabaseClient.auth.getSession();
  if (!data.session) return alert("Sua sessão expirou. Entre de novo no painel.");
  if (!confirm("Enviar agora o aviso da meta para todos os celulares ativados?")) return;
  try {
    const resposta = await fetch(URL_AVISOS, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.session.access_token}` },
      body: JSON.stringify({ acao: "agora" }),
    });
    const r = await resposta.json();
    alert(resposta.ok ? `Aviso enviado para ${r.enviados} de ${r.aparelhos} aparelhos.` : r.erro);
  } catch {
    alert("Não foi possível enviar agora. Tente de novo em instantes.");
  }
}

prepararAvisos().catch(console.error);
