import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../services/api";
import { Icons } from "../../icons/Icons";
import { TableSkeleton } from "../../components/ui/Skeleton";
import { feedback } from "../../components/ui/FeedbackProvider";
import PageUsers from "../Users/PageUsers";

const TAB_TOOLS = "tools";
const TAB_FINANCIAL = "financial";
const TAB_ACCESS = "access";
const TAB_DOCUMENTS = "documents";
const TAB_USERS = "users";

const URL_TO_TAB = {
  ferramentas: TAB_TOOLS,
  financeiro: TAB_FINANCIAL,
  acessos: TAB_ACCESS,
  documentos: TAB_DOCUMENTS,
  usuarios: TAB_USERS,
};

const TAB_TO_URL = Object.fromEntries(Object.entries(URL_TO_TAB).map(([url, tab]) => [tab, url]));

const CONTROL_COLUMNS = {
  [TAB_TOOLS]: [
    { key: "tool_name", label: "Ferramenta", value: item => `${item.tool_name || ""} ${item.tool_link || ""}` },
    { key: "login", label: "Login" },
    { key: "password", label: "Senha" },
    { key: "auth_details", label: "Autenticação" },
    { key: "notes", label: "Obs" },
  ],
  [TAB_FINANCIAL]: [
    { key: "service_name", label: "Serviço" },
    { key: "monthly_cost", label: "Custo mensal", value: item => item.monthly_cost ? `R$ ${Number(item.monthly_cost).toFixed(2)}` : "" },
    { key: "plan_details", label: "Plano" },
    { key: "renewal", label: "Vencimento / renovação", value: item => `${item.due_date || ""} ${item.renewal_date || ""}` },
    { key: "user_access", label: "Acesso/User" },
  ],
  [TAB_ACCESS]: [
    { key: "platform", label: "Plataforma" },
    { key: "link", label: "Link" },
    { key: "username", label: "Usuário" },
    { key: "password", label: "Senha" },
    { key: "notes", label: "Obs" },
  ],
  [TAB_DOCUMENTS]: [
    { key: "title", label: "Documento", value: item => `${item.title || ""} ${item.author || ""}` },
    { key: "type", label: "Tipo", value: item => item.type === "ticket" ? "ticket" : item.category || item.type || "documento" },
    { key: "status", label: "Publicação" },
    { key: "visibility", label: "Visibilidade", value: item => getVisibilityLabel(item) },
  ],
};

