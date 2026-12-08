import type { Request, Response } from 'express';
import {
  createDbUserInputSchema,
  createSchemaInputSchema,
  deleteDbUserInputSchema,
  toAuditLogDto,
  toSchemaOutputDto,
  toggleDbUserStatusInputSchema,
  updateDbUserInputSchema,
  updateDbUserPrivilegesInputSchema,
  updateSchemaInputSchema,
} from '../dtos/db-schema.dto.js';
import type { AuthActor } from '../models/cofre-user.model.js';
import type { DbSchemaService } from '../services/db-schema.service.js';
import { generateStrongPassword } from '../utils/crypto.js';
import { AppError } from '../utils/errors.js';
import { MYSQL_ALLOWED_PRIVILEGES, PG_ALLOWED_PRIVILEGES } from '../utils/sql-safety.js';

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

export class DbSchemaController {
  constructor(private readonly dbSchemaService: DbSchemaService) {}

  privilegeMetadata = (_req: Request, res: Response): void => {
    res.status(200).json({
      data: {
        mysql: [...MYSQL_ALLOWED_PRIVILEGES],
        postgres: [...PG_ALLOWED_PRIVILEGES],
      },
    });
  };

  generatePassword = (req: Request, res: Response): void => {
    const rawLen = Number(req.query.length ?? 22);
    const length = Number.isFinite(rawLen) ? rawLen : 22;
    res.status(200).json({
      data: {
        password: generateStrongPassword(length),
      },
    });
  };

  listSchemas = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const schemas = this.dbSchemaService.listSchemas(actor);
    res.status(200).json({ data: schemas.map(toSchemaOutputDto) });
  };

  getSchema = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const schema = this.dbSchemaService.getSchema(actor, getParam(req, 'schemaId'));
    res.status(200).json({ data: toSchemaOutputDto(schema) });
  };

  createSchema = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = createSchemaInputSchema.parse(req.body);
    const created = this.dbSchemaService.createSchema(actor, input);
    res.status(201).json({ data: toSchemaOutputDto(created) });
  };

  updateSchema = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const input = updateSchemaInputSchema.parse(req.body);
    const updated = this.dbSchemaService.updateSchema(actor, getParam(req, 'schemaId'), input);
    res.status(200).json({ data: toSchemaOutputDto(updated) });
  };

  deleteSchema = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    this.dbSchemaService.deleteSchema(actor, getParam(req, 'schemaId'));
    res.status(200).json({ data: { deleted: true } });
  };

  testConnection = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const result = await this.dbSchemaService.testSchemaConnection(actor, getParam(req, 'schemaId'));
    res.status(200).json({ data: result });
  };

  listDatabases = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const databases = await this.dbSchemaService.listDatabases(actor, getParam(req, 'schemaId'));
    res.status(200).json({ data: databases });
  };

  listServerUsers = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const users = await this.dbSchemaService.listServerUsers(actor, getParam(req, 'schemaId'));
    res.status(200).json({ data: users });
  };

  listDatabaseUsers = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const users = await this.dbSchemaService.listDatabaseUsers(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
    );
    res.status(200).json({ data: users });
  };

  createDatabaseUser = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = createDbUserInputSchema.parse(req.body);
    await this.dbSchemaService.createDatabaseUser(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
      input,
    );
    res.status(201).json({ data: { created: true } });
  };

  updateDatabaseUser = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = updateDbUserInputSchema.parse(req.body);
    await this.dbSchemaService.updateDatabaseUser(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
      getParam(req, 'username'),
      input,
    );
    res.status(200).json({ data: { updated: true } });
  };

  toggleDatabaseUserStatus = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = toggleDbUserStatusInputSchema.parse(req.body);
    await this.dbSchemaService.setDatabaseUserStatus(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
      getParam(req, 'username'),
      input.host,
      input.active,
    );
    res.status(200).json({ data: { active: input.active } });
  };

  deleteDatabaseUser = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = deleteDbUserInputSchema.parse(req.body ?? {});
    await this.dbSchemaService.deleteDatabaseUser(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
      getParam(req, 'username'),
      input.host,
    );
    res.status(200).json({ data: { deleted: true } });
  };

  updateDatabaseUserPrivileges = async (req: Request, res: Response): Promise<void> => {
    const actor = requireActor(req);
    const input = updateDbUserPrivilegesInputSchema.parse(req.body);
    await this.dbSchemaService.updateDatabaseUserPrivileges(
      actor,
      getParam(req, 'schemaId'),
      getParam(req, 'databaseName'),
      getParam(req, 'username'),
      input,
    );
    res.status(200).json({ data: { updated: true } });
  };

  listAuditLogs = (req: Request, res: Response): void => {
    const actor = requireActor(req);
    const rawLimit = Number(req.query.limit ?? 50);
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(100, rawLimit)) : 50;
    const logs = this.dbSchemaService.listAuditLogs(actor, limit);
    res.status(200).json({ data: logs.map(toAuditLogDto) });
  };
}
