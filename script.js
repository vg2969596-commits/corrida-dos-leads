// --- CONFIGURAÇÃO DEFINITIVA DO SUPABASE (CORRIDA DOS LEADS) ---
const SUPABASE_URL = "https://wpawajkguxvofpexhufn.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_4uAvBCGWXgPG_lyfyWeP0g_OyIivucf";

// Inicializa o cliente do Supabase
const supabaseClient = window.supabase
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

let metaEquipe = 100; // meta digitada pelo gestor: total da equipe
let metaMensalIndividual = 100; // parte de cada pessoa (calculada)
let metaInicio = null; // "AAAA-MM-DD"
let metaFim = null;
let avisoAtivo = true; // aviso automático diário no celular
let avisoHora = 10;
let recepcionistas = [];
let isAdminView = false;

// Conta única do Painel Admin no Supabase Auth (login real, validado no servidor).
// A tela só pede a senha; esse e-mail fica fixo e escondido do usuário.
const ADMIN_EMAIL = "admin@corridadosleads.local";

const DIAS_PARA_ALERTA = 3;
const MSG_SESSAO = "Nada foi salvo: sua sessão expirou. Saia da conta e entre de novo.";
const MSG_CONEXAO = "Sem conexão com o servidor. Confira a internet e recarregue a página.";

// 0. CONTAS DO PERÍODO DA META
// Meia-noite local: evita que "2026-01-31" vire dia 30 por causa do fuso horário.
function lerData(iso) {
  return iso ? new Date(`${iso}T00:00:00`) : null;
}

