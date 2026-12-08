import type {
  ConnectionTestResult,
  CreateRemoteUserInput,
  DecryptedSchemaConnection,
  RemoteDatabaseInfo,
  RemoteDatabaseUser,
  ServerUserSummary,
  UpdatePrivilegesInput,
  UpdateRemoteUserInput,
} from '../../models/db-schema.model.js';
import { MySqlAdapter } from './mysql.adapter.js';
import { PostgresAdapter } from './postgres.adapter.js';

export interface DatabaseEngineAdapter {
  testConnection(): Promise<ConnectionTestResult>;
  listDatabases(): Promise<RemoteDatabaseInfo[]>;
  listServerUsers(): Promise<ServerUserSummary[]>;
  listUsers(databaseName: string): Promise<RemoteDatabaseUser[]>;
  createUser(input: CreateRemoteUserInput): Promise<void>;
  updateUser(input: UpdateRemoteUserInput): Promise<void>;
  setUserStatus(username: string, host: string, active: boolean): Promise<void>;
  deleteUser(username: string, host: string): Promise<void>;
  updateUserPrivileges(input: UpdatePrivilegesInput): Promise<void>;
}

export type AdapterFactory = (connection: DecryptedSchemaConnection) => DatabaseEngineAdapter;

export function createDatabaseEngineAdapter(
  connection: DecryptedSchemaConnection,
): DatabaseEngineAdapter {
  if (connection.engine === 'mysql') {
    return new MySqlAdapter(connection);
  }
  return new PostgresAdapter(connection);
}
