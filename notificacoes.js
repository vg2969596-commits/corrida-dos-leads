// NOTIFICAÇÕES NO CELULAR
// Cada aparelho que ativa vira uma inscrição no banco; o serviço
// "avisar-meta" (Supabase) envia para todas elas.
const URL_AVISOS = `${SUPABASE_URL}/functions/v1/avisar-meta`;
const botaoAvisos = document.getElementById("btn-avisos");
const textoAvisos = document.getElementById("texto-avisos");

function mostrarAvisos(texto, rotuloBotao) {
  textoAvisos.textContent = texto;
  botaoAvisos.hidden = !rotuloBotao;
  if (rotuloBotao) botaoAvisos.textContent = rotuloBotao;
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

async function prepararAvisos() {
  const suporta = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (!suporta) {
    const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    mostrarAvisos(
      iphone
        ? "No iPhone: abra no Safari, toque em Compartilhar, escolha “Adicionar à Tela de Início” e abra o app pelo novo ícone para ativar os avisos."
        : "Este navegador não recebe avisos. No celular, abra pelo Chrome.",
    );
    return;
  }

  await navigator.serviceWorker.register("sw.js");
  if (Notification.permission === "denied") {
    mostrarAvisos("Os avisos estão bloqueados neste aparelho. Libere as notificações deste site nas configurações do navegador.");
    return;
  }
  const registro = await navigator.serviceWorker.ready;
  const inscricao = await registro.pushManager.getSubscription();
  if (inscricao && Notification.permission === "granted") {
    mostrarAvisos("🔔 Avisos ativados neste aparelho.", "Desativar");
    await salvarInscricao(inscricao); // renova o cadastro, caso tenha sido limpo
  } else {
    mostrarAvisos("Receba no celular o prazo da meta e quantos leads faltam por dia.", "🔔 Ativar avisos");
  }
}

async function alternarAvisos() {
  botaoAvisos.disabled = true;
  try {
    const registro = await navigator.serviceWorker.ready;
    const atual = await registro.pushManager.getSubscription();
    if (atual) {
      const { error } = await supabaseClient.rpc("remover_inscricao_push", { p_endpoint: atual.endpoint });
      if (error) throw error;
      await atual.unsubscribe();
    } else {
      // O pedido de permissão precisa vir logo após o toque (exigência do iPhone).
      if ((await Notification.requestPermission()) === "granted") {
        const resposta = await fetch(URL_AVISOS);
        if (!resposta.ok) throw new Error("serviço de avisos indisponível");
        const { chavePublica } = await resposta.json();
        const nova = await registro.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: chaveParaBytes(chavePublica),
        });
        try {
          await salvarInscricao(nova);
        } catch (erro) {
          await nova.unsubscribe();
          throw erro;
        }
      }
    }
    await prepararAvisos();
  } catch (erro) {
    console.error(erro);
    alert("Não foi possível mudar os avisos agora. Tente de novo em instantes.");
  } finally {
    botaoAvisos.disabled = false;
  }
}

// Botão do Painel Admin: envia o aviso da meta para todos na hora.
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

prepararAvisos().catch((erro) => {
  console.error(erro);
  mostrarAvisos("Não foi possível preparar os avisos agora. Recarregue a página.");
});
