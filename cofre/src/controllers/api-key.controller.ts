import type { Request, Response } from 'express';
import {
  createApiKeyInputSchema,
  toApiKeySummaryDto,
  toRevealedApiKeyDto,
  updateApiKeyInputSchema,
} from '../dtos/api-key.dto.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import type { ApiKeyService } from '../services/api-key.service.js';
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

export class ApiKeyController {
  constructor(private readonly apiKeyService: ApiKeyService) {}

  list = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const items = this.apiKeyService.listApiKeys(actor);
    res.status(200).json({ data: items.map(toApiKeySummaryDto) });
  };

  get = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const item = this.apiKeyService.getApiKey(actor, getParam(req, 'apiKeyId'));
    res.status(200).json({ data: toApiKeySummaryDto(item) });
  };

  create = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = createApiKeyInputSchema.parse(req.body);
    const created = this.apiKeyService.createApiKey(actor, input);
    res.status(201).json({ data: toApiKeySummaryDto(created) });
  };

  update = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = updateApiKeyInputSchema.parse(req.body);
    const updated = this.apiKeyService.updateApiKey(actor, getParam(req, 'apiKeyId'), input);
    res.status(200).json({ data: toApiKeySummaryDto(updated) });
  };

  remove = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    this.apiKeyService.deleteApiKey(actor, getParam(req, 'apiKeyId'));
    res.status(200).json({ data: { deleted: true } });
  };

  reveal = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const revealed = this.apiKeyService.revealApiKey(actor, getParam(req, 'apiKeyId'));
    res.status(200).json({ data: toRevealedApiKeyDto(revealed) });
  };
}
