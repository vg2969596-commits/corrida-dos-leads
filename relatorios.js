// RELATÓRIOS DO PAINEL ADMIN
// Por período: soma os lançamentos registrados em `eventos`.
// Meta encerrada: resultado guardado em `historico_mensal` ao iniciar nova meta.
const URL_EXCEL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.mini.min.js";
const LINHAS_POR_BUSCA = 1000; // limite do Supabase por consulta

let metasEncerradas = [];
let relatorioAtual = null; // { titulo, meta, linhas: [{ nome, total }], total, lancamentos }

function paraIso(data) {
  const doisDigitos = (n) => String(n).padStart(2, "0");
  return `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}`;
}

function dataCompleta(iso) {
  return lerData(iso).toLocaleDateString("pt-BR");
}

function montarRelatorio(titulo, meta, linhas, lancamentos = []) {
  linhas.sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome));
  return { titulo, meta, linhas, lancamentos, total: linhas.reduce((soma, l) => soma + l.total, 0) };
}

// Cada "iniciar nova meta" grava todas as pessoas no mesmo instante (criado_em).
function agruparMetas(registros) {
  const grupos = new Map();
  for (const r of registros) {
    if (!grupos.has(r.criado_em)) grupos.set(r.criado_em, []);
    grupos.get(r.criado_em).push(r);
  }
  return [...grupos.values()].map((grupo) => {
    const { data_inicio, data_fim, mes_ano, meta_estabelecida } = grupo[0];
    const periodo =
      data_inicio && data_fim
        ? `de ${dataCompleta(data_inicio)} a ${dataCompleta(data_fim)}`
        : `de ${mes_ano.split("-").reverse().join("/")}`;
    return montarRelatorio(
      `Meta ${periodo}`,
      meta_estabelecida,
      grupo.map((r) => ({ nome: r.nome_recepcionista, total: r.total_leads })),
    );
  });
}

async function buscarLancamentos(inicioIso, fimIso) {
  const fim = lerData(fimIso);
  fim.setDate(fim.getDate() + 1); // inclui o último dia inteiro
  const todos = [];
  for (;;) {
    const { data, error } = await supabaseClient
      .from("eventos")
      .select("responsavel, quantidade, criado_em")
      .eq("projeto", "corrida-dos-leads")
      .eq("tipo", "lead_lancado")
      .gte("criado_em", lerData(inicioIso).toISOString())
      .lt("criado_em", fim.toISOString())
      .order("id")
      .range(todos.length, todos.length + LINHAS_POR_BUSCA - 1);
    if (error) throw error;
    todos.push(...data);
    if (data.length < LINHAS_POR_BUSCA) return todos;
  }
}

async function relatorioPorPeriodo(inicioIso, fimIso) {
  const eventos = await buscarLancamentos(inicioIso, fimIso);
  // Quem está na equipe aparece mesmo sem nenhum lead no período.
  const totais = new Map(recepcionistas.map((r) => [r.nome, 0]));
  const lancamentos = eventos.map((e) => ({
    data: paraIso(new Date(e.criado_em)),
    nome: e.responsavel ?? "Sem nome",
    quantidade: Number(e.quantidade),
  }));
  for (const l of lancamentos) totais.set(l.nome, (totais.get(l.nome) ?? 0) + l.quantidade);
  return montarRelatorio(
    `Leads lançados de ${dataCompleta(inicioIso)} a ${dataCompleta(fimIso)}`,
    null,
    [...totais].map(([nome, total]) => ({ nome, total })),
    lancamentos,
  );
}

async function renderRelatorios() {
  const hoje = paraIso(new Date());
  const inicio = document.getElementById("relatorio-inicio");
  const fim = document.getElementById("relatorio-fim");
  inicio.value ||= metaInicio && metaInicio <= hoje ? metaInicio : `${hoje.slice(0, 8)}01`;
  fim.value ||= hoje;

  const { data, error } = await supabaseClient
    .from("historico_mensal")
    .select("*")
    .order("criado_em", { ascending: false });
  const aviso = document.getElementById("relatorio-aviso");
  aviso.textContent = error ? "Não foi possível carregar as metas encerradas. Recarregue a página." : "";
  metasEncerradas = agruparMetas(data ?? []);

  const tipo = document.getElementById("relatorio-tipo");
  tipo.replaceChildren(
    new Option("Leads por período", "periodo"),
    ...metasEncerradas.map((m, i) => new Option(`${m.titulo} (encerrada)`, i)),
  );
  trocarTipoRelatorio();
}

function trocarTipoRelatorio() {
  document.getElementById("relatorio-datas").hidden =
    document.getElementById("relatorio-tipo").value !== "periodo";
  document.getElementById("relatorio-resultado").hidden = true;
  relatorioAtual = null;
}