function formatarData(iso) {
  return lerData(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function diferencaEmDias(de, ate) {
  return Math.round((ate - de) / 86400000);
}

// Devolve a fase da meta e quantos dias restam, contando o dia de hoje.
function calcularPeriodo(inicioIso, fimIso) {
  if (!inicioIso || !fimIso) return { fase: "sem-prazo", dias: 0 };
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const inicio = lerData(inicioIso);
  const fim = lerData(fimIso);
  if (hoje < inicio) return { fase: "futura", dias: diferencaEmDias(inicio, fim) + 1 };
  if (hoje > fim) return { fase: "encerrada", dias: 0 };
  return { fase: "ativa", dias: diferencaEmDias(hoje, fim) + 1 };
}

function plural(quantidade, singular, plural) {
  return `${quantidade} ${quantidade === 1 ? singular : plural}`;
}

// Divide a meta da equipe igualmente, arredondando para cima.
function metaPorPessoa(meta) {
  return Math.ceil(meta / Math.max(1, recepcionistas.length));
}

function leadsQueFaltam(rec) {
  return Math.max(0, metaMensalIndividual - rec.leads_mes);
}

function renderAvisoMeta() {
  const el = document.getElementById("meta-aviso");
  if (!el) return;
  const { fase, dias } = calcularPeriodo(metaInicio, metaFim);
  el.hidden = fase === "sem-prazo";
  el.classList.toggle("urgente", fase === "ativa" && dias <= DIAS_PARA_ALERTA);
  if (el.hidden) return;

  const meta = plural(metaEquipe, "lead", "leads");
  const total = recepcionistas.reduce((soma, rec) => soma + rec.leads_mes, 0);
  const faltaEquipe = Math.max(0, metaEquipe - total);
  let titulo;
  let texto;

  if (fase === "futura") {
    titulo = `🚦 Nova meta começa em ${formatarData(metaInicio)}`;
    texto = `A equipe tem que pegar ${meta} até ${formatarData(metaFim)}: cerca de ${Math.ceil(metaEquipe / dias)} por dia.`;
  } else if (fase === "encerrada") {
    titulo = `🏁 Meta encerrada em ${formatarData(metaFim)}`;
    texto = "Confira o resultado final no ranking.";
  } else if (faltaEquipe === 0) {
    titulo = "🎉 A equipe bateu a meta!";
    texto = `Foram ${plural(total, "lead", "leads")} de uma meta de ${metaEquipe}. Parabéns!`;
  } else {
    titulo =
      dias === 1
        ? "🔥 Último dia da meta!"
        : dias <= DIAS_PARA_ALERTA
          ? `⏰ A meta está acabando: restam ${dias} dias!`
          : `🎯 Restam ${dias} dias para bater a meta`;
    texto = `A meta da equipe é de ${meta} até ${formatarData(metaFim)}. ${faltaEquipe === 1 ? "Falta" : "Faltam"} ${faltaEquipe}: é preciso pegar ${plural(Math.ceil(faltaEquipe / dias), "lead", "leads")} por dia, juntos.`;
  }

  const strong = document.createElement("strong");
  strong.textContent = titulo;
  const p = document.createElement("p");
  p.textContent = texto;
  el.replaceChildren(strong, p);
}

// Frase de ritmo de cada pessoa na pista.
function textoRitmo(rec) {
  const falta = leadsQueFaltam(rec);
  if (falta === 0) return "✅ Fez a sua parte da meta!";
  const { fase, dias } = calcularPeriodo(metaInicio, metaFim);
  const faltam = `${falta === 1 ? "Falta" : "Faltam"} ${plural(falta, "lead", "leads")}`;
  return fase === "ativa" ? `${faltam} · ${Math.ceil(falta / dias)} por dia` : faltam;
}

// 1. CARREGAR DADOS DO BANCO
async function carregarDadosDoBanco() {
  if (!supabaseClient) {
    console.error("Erro crítico: Cliente Supabase não carregou.");
    return;
  }

  try {
    console.log("Buscando dados do Supabase...");

    // Busca configurações
    const { data: configData, error: configError } = await supabaseClient
      .from("configuracoes")
      .select("*")
      .limit(1)
      .single();

    if (configError) {
      console.warn("Aviso na tabela configuracoes:", configError.message);
    } else if (configData) {
      metaEquipe = configData.meta_mensal;
      metaInicio = configData.data_inicio ?? null;
      metaFim = configData.data_fim ?? null;
      avisoAtivo = configData.aviso_ativo ?? true;
      avisoHora = configData.aviso_hora ?? 10;
    }

    // Busca recepcionistas
    const { data: recData, error: recError } = await supabaseClient
      .from("recepcionistas")
      .select("*")
      .eq("ativo", true);

    if (recError) {
      console.error("Erro ao buscar recepcionistas:", recError.message);
    } else if (recData) {
      recepcionistas = recData;
      console.log("Recepcionistas carregados com sucesso:", recepcionistas);
    }

    renderApp();
  } catch (err) {
    console.error("Erro inesperado na conexão com o Supabase:", err);
  }
}

// 2. ALTERNAR TELAS
function toggleView() {
  isAdminView = !isAdminView;
  const rankView = document.getElementById("view-ranking");
  const adminView = document.getElementById("view-admin");
  const btn = document.getElementById("btn-switch-view");

  if (!rankView || !adminView || !btn) return;

  if (isAdminView) {
    rankView.classList.remove("active");
    adminView.classList.add("active");
    btn.innerText = "🏆 Ver Pista";
    renderAdminPanel();
  } else {
    adminView.classList.remove("active");
    rankView.classList.add("active");
    btn.innerText = "⚙️ Painel Admin";
    carregarDadosDoBanco();
  }
}

// 3. RENDERIZAR TELA PRINCIPAL (PISTA E PÓDIO)
function renderApp() {
  if (!recepcionistas) return;

  recepcionistas.sort((a, b) => b.leads_mes - a.leads_mes);
  metaMensalIndividual = metaPorPessoa(metaEquipe);
  renderAvisoMeta();

  const podiumEl = document.getElementById("podium");
  if (podiumEl) {
    podiumEl.innerHTML = "";
    const posClasses = ["second", "first", "third"];
    const podiumOrder = [
      recepcionistas[1],
      recepcionistas[0],
      recepcionistas[2],
    ];

    podiumOrder.forEach((rec, index) => {
      if (!rec) return;
      const realPos = index === 1 ? 1 : index === 0 ? 2 : 3;
      const medal = realPos === 1 ? "🥇" : realPos === 2 ? "🥈" : "🥉";

      const card = document.createElement("div");
      card.className = `podium-card ${posClasses[index]}`;
      card.innerHTML = `
        <div class="podium-medal">${medal}</div>
        <div class="podium-name">${rec.nome}</div>
        <div class="podium-score">${rec.leads_mes} leads</div>
      `;
      podiumEl.appendChild(card);
    });
  }

  const listEl = document.getElementById("ranking-list");
  if (listEl) {
    listEl.innerHTML = "";
    recepcionistas.forEach((rec, index) => {
      const percentual = Math.min(
        Math.round((rec.leads_mes / metaMensalIndividual) * 100),
        100,
      );
      const row = document.createElement("div");
      row.className = "runner-row";
      row.innerHTML = `
        <div class="runner-info">
            <span>#${index + 1} - ${rec.nome}</span>
            <span>${rec.leads_mes} leads</span>
        </div>
        <div class="track">
            <div class="horse-bar" style="width: ${percentual}%;" data-tooltip="${rec.leads_mes} de ${metaMensalIndividual} leads (${percentual}%)"></div>
        </div>
        <div class="runner-ritmo">${textoRitmo(rec)}</div>
      `;
      listEl.appendChild(row);
    });
  }

  const totalSomaLeads = recepcionistas.reduce(
    (acc, curr) => acc + curr.leads_mes,
    0,
  );
  const metaGlobalEquipe = metaEquipe;
  const percentualGlobal =
    metaGlobalEquipe > 0
      ? Math.min(Math.round((totalSomaLeads / metaGlobalEquipe) * 100), 100)
      : 0;

  const statsEl = document.getElementById("global-stats");
  const barEl = document.getElementById("global-bar");

  if (statsEl)
    statsEl.innerText = `${totalSomaLeads} / ${metaGlobalEquipe} leads (${percentualGlobal}%)`;
  if (barEl) barEl.style.width = `${percentualGlobal}%`;
}

// 4. RENDERIZAR PAINEL ADMIN
async function renderAdminPanel() {
  const loginBox = document.getElementById("admin-login-box");
  const painelConteudo = document.getElementById("admin-painel-conteudo");
  if (!loginBox || !painelConteudo) return;

  // Mostra o login já de início: a tela nunca fica vazia se a conexão falhar.
  loginBox.style.display = "block";
  painelConteudo.style.display = "none";
  if (!supabaseClient) {
    document.getElementById("login-erro").textContent = MSG_CONEXAO;
    return;
  }

  const { data } = await supabaseClient.auth.getSession();
  if (!data.session) return;

  loginBox.style.display = "none";
  painelConteudo.style.display = "block";

  const metaInput = document.getElementById("input-meta-individual");
  if (metaInput) metaInput.value = metaEquipe;
  document.getElementById("input-meta-inicio").value = metaInicio ?? "";
  document.getElementById("input-meta-fim").value = metaFim ?? "";
  atualizarPreviaMeta();
  renderConfigAvisos();

  const lancContainer = document.getElementById("lancamento-inputs");
  if (lancContainer) {
    lancContainer.innerHTML = "";
    recepcionistas.forEach((rec, idx) => {
      lancContainer.innerHTML += `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="font-weight: 600; color: #fff;">${rec.nome} (Atual: ${rec.leads_mes})</span>
            <input type="number" id="add-lead-${idx}" class="form-control" style="width: 100px;" placeholder="+ leads" value="0">
        </div>
      `;
    });
  }

  const gestaoContainer = document.getElementById("lista-gerenciamento");
  if (gestaoContainer) {
    gestaoContainer.innerHTML = "";
    recepcionistas.forEach((rec) => {
      gestaoContainer.innerHTML += `
        <div class="team-manage-row" style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
            <span style="color: #fff;">${rec.nome}</span>
            <button class="btn-toggle" style="color: #ef4444; border-color: #ef4444; background: transparent; padding: 4px 8px; border-radius: 6px; cursor: pointer;" onclick="removerRecepcionista(${rec.id})">Remover</button>
        </div>
      `;
    });
  }
}

// 4.1 LOGIN / LOGOUT DO ADMIN (Supabase Auth)
async function loginAdmin(evento) {
  evento.preventDefault();
  const campo = document.getElementById("login-senha");
  const erro = document.getElementById("login-erro");
  const botao = document.getElementById("btn-login");
  erro.textContent = "";

  if (!supabaseClient) {
    erro.textContent = MSG_CONEXAO;
    return;
  }
  if (!campo.value) {
    erro.textContent = "Digite a senha.";
    return;
  }

  botao.disabled = true;
  botao.textContent = "Entrando...";
  const { error } = await supabaseClient.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: campo.value,
  });
  botao.disabled = false;
  botao.textContent = "Entrar";

  if (error) {
    erro.textContent =
      error.code === "invalid_credentials"
        ? "Senha incorreta. Confira maiúsculas, minúsculas e espaços."
        : "Não foi possível entrar: " + error.message;
    return;
  }
  campo.value = "";
  renderAdminPanel();
}

