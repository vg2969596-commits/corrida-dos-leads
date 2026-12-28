// Monta o texto do aviso. As datas seguem o horário de São Paulo.
// Antes de a meta começar, só o envio manual do gestor gera aviso.
export function montarAviso(config, total, agora, manual = false) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
    }).formatToParts(agora).map((p) => [p.type, p.value]),
  );
  const hoje = `${partes.year}-${partes.month}-${partes.day}`;
  const hora = Number(partes.hour);
  const { meta_mensal: meta, data_inicio: inicio, data_fim: fim } = config;
  const futura = hoje < inicio;
  if (!inicio || !fim || hoje > fim || (futura && !manual)) return { hoje, hora, aviso: null };

  const dias = Math.round((Date.parse(fim) - Date.parse(futura ? inicio : hoje)) / 86400000) + 1;
  const falta = Math.max(0, meta - total);
  const prazo = `${fim.slice(8, 10)}/${fim.slice(5, 7)}`;
  if (futura) {
    const comeco = `${inicio.slice(8, 10)}/${inicio.slice(5, 7)}`;
    return { hoje, hora, aviso: { titulo: `🚦 Nova meta começa em ${comeco}`, texto: `Meta: ${meta} leads até ${prazo}. São cerca de ${Math.ceil(meta / dias)} por dia para a equipe. Bora!` } };
  }
  if (falta === 0) {
    return { hoje, hora, aviso: { titulo: "🎉 A equipe bateu a meta!", texto: `Já são ${total} leads de uma meta de ${meta}. Parabéns!` } };
  }
  const titulo = dias === 1 ? "🔥 Último dia da meta!" : dias <= 3 ? `⏰ A meta está acabando: restam ${dias} dias!` : `🎯 Restam ${dias} dias para bater a meta`;
  const porDia = Math.ceil(falta / dias);
  const texto = `Meta: ${meta} leads até ${prazo}. Já temos ${total}. A equipe precisa de ${porDia} ${porDia === 1 ? "lead" : "leads"} por dia. Bora!`;
  return { hoje, hora, aviso: { titulo, texto } };
}
