import type { Request, Response } from 'express';
import {
  createVaultAppInputSchema,
  createVaultCredentialInputSchema,
  toRevealedCredentialDto,
  toVaultAppDto,
  toVaultCredentialSummaryDto,
  updateVaultAppInputSchema,
  updateVaultCredentialInputSchema,
} from '../dtos/vault.dto.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import type { VaultService } from '../services/vault.service.js';
import { AppError } from '../utils/errors.js';

function requireActor(req: Request): AuthActor {
  if (!req.actor) {
    throw new AppError(401, 'UNAUTHORIZED', 'Sessão inválida.');
  }
  return req.actor;
}

function getParam(req: Request, key: string): string {
  const value = req.params[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError(400, 'INVALID_PARAM', `Parâmetro obrigatório ausente: ${key}`);
  }
  return value.trim();
}

export class VaultController {
  constructor(private readonly vaultService: VaultService) {}

  listApps = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const apps = this.vaultService.listApps(actor);
    res.status(200).json({ data: apps.map(toVaultAppDto) });
  };

  getApp = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const app = this.vaultService.getApp(actor, getParam(req, 'appId'));
    res.status(200).json({ data: toVaultAppDto(app) });
  };

  createApp = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = createVaultAppInputSchema.parse(req.body);
    const created = this.vaultService.createApp(actor, input);
    res.status(201).json({ data: toVaultAppDto(created) });
  };

  updateApp = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = updateVaultAppInputSchema.parse(req.body);
    const updated = this.vaultService.updateApp(actor, getParam(req, 'appId'), input);
    res.status(200).json({ data: toVaultAppDto(updated) });
  };

  deleteApp = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    this.vaultService.deleteApp(actor, getParam(req, 'appId'));
    res.status(200).json({ data: { deleted: true } });
  };

  listCredentials = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const list = this.vaultService.listCredentials(actor, getParam(req, 'appId'));
    res.status(200).json({ data: list.map(toVaultCredentialSummaryDto) });
  };

  createCredential = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = createVaultCredentialInputSchema.parse(req.body);
    const created = this.vaultService.createCredential(actor, getParam(req, 'appId'), input);
    res.status(201).json({ data: toVaultCredentialSummaryDto(created) });
  };

  updateCredential = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = updateVaultCredentialInputSchema.parse(req.body);
    const updated = this.vaultService.updateCredential(
      actor,
      getParam(req, 'credentialId'),
      input,
    );
    res.status(200).json({ data: toVaultCredentialSummaryDto(updated) });
  };

  deleteCredential = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    this.vaultService.deleteCredential(actor, getParam(req, 'credentialId'));
    res.status(200).json({ data: { deleted: true } });
  };

  revealCredential = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const revealed = this.vaultService.revealCredential(actor, getParam(req, 'credentialId'));
    res.status(200).json({ data: toRevealedCredentialDto(revealed) });
  };
}
