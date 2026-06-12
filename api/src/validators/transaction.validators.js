import { z } from 'zod';

/**
 * Regex para validar datas no formato YYYY-MM-DD.
 * Não valida calendário (ex: 2024-02-30), apenas o formato.
 */
const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'date must be in YYYY-MM-DD format');

const TRANSACTION_TYPES = ['single', 'subscription', 'installment'];

/**
 * POST /transactions
 * Cria uma transação. Regras especiais para type === 'installment'.
 *
 * - type 'single' e 'subscription': campos de parcela são ignorados/proibidos
 * - type 'installment': installments_count é obrigatório (2–360)
 */
export const createTransactionSchema = z
  .object({
    type: z.enum(TRANSACTION_TYPES, {
      required_error: 'type is required',
      invalid_type_error: `type must be one of: ${TRANSACTION_TYPES.join(', ')}`,
    }),

    description: z
      .string({ required_error: 'description is required' })
      .trim()
      .min(1, 'description must not be empty')
      .max(255, 'description must be at most 255 characters'),

    amount: z
      .number({ required_error: 'amount is required', invalid_type_error: 'amount must be a number' })
      .positive('amount must be greater than 0')
      .multipleOf(0.01, 'amount must have at most 2 decimal places'),

    date: dateString,

    due_date: dateString.nullable().optional(),

    category_id: z
      .string()
      .uuid('category_id must be a valid UUID')
      .nullable()
      .optional(),

    payment_method_id: z
      .string()
      .uuid('payment_method_id must be a valid UUID')
      .nullable()
      .optional(),

    // Obrigatório apenas quando type === 'installment'
    installments_count: z
      .number()
      .int('installments_count must be an integer')
      .min(2,   'installments_count must be at least 2')
      .max(360, 'installments_count must be at most 360')
      .optional(),
  })
  .superRefine((data, ctx) => {
    // Regra: installment exige installments_count
    if (data.type === 'installment' && !data.installments_count) {
      ctx.addIssue({
        path: ['installments_count'],
        code: z.ZodIssueCode.custom,
        message: 'installments_count is required when type is "installment"',
      });
    }

    // Regra: single/subscription não deve enviar installments_count
    if (data.type !== 'installment' && data.installments_count != null) {
      ctx.addIssue({
        path: ['installments_count'],
        code: z.ZodIssueCode.custom,
        message: 'installments_count is only valid when type is "installment"',
      });
    }
  });

/**
 * PUT /transactions/:id
 * Atualização parcial de uma transação individual.
 * Não permite alterar o tipo ou campos de parcelamento.
 */
export const updateTransactionSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(1, 'description must not be empty')
      .max(255, 'description must be at most 255 characters')
      .optional(),

    amount: z
      .number()
      .positive('amount must be greater than 0')
      .multipleOf(0.01, 'amount must have at most 2 decimal places')
      .optional(),

    date: dateString.optional(),

    due_date: dateString.nullable().optional(),

    category_id: z
      .string()
      .uuid('category_id must be a valid UUID')
      .nullable()
      .optional(),

    payment_method_id: z
      .string()
      .uuid('payment_method_id must be a valid UUID')
      .nullable()
      .optional(),

    is_paid: z.boolean().optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    { message: 'At least one field must be provided for update' }
  );

/**
 * Query params para GET /transactions
 * Todos os filtros são opcionais.
 */
export const listTransactionsQuerySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'month must be in YYYY-MM format')
    .optional(),

  type: z.enum(TRANSACTION_TYPES).optional(),

  category_id: z
    .string()
    .uuid('category_id must be a valid UUID')
    .optional(),

  payment_method_id: z
    .string()
    .uuid('payment_method_id must be a valid UUID')
    .optional(),
});