function normalizeFilterValue(value) {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function getVisibilityLabel(document) {
  if (document?.type === "ticket") return "Todos (ticket)";
  if (document?.visibility === "public") return "Todos";
  if (document?.visibility === "private") return "Somente autor e admins";
  return "Por tags e publicação";
}

export default function PageControlArea() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(TAB_TOOLS);
  const [data, setData] = useState({ [TAB_TOOLS]: [], [TAB_FINANCIAL]: [], [TAB_ACCESS]: [], [TAB_DOCUMENTS]: [] });
  const [loading, setLoading] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [filters, setFilters] = useState({ [TAB_TOOLS]: {}, [TAB_FINANCIAL]: {}, [TAB_ACCESS]: {}, [TAB_DOCUMENTS]: {}, [TAB_USERS]: {} });
  const [savingDocumentId, setSavingDocumentId] = useState(null);

  const columns = CONTROL_COLUMNS[activeTab] || [];
  const activeFilters = filters[activeTab] || {};
  const activeData = data[activeTab] || [];
  const filteredItems = useMemo(() => activeData.filter(item => columns.every(column => {
    const term = normalizeFilterValue(activeFilters[column.key]).trim();
    if (!term) return true;
    const rawValue = column.value ? column.value(item) : item[column.key];
    return normalizeFilterValue(rawValue).includes(term);
  })), [activeData, activeFilters, columns]);

  const setColumnFilter = (key, value) => {
    setFilters(current => ({ ...current, [activeTab]: { ...current[activeTab], [key]: value } }));
  };

  const hasActiveFilters = Object.values(activeFilters).some(value => String(value || "").trim());
  const isRegistryTab = [TAB_TOOLS, TAB_FINANCIAL, TAB_ACCESS].includes(activeTab);

  const changeTab = (tab) => {
    setActiveTab(tab);
    setSearchParams(tab === TAB_TOOLS ? {} : { secao: TAB_TO_URL[tab] }, { replace: true });
  };

  useEffect(() => {
    const requestedTab = URL_TO_TAB[searchParams.get("secao")] || TAB_TOOLS;
    setActiveTab(requestedTab);
  }, [searchParams]);

  useEffect(() => {
    async function fetchData() {
      setLoading(true);
      try {
        if (activeTab === TAB_TOOLS) {
          const res = await api.getControlTools();
          setData(prev => ({ ...prev, [TAB_TOOLS]: res }));
        } else if (activeTab === TAB_FINANCIAL) {
          const res = await api.getControlFinancial();
          setData(prev => ({ ...prev, [TAB_FINANCIAL]: res }));
        } else if (activeTab === TAB_ACCESS) {
          const res = await api.getControlAccess();
          setData(prev => ({ ...prev, [TAB_ACCESS]: res }));
        } else if (activeTab === TAB_DOCUMENTS) {
          const res = await api.getDocs();
          setData(prev => ({ ...prev, [TAB_DOCUMENTS]: res }));
        }
      } catch (e) {
        console.error("Erro ao buscar dados", e);
      } finally {
        setLoading(false);
      }
    }
    fetchData();
  }, [activeTab, refreshKey]);

  const handleDelete = async (id) => {
    const ok = await feedback.confirm({
      title: "Remover registro",
      message: "Deseja realmente remover este item da Área de Controle?",
      confirmLabel: "Remover",
      tone: "danger",
    });
    if (!ok) return;
    try {
      if (activeTab === TAB_TOOLS) await api.deleteControlTool(id);
      else if (activeTab === TAB_FINANCIAL) await api.deleteControlFinancial(id);
      else if (activeTab === TAB_ACCESS) await api.deleteControlAccess(id);
      setRefreshKey(k => k + 1);
      feedback.success("Item removido com sucesso.");
    } catch (e) {
      console.error(e);
      feedback.error("Erro ao remover o item.");
    }
  };

  const handleEdit = (item) => {
    setEditingItem(item);
    setIsModalOpen(true);
  };

  const handleCreate = () => {
    setEditingItem(null);
    setIsModalOpen(true);
  };

  const handleSave = async (formData) => {
    try {
      if (activeTab === TAB_TOOLS) {
        if (editingItem?.id) await api.updateControlTool(editingItem.id, formData);
        else await api.createControlTool(formData);
      } else if (activeTab === TAB_FINANCIAL) {
        if (editingItem?.id) await api.updateControlFinancial(editingItem.id, formData);
        else await api.createControlFinancial(formData);
      } else if (activeTab === TAB_ACCESS) {
        if (editingItem?.id) await api.updateControlAccess(editingItem.id, formData);
        else await api.createControlAccess(formData);
      }
      setIsModalOpen(false);
      setRefreshKey(k => k + 1);
      feedback.success("Registro salvo com sucesso.");
    } catch (e) {
      console.error(e);
      feedback.error("Erro ao salvar o registro.");
    }
  };

  const handleDocumentVisibility = async (document, visibility) => {
    if (document.type === "ticket") return;
    setSavingDocumentId(document.id);
    try {
      const updated = await api.updateDoc(document.id, { visibility });
      setData(current => ({
        ...current,
        [TAB_DOCUMENTS]: current[TAB_DOCUMENTS].map(item => item.id === document.id ? updated : item),
      }));
      feedback.success("Visibilidade atualizada.");
    } catch (error) {
      feedback.error(error.message || "Não foi possível alterar a visibilidade do documento.");
    } finally {
      setSavingDocumentId(null);
    }
  };

  return (
    <div className="page" style={{ padding: "32px", maxWidth: "1200px", margin: "0 auto", animation: "fadeIn 0.3s ease" }}>
      <header style={{ marginBottom: "24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1 style={{ fontSize: "24px", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
            <Icons.Lock /> Área de Controle
          </h1>
          <p style={{ color: "var(--text-muted)", marginTop: "4px", fontSize: "14px" }}>
            Centralize usuários, visibilidade de documentos, credenciais e controles administrativos.
          </p>
        </div>
        {isRegistryTab && <button className="btn btn--primary" onClick={handleCreate}>
          <Icons.Plus /> Adicionar Novo
        </button>}
      </header>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", marginBottom: "24px", flexWrap: "wrap" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "2px", background: "var(--bg-secondary)", padding: "4px", borderRadius: "12px", width: "max-content", maxWidth: "100%" }}>
          <TabButton active={activeTab === TAB_TOOLS} onClick={() => changeTab(TAB_TOOLS)}>Ferramentas TI</TabButton>
          <TabButton active={activeTab === TAB_FINANCIAL} onClick={() => changeTab(TAB_FINANCIAL)}>Controle Financeiro</TabButton>
          <TabButton active={activeTab === TAB_ACCESS} onClick={() => changeTab(TAB_ACCESS)}>Base de Acessos</TabButton>
          <TabButton active={activeTab === TAB_DOCUMENTS} onClick={() => changeTab(TAB_DOCUMENTS)}>Documentos</TabButton>
          <TabButton active={activeTab === TAB_USERS} onClick={() => changeTab(TAB_USERS)}>Usuários</TabButton>
        </div>
        {columns.length > 0 && hasActiveFilters && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setFilters(current => ({ ...current, [activeTab]: {} }))}>Limpar filtros</button>}
      </div>

      {activeTab === TAB_USERS ? <PageUsers embedded /> : activeTab === TAB_DOCUMENTS ? (
        <DocumentVisibilityPanel
          items={filteredItems}
          columns={columns}
          filters={activeFilters}
          loading={loading}
          savingDocumentId={savingDocumentId}
          onFilter={setColumnFilter}
          onVisibilityChange={handleDocumentVisibility}
          hasActiveFilters={hasActiveFilters}
        />
      ) : <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: "12px", overflow: "hidden" }}>
        {loading ? (
          <TableSkeleton rows={6} columns={columns.length + 1} />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead style={{ background: "var(--bg-secondary)", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.5px", color: "var(--text-muted)" }}>
                <tr>
                  {columns.map(column => <ColumnFilterHeader key={column.key} column={column} value={activeFilters[column.key] || ""} onChange={setColumnFilter} />)}
                  <th style={{ ...thStyle, textAlign: "right", verticalAlign: "top" }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(item => (
                  <tr key={item.id} style={{ borderBottom: "1px solid var(--border)", transition: "background 0.2s" }} onMouseOver={e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)"} onMouseOut={e => e.currentTarget.style.backgroundColor = "transparent"}>
                    {activeTab === TAB_TOOLS && (
                      <>
                        <td style={tdStyle}>
                          <div style={{ fontWeight: 600 }}>{item.tool_name}</div>
                          {item.tool_link && <a href={item.tool_link} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "var(--color-primary)", textDecoration: "none" }}>Acessar link</a>}
                        </td>
                        <td style={tdStyle}>{item.login}</td>
                        <td style={tdStyle}><PasswordField password={item.password} /></td>
                        <td style={tdStyle}>{item.auth_details}</td>
                        <td style={tdStyle}>{item.notes}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          <button className="btn btn--ghost" style={{ padding: "4px" }} onClick={() => handleEdit(item)}><Icons.Settings /></button>
                          <button className="btn btn--ghost" style={{ padding: "4px", color: "var(--danger)" }} onClick={() => handleDelete(item.id)}>✕</button>
                        </td>
                      </>
                    )}
                    {activeTab === TAB_FINANCIAL && (
                      <>
                        <td style={tdStyle}>{item.service_name}</td>
                        <td style={tdStyle}>{item.monthly_cost ? `R$ ${Number(item.monthly_cost).toFixed(2)}` : "-"}</td>
                        <td style={tdStyle}>{item.plan_details}</td>
                        <td style={tdStyle}>
                          {item.due_date && <div>Dia {item.due_date}</div>}
                          {item.renewal_date && <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{new Date(item.renewal_date).toLocaleDateString()}</div>}
                        </td>
                        <td style={tdStyle}>{item.user_access}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          <button className="btn btn--ghost" style={{ padding: "4px" }} onClick={() => handleEdit(item)}><Icons.Settings /></button>
                          <button className="btn btn--ghost" style={{ padding: "4px", color: "var(--danger)" }} onClick={() => handleDelete(item.id)}>✕</button>
                        </td>
                      </>
                    )}
                    {activeTab === TAB_ACCESS && (
                      <>
                        <td style={tdStyle}>{item.platform}</td>
                        <td style={tdStyle}>{item.link && <a href={item.link} target="_blank" rel="noreferrer" style={{ color: "var(--color-primary)", textDecoration: "none" }}>Acessar</a>}</td>
                        <td style={tdStyle}>{item.username}</td>
                        <td style={tdStyle}><PasswordField password={item.password} /></td>
                        <td style={tdStyle}>{item.notes}</td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          <button className="btn btn--ghost" style={{ padding: "4px" }} onClick={() => handleEdit(item)}><Icons.Settings /></button>
                          <button className="btn btn--ghost" style={{ padding: "4px", color: "var(--danger)" }} onClick={() => handleDelete(item.id)}>✕</button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
                {filteredItems.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: "32px", textAlign: "center", color: "var(--text-muted)" }}>{hasActiveFilters ? "Nenhum registro corresponde aos filtros." : "Nenhum registro encontrado."}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>}

      {isModalOpen && (
        <Modal activeTab={activeTab} item={editingItem} onClose={() => setIsModalOpen(false)} onSave={handleSave} />
      )}
    </div>
  );
}

function DocumentVisibilityPanel({ items, columns, filters, loading, savingDocumentId, onFilter, onVisibilityChange, hasActiveFilters }) {
  return (
    <section style={{ display: "grid", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: "12px", padding: "15px 17px", border: "1px solid var(--border)", borderRadius: "12px", background: "color-mix(in srgb, var(--color-primary) 5%, var(--bg-card))" }}>
        <span style={{ display: "grid", placeItems: "center", flex: "0 0 36px", width: "36px", height: "36px", borderRadius: "11px", color: "var(--color-primary)", background: "color-mix(in srgb, var(--color-primary) 12%, var(--bg-card))" }}><Icons.Eye /></span>
        <div>
          <strong style={{ display: "block", color: "var(--text-primary)", fontSize: "13px" }}>Controle de visibilidade</strong>
          <span style={{ display: "block", marginTop: "3px", color: "var(--text-muted)", fontSize: "11px", lineHeight: 1.5 }}>Defina quem pode encontrar e abrir cada documento. Tickets permanecem visíveis para todos e não podem ser restringidos.</span>
        </div>
      </div>

      <div style={{ background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: "12px", overflow: "hidden" }}>
        {loading ? <div style={{ padding: "40px", textAlign: "center", color: "var(--text-muted)" }}>Carregando documentos...</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", minWidth: "760px", borderCollapse: "collapse", textAlign: "left" }}>
              <thead style={{ background: "var(--bg-secondary)", fontSize: "12px", textTransform: "uppercase", letterSpacing: "0.5px", color: "var(--text-muted)" }}>
                <tr>{columns.map(column => <ColumnFilterHeader key={column.key} column={column} value={filters[column.key] || ""} onChange={onFilter} />)}</tr>
              </thead>
              <tbody>
                {items.map(document => {
                  const isTicket = document.type === "ticket";
                  const visibility = isTicket ? "public" : ["public", "private"].includes(document.visibility) ? document.visibility : "internal";
                  return (
                    <tr key={document.id} style={{ borderBottom: "1px solid var(--border)" }}>
                      <td style={tdStyle}><div style={{ fontWeight: 700, color: "var(--text-primary)" }}>{document.title}</div><div style={{ marginTop: "3px", color: "var(--text-muted)", fontSize: "11px" }}>Por {document.author || "Sistema"}</div></td>
                      <td style={tdStyle}><span className="badge badge--default">{isTicket ? "Ticket" : document.category || document.type || "Documento"}</span></td>
                      <td style={tdStyle}>{document.status === "published" ? "Publicado" : document.status === "archived" ? "Arquivado" : "Rascunho"}</td>
                      <td style={{ ...tdStyle, minWidth: "220px" }}>
                        <select
                          className="editor-sidebar__select"
                          value={visibility}
                          onChange={event => onVisibilityChange(document, event.target.value)}
                          disabled={isTicket || savingDocumentId === document.id}
                          aria-label={`Visibilidade de ${document.title}`}
                          title={isTicket ? "Tickets são sempre visíveis para todos" : "Alterar visibilidade"}
                        >
                          <option value="public">Todos</option>
                          <option value="internal">Por tags e publicação</option>
                          <option value="private">Somente autor e admins</option>
                        </select>
                        {isTicket && <small style={{ display: "block", marginTop: "5px", color: "var(--text-muted)" }}>Regra fixa para tickets</small>}
                      </td>
                    </tr>
                  );
                })}
                {items.length === 0 && <tr><td colSpan={4} style={{ padding: "32px", textAlign: "center", color: "var(--text-muted)" }}>{hasActiveFilters ? "Nenhum documento corresponde aos filtros." : "Nenhum documento encontrado."}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function ColumnFilterHeader({ column, value, onChange }) {
  return (
    <th style={{ ...thStyle, verticalAlign: "top", minWidth: "145px" }}>
      <label style={{ display: "grid", gap: "8px" }}>
        <span>{column.label}</span>
        <span style={{ position: "relative", display: "block" }}>
          <span style={{ position: "absolute", left: "9px", top: "50%", transform: "translateY(-50%)", display: "grid", color: "var(--text-muted)", pointerEvents: "none" }}><Icons.Search /></span>
          <input
            value={value}
            onChange={event => onChange(column.key, event.target.value)}
            placeholder="Filtrar..."
            aria-label={`Filtrar por ${column.label}`}
            style={{ width: "100%", height: "32px", padding: "6px 8px 6px 29px", border: "1px solid var(--border)", borderRadius: "8px", outline: 0, background: "var(--bg-card)", color: "var(--text-primary)", font: "inherit", fontSize: "11px", fontWeight: 500, textTransform: "none", letterSpacing: 0 }}
          />
        </span>
      </label>
    </th>
  );
}

function TabButton({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "8px 16px",
        background: active ? "var(--bg-card)" : "transparent",
        border: "none",
        borderRadius: "8px",
        color: active ? "var(--text-primary)" : "var(--text-muted)",
        fontWeight: active ? 600 : 500,
        fontSize: "14px",
        cursor: "pointer",
        transition: "all 0.2s",
        boxShadow: active ? "0 1px 3px rgba(0,0,0,0.1)" : "none"
      }}
    >
      {children}
    </button>
  );
}

function PasswordField({ password }) {
  const [show, setShow] = useState(false);
  if (!password) return <span style={{ color: "var(--text-muted)" }}>-</span>;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ fontFamily: "monospace", fontSize: 13, minWidth: 80 }}>{show ? password : "••••••••"}</span>
      <button className="btn btn--ghost" style={{ padding: "2px", width: 24, height: 24, minWidth: 24 }} onClick={() => setShow(!show)}>
        <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          {show ? (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" />
          ) : (
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
          )}
        </svg>
      </button>
    </div>
  );
}

function Modal({ activeTab, item, onClose, onSave }) {
  const [formData, setFormData] = useState(item || {});

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    onSave(formData);
  };

  return (
    <div className="doc-overlay" onClick={onClose}>
      <div className="doc-modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div className="doc-modal__header">
          <span className="doc-modal__title">{item ? "Editar" : "Adicionar"} Registro</span>
          <button type="button" className="doc-modal__close" onClick={onClose} aria-label="Fechar modal">✕</button>
        </div>
        <form className="doc-modal__body" onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
          
          {activeTab === TAB_TOOLS && (
            <>
              <div className="form-group"><label>Ferramenta</label><input className="form-input" name="tool_name" value={formData.tool_name || ""} onChange={handleChange} required /></div>
              <div className="form-group"><label>Link</label><input className="form-input" name="tool_link" value={formData.tool_link || ""} onChange={handleChange} /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="form-group"><label>Login</label><input className="form-input" name="login" value={formData.login || ""} onChange={handleChange} /></div>
                <div className="form-group"><label>Senha {item && "(deixe em branco p/ não alterar)"}</label><input className="form-input" type="text" name="password" value={formData.password || ""} onChange={handleChange} placeholder={item ? "********" : ""} /></div>
              </div>
              <div className="form-group"><label>Autenticação</label><input className="form-input" name="auth_details" value={formData.auth_details || ""} onChange={handleChange} /></div>
              <div className="form-group"><label>Observação</label><textarea className="form-input" name="notes" value={formData.notes || ""} onChange={handleChange} /></div>
            </>
          )}

          {activeTab === TAB_FINANCIAL && (
            <>
              <div className="form-group"><label>Serviço</label><input className="form-input" name="service_name" value={formData.service_name || ""} onChange={handleChange} required /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="form-group"><label>Custo Mensal</label><input className="form-input" type="number" step="0.01" name="monthly_cost" value={formData.monthly_cost || ""} onChange={handleChange} /></div>
                <div className="form-group"><label>Plano</label><input className="form-input" name="plan_details" value={formData.plan_details || ""} onChange={handleChange} /></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="form-group"><label>Renovação</label><input className="form-input" type="date" name="renewal_date" value={formData.renewal_date ? formData.renewal_date.split('T')[0] : ""} onChange={handleChange} /></div>
                <div className="form-group"><label>Dia Vencimento</label><input className="form-input" type="number" min="1" max="31" name="due_date" value={formData.due_date || ""} onChange={handleChange} /></div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="form-group"><label>Método de Pagamento</label><input className="form-input" name="payment_method" value={formData.payment_method || ""} onChange={handleChange} /></div>
                <div className="form-group"><label>Acesso / Usuário</label><input className="form-input" name="user_access" value={formData.user_access || ""} onChange={handleChange} /></div>
              </div>
              <div className="form-group"><label>NF / Info. Fatura</label><textarea className="form-input" name="invoice_info" value={formData.invoice_info || ""} onChange={handleChange} /></div>
            </>
          )}

          {activeTab === TAB_ACCESS && (
            <>
              <div className="form-group"><label>Plataforma</label><input className="form-input" name="platform" value={formData.platform || ""} onChange={handleChange} required /></div>
              <div className="form-group"><label>Link</label><input className="form-input" name="link" value={formData.link || ""} onChange={handleChange} /></div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                <div className="form-group"><label>Usuário</label><input className="form-input" name="username" value={formData.username || ""} onChange={handleChange} /></div>
                <div className="form-group"><label>Senha {item && "(deixe em branco p/ não alterar)"}</label><input className="form-input" type="text" name="password" value={formData.password || ""} onChange={handleChange} placeholder={item ? "********" : ""} /></div>
              </div>
              <div className="form-group"><label>Observação</label><textarea className="form-input" name="notes" value={formData.notes || ""} onChange={handleChange} /></div>
            </>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 16 }}>
            <button type="button" className="btn btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="submit" className="btn btn--primary">Salvar</button>
          </div>
        </form>
      </div>
    </div>
  );
}

const thStyle = { padding: "16px", borderBottom: "1px solid var(--border)" };
const tdStyle = { padding: "16px", fontSize: "14px" };
