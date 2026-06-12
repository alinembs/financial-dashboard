import { z } from 'zod';

/**
 * Reutilizável: valida cor hexadecimal #RRGGBB
 */
const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'color must be a valid hex color (#RRGGBB)')
  .nullable()
  .optional();

/**
 * POST /categories
 * Cria uma categoria personalizada para o usuário autenticado.
 */
export const createCategorySchema = z.object({
  name: z
    .string({ required_error: 'name is required' })
    .trim()
    .min(1, 'name must not be empty')
    .max(100, 'name must be at most 100 characters'),

  color: hexColor,

  icon: z
    .string()
    .trim()
    .max(50, 'icon name must be at most 50 characters')
    .nullable()
    .optional(),
});

/**
 * PUT /categories/:id
 * Atualiza parcialmente uma categoria (todos os campos são opcionais).
 */
export const updateCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'name must not be empty')
      .max(100, 'name must be at most 100 characters')
      .optional(),

    color: hexColor,

    icon: z
      .string()
      .trim()
      .max(50, 'icon name must be at most 50 characters')
      .nullable()
      .optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    { message: 'At least one field must be provided for update' }
  );