async function logoutAdmin() {
  if (!supabaseClient) return;
  await supabaseClient.auth.signOut();
  renderAdminPanel();
}

// 5. META: PRÉVIA, SALVAR E REINICIAR
function lerFormularioMeta() {
  return {
    meta: parseInt(document.getElementById("input-meta-individual").value, 10),
    inicio: document.getElementById("input-meta-inicio").value,
    fim: document.getElementById("input-meta-fim").value,
  };
}

function erroNaMeta({ meta, inicio, fim }) {
  if (!(meta > 0)) return "Digite uma meta maior que zero.";
  if (!inicio || !fim) return "Escolha o dia em que a meta começa e o dia em que termina.";
  if (fim < inicio) return "O último dia precisa ser depois do primeiro.";
  return null;
}

function atualizarPreviaMeta() {
  const form = lerFormularioMeta();
  const erro = erroNaMeta(form);
  const dias = erro ? 0 : diferencaEmDias(lerData(form.inicio), lerData(form.fim)) + 1;
  document.getElementById("previa-meta").textContent =
    erro ??
    `${plural(dias, "dia", "dias")} de meta: a equipe precisa de cerca de ${Math.ceil(form.meta / dias)} leads por dia. Dividindo por ${plural(recepcionistas.length, "pessoa", "pessoas")}, são ${metaPorPessoa(form.meta)} para cada uma no período.`;
}

