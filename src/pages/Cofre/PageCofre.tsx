import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { feedback } from '../../components/ui/FeedbackProvider';
import { ApiKeysWorkspace } from './components/ApiKeysWorkspace';
import { AuditView } from './components/AuditView';
import { DatabaseWorkspace } from './components/DatabaseWorkspace';
import { ClockIcon, DatabaseIcon, KeyIcon, TerminalIcon } from './components/Icons';
import { VaultWorkspace } from './components/VaultWorkspace';
import { apiClient } from './services/api-client';
import './cofre.css';

/**
 * Cofre — módulo do TechOps (Administração).
 * Mesmo login do TechOps: o acesso é validado pelo gateway /api/cofre (somente administradores).
 */

type Section = 'databases' | 'passwords' | 'api_keys' | 'audit';

const SECTIONS: { id: Section; label: string; icon: JSX.Element }[] = [
  { id: 'databases', label: 'Bancos de Dados', icon: <DatabaseIcon size={16} /> },
  { id: 'passwords', label: 'Senhas de Apps', icon: <KeyIcon size={16} /> },
  { id: 'api_keys', label: 'Chaves de API', icon: <TerminalIcon size={16} /> },
  { id: 'audit', label: 'Auditoria', icon: <ClockIcon size={16} /> },
];

export default function PageCofre() {
  const [section, setSection] = useState<Section>('databases');
  const [canManageSchemas, setCanManageSchemas] = useState(false);
  const [canViewAudit, setCanViewAudit] = useState(false);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    let alive = true;
    apiClient.getModulePermissions()
      .then((res) => {
        if (!alive) return;
        setCanManageSchemas(Boolean(res?.canManageSchemas));
        setCanViewAudit(Boolean(res?.canViewAudit));
      })
      .catch(() => {
        if (!alive) return;
        setCanManageSchemas(false);
        setCanViewAudit(false);
      });
    return () => { alive = false; };
  }, []);

  const visibleSections = canViewAudit
    ? SECTIONS
    : SECTIONS.filter((item) => item.id !== 'audit');

  const activeSection: Section = section === 'audit' && !canViewAudit ? 'databases' : section;

  const notify = useCallback((message: string, type: 'success' | 'error') => {
    if (type === 'error') feedback.error(message);
    else feedback.success(message);
  }, []);

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = visibleSections[(index + step + visibleSections.length) % visibleSections.length];
    if (!next) return;
    setSection(next.id);
    tabRefs.current[next.id]?.focus();
  };

  return (
    <div className="cofre-module">
      <header className="cofre-hero">
        <span className="cofre-hero__eyebrow">Administração</span>
        <h1 className="cofre-hero__title">Cofre</h1>
        <p className="cofre-hero__subtitle">
          Credenciais, chaves de API e acessos a bancos de dados com criptografia, auditoria e acesso restrito a administradores.
        </p>
      </header>

      <div className="cofre-tabs" role="tablist" aria-label="Seções do Cofre">
        {visibleSections.map((item, index) => (
          <button
            key={item.id}
            ref={(node) => { tabRefs.current[item.id] = node; }}
            type="button"
            role="tab"
            id={`cofre-tab-${item.id}`}
            aria-selected={activeSection === item.id}
            aria-controls="cofre-panel"
            tabIndex={activeSection === item.id ? 0 : -1}
            className={`cofre-tab ${activeSection === item.id ? 'is-active' : ''}`}
            onClick={() => setSection(item.id)}
            onKeyDown={(event) => onTabKeyDown(event, index)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      <div id="cofre-panel" role="tabpanel" aria-labelledby={`cofre-tab-${activeSection}`} className="cofre-panel">
        {activeSection === 'databases' && <DatabaseWorkspace onNotify={notify} canManageSchemas={canManageSchemas} />}
        {activeSection === 'passwords' && <VaultWorkspace onNotify={notify} />}
        {activeSection === 'api_keys' && <ApiKeysWorkspace onNotify={notify} />}
        {activeSection === 'audit' && canViewAudit && <AuditView />}
      </div>
    </div>
  );
}
