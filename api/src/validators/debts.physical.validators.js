import { z } from 'zod';

const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'date must be in YYYY-MM-DD format');

export const CreateSchema = z.object({
  name:            z.string().min(1),
  contact:         z.string().optional(),
  original_amount: z.number().positive(),
  due_date:        dateString.optional(),
  notes:           z.string().optional(),
});

export const UpdateSchema = z.object({
  name:     z.string().min(1).optional(),
  contact:  z.string().optional(),
  due_date: dateString.optional(),
  notes:    z.string().optional(),
  status:   z.enum(['active', 'paid', 'renegotiated']).optional(),
}).refine(d => Object.keys(d).length > 0, { message: 'At least one field must be provided' });

export const PaymentSchema = z.object({
  amount:       z.number().positive(),
  payment_date: dateString.optional(),
  note:         z.string().optional(),
});

export const ListQuerySchema = z.object({
  status: z.enum(['active', 'paid', 'renegotiated']).optional(),
});

export const PaginationQuerySchema = z.object({
  page:  z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
});