async function verRelatorio() {
  const tipo = document.getElementById("relatorio-tipo").value;
  const aviso = document.getElementById("relatorio-aviso");
  aviso.textContent = "";
  if (tipo !== "periodo") return mostrarRelatorio(metasEncerradas[tipo]);

  const inicio = document.getElementById("relatorio-inicio").value;
  const fim = document.getElementById("relatorio-fim").value;
  if (!inicio || !fim || fim < inicio) {
    aviso.textContent = "Confira as datas: a final precisa ser igual ou depois da inicial.";
    return;
  }
  const botao = document.getElementById("btn-ver-relatorio");
  botao.disabled = true;
  try {
    mostrarRelatorio(await relatorioPorPeriodo(inicio, fim));
  } catch (erro) {
    console.error(erro);
    aviso.textContent = "Não foi possível buscar os leads agora. Tente de novo em instantes.";
  } finally {
    botao.disabled = false;
  }
}

function resumoDoRelatorio({ total, meta }) {
  if (!meta) return `Total da equipe: ${plural(total, "lead", "leads")}`;
  const situacao = total >= meta ? "meta batida" : `faltaram ${meta - total}`;
  return `Total da equipe: ${total} de ${meta} leads (${situacao})`;
}

function mostrarRelatorio(relatorio) {
  relatorioAtual = relatorio;
  document.getElementById("relatorio-titulo").textContent = relatorio.titulo;
  document.getElementById("relatorio-total").textContent = resumoDoRelatorio(relatorio);
  document.getElementById("relatorio-linhas").replaceChildren(
    ...relatorio.linhas.map(({ nome, total }, i) => {
      const linha = document.createElement("tr");
      for (const valor of [`${i + 1}º`, nome, total]) linha.insertCell().textContent = valor;
      return linha;
    }),
  );
  document.getElementById("relatorio-resultado").hidden = false;
}

function nomeDoArquivo(extensao) {
  return `${relatorioAtual.titulo.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").toLowerCase()}.${extensao}`;
}

// A biblioteca do Excel só é baixada quando alguém pede um Excel.
function carregarExcel() {
  if (window.XLSX) return Promise.resolve();
  return new Promise((ok, falhou) => {
    const script = document.createElement("script");
    script.src = URL_EXCEL;
    script.onload = ok;
    script.onerror = () => {
      script.remove();
      falhou(new Error("biblioteca do Excel indisponível"));
    };
    document.head.append(script);
  });
}

async function baixarExcel() {
  try {
    await carregarExcel();
    const { titulo, linhas, lancamentos } = relatorioAtual;
    const pasta = XLSX.utils.book_new();
    const resumo = XLSX.utils.aoa_to_sheet([
      [titulo],
      [resumoDoRelatorio(relatorioAtual)],
      [],
      ["Posição", "Nome", "Leads"],
      ...linhas.map((l, i) => [i + 1, l.nome, l.total]),
    ]);
    resumo["!cols"] = [{ wch: 10 }, { wch: 30 }, { wch: 10 }];
    XLSX.utils.book_append_sheet(pasta, resumo, "Resumo");
    if (lancamentos.length) {
      const detalhe = XLSX.utils.aoa_to_sheet([
        ["Data", "Nome", "Leads"],
        ...lancamentos.map((l) => [dataCompleta(l.data), l.nome, l.quantidade]),
      ]);
      detalhe["!cols"] = [{ wch: 12 }, { wch: 30 }, { wch: 10 }];
      XLSX.utils.book_append_sheet(pasta, detalhe, "Lançamentos");
    }
    XLSX.writeFile(pasta, nomeDoArquivo("xlsx"));
  } catch (erro) {
    console.error(erro);
    alert("Não foi possível gerar o Excel. Confira a internet e tente de novo.");
  }
}

function baixarPDF() {
  if (!window.jspdf) return alert("Não foi possível gerar o PDF. Recarregue a página.");
  const doc = new window.jspdf.jsPDF();
  doc.setFillColor(7, 13, 27).rect(0, 0, 210, 40, "F");
  doc.setTextColor(245, 158, 11).setFontSize(16).text("CORRIDA DOS LEADS", 14, 18);
  doc.setTextColor(220, 220, 220).setFontSize(11).text(relatorioAtual.titulo, 14, 28);
  doc.setTextColor(0, 0, 0).setFontSize(12).text(resumoDoRelatorio(relatorioAtual), 14, 54);

  let y = 68;
  relatorioAtual.linhas.forEach(({ nome, total }, i) => {
    if (y > 280) {
      doc.addPage();
      y = 20;
    }
    doc.text(`${i + 1}º`, 14, y);
    doc.text(nome, 28, y);
    doc.text(plural(total, "lead", "leads"), 196, y, { align: "right" });
    y += 10;
  });
  doc.save(nomeDoArquivo("pdf"));
}
