import { z } from 'zod';

/**
 * POST /auth/register
 * Cria uma nova conta de usuário.
 */
export const registerSchema = z.object({
  email: z
    .string({ required_error: 'email is required' })
    .trim()
    .toLowerCase()
    .email('Must be a valid email address'),

  password: z
    .string({ required_error: 'password is required' })
    .min(8,  'Password must be at least 8 characters')
    .max(72, 'Password must be at most 72 characters (bcrypt limit)')
    .regex(
      /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/,
      'Password must contain at least one uppercase letter, one lowercase letter, and one number'
    ),
});

/**
 * POST /auth/login
 * Autentica o usuário e retorna os tokens JWT.
 */
export const loginSchema = z.object({
  email: z
    .string({ required_error: 'email is required' })
    .trim()
    .toLowerCase()
    .email('Must be a valid email address'),

  password: z
    .string({ required_error: 'password is required' })
    .min(1, 'password is required'),
});

/**
 * POST /auth/refresh
 * POST /auth/logout
 * Recebe o refresh_token para renovar o access_token ou fazer logout.
 */
export const refreshSchema = z.object({
  refresh_token: z
    .string({ required_error: 'refresh_token is required' })
    .min(1, 'refresh_token must not be empty'),
});

/**
 * PUT /auth/password
 * Troca a senha do usuário autenticado.
 */
export const changePasswordSchema = z
  .object({
    current_password: z
      .string({ required_error: 'current_password is required' })
      .min(1, 'current_password is required'),

    new_password: z
      .string({ required_error: 'new_password is required' })
      .min(8, 'Password must be at least 8 characters')
      .max(72, 'Password must be at most 72 characters (bcrypt limit)')
      .regex(
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/,
        'Password must contain at least one uppercase letter, one lowercase letter, and one number'
      ),
  })
  .refine((data) => data.new_password !== data.current_password, {
    path: ['new_password'],
    message: 'New password must be different from the current password',
  });