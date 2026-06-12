import { z } from 'zod';

/**
 * Tipos de forma de pagamento permitidos no banco.
 */
const PAYMENT_METHOD_TYPES = ['credit_card', 'debit', 'pix', 'cash', 'other'];

const hexColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, 'color must be a valid hex color (#RRGGBB)')
  .nullable()
  .optional();

/**
 * POST /payment-methods
 * Cria uma forma de pagamento personalizada para o usuário autenticado.
 */
export const createPaymentMethodSchema = z.object({
  name: z
    .string({ required_error: 'name is required' })
    .trim()
    .min(1, 'name must not be empty')
    .max(100, 'name must be at most 100 characters'),

  type: z.enum(PAYMENT_METHOD_TYPES, {
    required_error: 'type is required',
    invalid_type_error: `type must be one of: ${PAYMENT_METHOD_TYPES.join(', ')}`,
  }),

  color: hexColor,
});

/**
 * PUT /payment-methods/:id
 * Atualiza parcialmente uma forma de pagamento.
 */
export const updatePaymentMethodSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'name must not be empty')
      .max(100, 'name must be at most 100 characters')
      .optional(),

    type: z
      .enum(PAYMENT_METHOD_TYPES, {
        invalid_type_error: `type must be one of: ${PAYMENT_METHOD_TYPES.join(', ')}`,
      })
      .optional(),

    color: hexColor,
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    { message: 'At least one field must be provided for update' }
  );