import { z } from 'zod';
import type { AuthActor, CofreUserRecord } from '../models/cofre-user.model.js';

export const setupAdminInputSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe seu nome completo').max(100),
    email: z.string().trim().email('E-mail inválido').max(160),
    password: z
      .string()
      .min(10, 'A senha mestra deve ter no mínimo 10 caracteres')
      .max(128, 'Senha excede o tamanho máximo permitido'),
  })
  .strict();

export const loginInputSchema = z
  .object({
    email: z.string().trim().email('E-mail inválido').max(160),
    password: z.string().min(1, 'Informe a senha').max(128),
  })
  .strict();

export type SetupAdminInput = z.infer<typeof setupAdminInputSchema>;
export type LoginInput = z.infer<typeof loginInputSchema>;

export interface AuthUserOutputDto {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'operator';
  createdAt: string;
}

export function toAuthUserDto(user: CofreUserRecord): AuthUserOutputDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function toActorOutputDto(actor: AuthActor) {
  return {
    id: actor.userId,
    email: actor.email,
    name: actor.name,
    role: actor.role,
    csrfToken: actor.csrfToken,
  };
}
