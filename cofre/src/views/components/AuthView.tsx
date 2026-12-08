import { useState, type FormEvent } from 'react';
import { ApiClientError, apiClient } from '../services/api-client';
import type { AuthUserDto } from '../types/api.types';
import { AlertIcon, CheckIcon, EyeIcon, EyeOffIcon, VaultIcon } from './Icons';

interface AuthViewProps {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUserDto) => void;
}

export function AuthView({ needsSetup, onAuthenticated }: AuthViewProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setSubmitting(true);

    try {
      if (needsSetup) {
        const user = await apiClient.setupAdmin({ name, email, password });
        onAuthenticated(user);
      } else {
        const user = await apiClient.login({ email, password });
        onAuthenticated(user);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Falha ao autenticar. Tente novamente.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <aside className="auth-aside" aria-label="Sobre o Cofre">
        <div className="auth-brand">
          <span className="auth-brand-mark">
            <VaultIcon size={20} />
          </span>
          <span>Cofre</span>
        </div>

        <div>
          <h1 className="auth-aside-title">
            Controle centralizado de bancos de dados e credenciais.
          </h1>
          <p className="auth-aside-copy">
            Conecte cada servidor MySQL ou PostgreSQL com credenciais administrativas criptografadas
            em repouso e administre bancos, usuários e privilégios com trilha de auditoria.
          </p>

          <ul className="auth-pillars">
            <li>
              <CheckIcon size={16} style={{ marginTop: 3, flexShrink: 0, color: '#8ee0cb' }} />
              <span>Senhas root protegidas com AES-256-GCM e jamais expostas nas respostas da API.</span>
            </li>
            <li>
              <CheckIcon size={16} style={{ marginTop: 3, flexShrink: 0, color: '#8ee0cb' }} />
              <span>Gestão de usuários por banco: criar, editar, inativar, reativar, permissões e exclusão.</span>
            </li>
            <li>
              <CheckIcon size={16} style={{ marginTop: 3, flexShrink: 0, color: '#8ee0cb' }} />
              <span>Arquitetura preparada para o módulo completo de cofre de senhas de aplicativos.</span>
            </li>
          </ul>
        </div>

        <p style={{ fontSize: '0.75rem', color: '#8ca89e' }}>
          Sessões HttpOnly, proteção CSRF e auditoria por ação.
        </p>
      </aside>

      <main className="auth-main">
        <form className="auth-card" onSubmit={handleSubmit} noValidate>
          <div>
            <h2>{needsSetup ? 'Criar conta administradora' : 'Acessar Cofre'}</h2>
            <p className="page-subtitle" style={{ marginTop: '0.35rem' }}>
              {needsSetup
                ? 'Configure a primeira conta mestra para iniciar o gerenciamento dos seus bancos.'
                : 'Informe suas credenciais para desbloquear o painel administrativo.'}
            </p>
          </div>

          {errorMessage && (
            <div className="alert alert-danger" role="alert">
              <AlertIcon size={18} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{errorMessage}</span>
            </div>
          )}

          {needsSetup && (
            <div className="field">
              <label className="field-label" htmlFor="auth-name">
                Nome completo
              </label>
              <input
                id="auth-name"
                className="input"
                type="text"
                autoComplete="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Giovani Silva"
              />
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="auth-email">
              E-mail
            </label>
            <input
              id="auth-email"
              className="input"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@empresa.com"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="auth-password">
              <span>{needsSetup ? 'Senha mestra' : 'Senha'}</span>
            </label>
            <div className="input-group">
              <input
                id="auth-password"
                className="input"
                type={showPassword ? 'text' : 'password'}
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                required
                minLength={needsSetup ? 10 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={needsSetup ? 'Mínimo de 10 caracteres' : 'Digite sua senha'}
              />
              <button
                type="button"
                className="btn btn-secondary btn-icon"
                aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
              </button>
            </div>
            {needsSetup && (
              <span className="field-hint">
                Use uma frase-senha longa e única. Ela protege o acesso a todos os schemas.
              </span>
            )}
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting
              ? needsSetup
                ? 'Inicializando Cofre...'
                : 'Entrando...'
              : needsSetup
                ? 'Criar conta e entrar'
                : 'Entrar no Cofre'}
          </button>
        </form>
      </main>
    </div>
  );
}