async function atualizarMeta() {
  if (!supabaseClient) return;
  const form = lerFormularioMeta();
  const erro = erroNaMeta(form);
  if (erro) return alert(erro);

  const { data, error } = await supabaseClient
    .from("configuracoes")
    .update({ meta_mensal: form.meta, data_inicio: form.inicio, data_fim: form.fim })
    .eq("id", 1)
    .select("id");

  if (error) return alert("Erro ao salvar a meta: " + error.message);
  if (data.length === 0) return alert(MSG_SESSAO);
  alert("Meta salva! Os leads já lançados foram mantidos.");
  toggleView();
}

// Guarda o resultado atual no histórico, zera os leads e começa o novo período.
// Tudo acontece numa única operação no banco (função iniciar_nova_meta).
async function iniciarNovaMeta() {
  if (!supabaseClient) return;
  const form = lerFormularioMeta();
  const erro = erroNaMeta(form);
  if (erro) return alert(erro);

  const confirmou = confirm(
    `Zerar os leads de todos e iniciar a meta de ${form.meta} leads para a equipe, de ${formatarData(form.inicio)} a ${formatarData(form.fim)}?\n\nO resultado atual fica guardado no histórico.`,
  );
  if (!confirmou) return;

  const { error } = await supabaseClient.rpc("iniciar_nova_meta", {
    p_meta: form.meta,
    p_inicio: form.inicio,
    p_fim: form.fim,
  });
  if (error) return alert("Não foi possível iniciar a nova meta: " + error.message);
  alert("Nova meta iniciada!");
  toggleView();
}

