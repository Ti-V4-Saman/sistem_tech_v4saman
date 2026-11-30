import { useMemo, useState } from "react";
import { Icons } from "../../icons/Icons";

const GUIDES = [
  {
    id: "clients", title: "Clientes e integrações", icon: "👥", keywords: "clientes n8n typebot v4chat automações credenciais",
    summary: "Encontre dados, automações, bots, instâncias e acessos centralizados por cliente.",
    steps: ["Abra Clientes no menu lateral.", "Use a busca para localizar a empresa.", "Selecione uma integração para consultar status, execuções ou acessos."],
  },
  {
    id: "docs", title: "Criar e importar documentos", icon: "📄", keywords: "documento pdf docx importar editar publicar tags",
    summary: "Crie documentos do zero, use templates ou importe arquivos PDF e DOCX.",
    steps: ["Abra Documentos e clique em Novo documento ou Importar DOCX/PDF.", "Revise o conteúdo extraído e ajuste título, categoria e tags.", "Salve como rascunho ou publique quando estiver pronto."],
  },
  {
    id: "phone", title: "Gerenciar telefonia", icon: "☎️", keywords: "telefone telefonia linha csv importar editar custo status",
    summary: "Cadastre, edite, importe e acompanhe linhas fixas, celulares e VoIP.",
    steps: ["Abra Telefonia e use Nova linha para cadastro individual.", "Para importação em lote, utilize um CSV com os cabeçalhos do modelo.", "Clique em uma linha para editar responsável, status, custo, time e roteamento."],
  },
  {
    id: "access", title: "Usuários e acesso", icon: "🔐", keywords: "usuário acesso bloquear desbloquear perfil squad permissões",
    summary: "Gerencie cadastro, perfil organizacional e bloqueio de acesso.",
    steps: ["Abra Usuários na área administrativa.", "Use o lápis para editar o cadastro e o perfil.", "Use o cadeado para bloquear ou desbloquear imediatamente o acesso."],
  },
  {
    id: "alerts", title: "Alertas e falhas", icon: "🔔", keywords: "alertas falha erro urgente resolver incidente",
    summary: "Priorize falhas operacionais e acompanhe o histórico de eventos.",
    steps: ["Abra Alertas e filtre por urgência.", "Consulte os eventos para entender a origem.", "Registre a resolução para manter o histórico operacional."],
  },
];

export default function PageHelp({ setPage, session }) {
  const [query, setQuery] = useState("");
  const isAdmin = ["admin", "super-admin"].includes(session?.user?.accessRoleSlug);

  const visibleGuides = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return GUIDES;
    return GUIDES.filter(guide => `${guide.title} ${guide.summary} ${guide.keywords}`.toLowerCase().includes(term));
  }, [query]);

  return (
    <div className="support-page">
      <section className="support-hero">
        <div className="support-hero__eyebrow">Ajuda & Suporte</div>
        <h1>Como podemos ajudar?</h1>
        <p>Encontre instruções rápidas para as tarefas mais frequentes do sistema.</p>
        <label className="support-search"><Icons.Search /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar por importação, telefonia, usuários, alertas..." />{query && <button type="button" onClick={() => setQuery("")} aria-label="Limpar busca">✕</button>}</label>
      </section>

      <nav className="support-shortcuts" aria-label="Atalhos de ajuda">
        <button type="button" onClick={() => setPage("docs")}><span><Icons.Doc /></span><div><strong>Documentos</strong><small>Criar, importar e publicar</small></div></button>
        <button type="button" onClick={() => setPage("clients")}><span><Icons.Users /></span><div><strong>Clientes</strong><small>Integrações e acessos</small></div></button>
        {isAdmin && <button type="button" onClick={() => setPage("telephony")}><span><Icons.Phone /></span><div><strong>Telefonia</strong><small>Linhas e importação CSV</small></div></button>}
        {isAdmin && <button type="button" onClick={() => setPage("users")}><span><Icons.Shield /></span><div><strong>Controle de acesso</strong><small>Usuários e bloqueios</small></div></button>}
      </nav>

      <div className="support-layout support-layout--guides-only">
        <section className="support-guides">
          <div className="support-section-heading"><div><span>Guias rápidos</span><h2>Resolva tarefas frequentes</h2></div><small>{visibleGuides.length} tópicos</small></div>
          <div className="support-guide-list">
            {visibleGuides.length === 0 ? (
              <div className="support-empty"><Icons.Search /><strong>Nenhum guia encontrado</strong><span>Tente buscar por outro termo.</span></div>
            ) : visibleGuides.map((guide, index) => (
              <details className="support-guide" key={guide.id} open={!query && index === 0}>
                <summary><span className="support-guide__icon">{guide.icon}</span><div><strong>{guide.title}</strong><small>{guide.summary}</small></div><Icons.ChevronDown /></summary>
                <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
              </details>
            ))}
          </div>
        </section>

      </div>
    </div>
  );
}