// 6. SALVAR LANÇAMENTOS DE LEADS
async function salvarLancamentos() {
  if (!supabaseClient) return;

  for (let idx = 0; idx < recepcionistas.length; idx++) {
    const rec = recepcionistas[idx];
    const inputEl = document.getElementById(`add-lead-${idx}`);
    const addVal = inputEl ? parseInt(inputEl.value) || 0 : 0;

    if (addVal !== 0) {
      const novoTotal = rec.leads_mes + addVal;
      const { data: salvos, error } = await supabaseClient
        .from("recepcionistas")
        .update({ leads_mes: novoTotal })
        .eq("id", rec.id)
        .select("id");

      if (error) {
        alert("Erro ao salvar leads para " + rec.nome + ": " + error.message);
        return;
      }
      if (salvos.length === 0) {
        alert(MSG_SESSAO);
        return;
      }
      rec.leads_mes = novoTotal; // evita somar duas vezes se um próximo falhar
      if (inputEl) inputEl.value = 0;

      // Registra no log central do ecossistema (tabela `eventos`), para
      // consolidar os resultados de todos os projetos em um único lugar
      // (hub / planilha do Google Sheets sincronizada).
      try {
        const { error: erroEvento } = await supabaseClient.from("eventos").insert([
          {
            projeto: "corrida-dos-leads",
            tipo: "lead_lancado",
            quantidade: addVal,
            responsavel: rec.nome,
          },
        ]);
        if (erroEvento) throw erroEvento;
      } catch (err) {
        // Falha ao registrar no ecossistema não deve travar o lançamento de leads.
        console.warn("Não foi possível registrar o evento no ecossistema:", err);
      }
    }
  }
  alert("Leads lançados e salvos na nuvem!");
  toggleView();
}

// 7. ADICIONAR FUNCIONÁRIO
async function adicionarRecepcionista() {
  const nomeInput = document.getElementById("novo-nome");
  if (!nomeInput || !supabaseClient) return;

  const nome = nomeInput.value.trim();
  if (!nome) {
    alert("Digite o nome do recepcionista!");
    return;
  }

  const { error } = await supabaseClient
    .from("recepcionistas")
    .insert([{ nome: nome, leads_mes: 0, ativo: true }]);

  if (error) {
    alert("Erro ao adicionar no banco: " + error.message);
  } else {
    nomeInput.value = "";
    await carregarDadosDoBanco();
    renderAdminPanel();
    alert("Recepcionista adicionado com sucesso!");
  }
}

// 8. REMOVER FUNCIONÁRIO
async function removerRecepcionista(id) {
  if (!supabaseClient) return;

  const { error } = await supabaseClient
    .from("recepcionistas")
    .update({ ativo: false })
    .eq("id", id);

  if (!error) {
    await carregarDadosDoBanco();
    renderAdminPanel();
  } else {
    alert("Erro ao remover: " + error.message);
  }
}

// 9. EXPORTAR PDF
function exportarPDF() {
  if (!window.jspdf) return;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();

  const dataInicio =
    document.getElementById("data-inicio")?.value || "Início do Mês";
  const dataFim = document.getElementById("data-fim")?.value || "Hoje";

  doc.setFillColor(7, 13, 27);
  doc.rect(0, 0, 210, 40, "F");

  doc.setTextColor(245, 158, 11);
  doc.setFontSize(16);
  doc.text("CORRIDA DOS LEADS — SENTINELAS DO INFINITO", 14, 20);

  doc.setTextColor(200, 200, 200);
  doc.setFontSize(10);
  doc.text(`Período do Relatório: ${dataInicio} até ${dataFim}`, 14, 30);

  doc.setTextColor(0, 0, 0);
  doc.setFontSize(12);
  doc.text("Ranking Final e Desempenho da Equipe:", 14, 55);

  let y = 65;
  recepcionistas.forEach((rec, index) => {
    doc.text(
      `${index + 1}º - ${rec.nome}: ${rec.leads_mes} leads (Meta: ${metaMensalIndividual})`,
      14,
      y,
    );
    y += 10;
  });

  doc.save(`ranking-leads-${dataInicio}-a-${dataFim}.pdf`);
}

// Inicialização automática
carregarDadosDoBanco();
