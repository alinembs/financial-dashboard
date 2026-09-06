import { z } from 'zod';

const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'date must be in YYYY-MM-DD format');

const todayStr = () => new Date().toISOString().slice(0, 10);

export const CreateGoalSchema = z.object({
  name:              z.string().min(1),
  description:       z.string().optional(),
  icon:              z.string().optional(),
  color:             z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  target_amount:     z.number().positive(),
  target_date:       dateString.optional().refine(
    d => !d || d >= todayStr(),
    { message: 'target_date must be today or in the future' }
  ),
  auto_contribution: z.boolean().default(false),
  auto_amount:       z.number().positive().optional(),
  auto_frequency:    z.enum(['daily', 'weekly', 'monthly']).optional(),
}).refine(
  d => !d.auto_contribution || (d.auto_amount && d.auto_frequency),
  { message: 'auto_amount and auto_frequency are required when auto_contribution is true' }
);

export const UpdateGoalSchema = z.object({
  name:              z.string().min(1).optional(),
  description:       z.string().optional(),
  icon:              z.string().optional(),
  color:             z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  target_amount:     z.number().positive().optional(),
  target_date:       dateString.optional(),
  auto_contribution: z.boolean().optional(),
  auto_amount:       z.number().positive().optional(),
  auto_frequency:    z.enum(['daily', 'weekly', 'monthly']).optional(),
}).refine(
  d => Object.keys(d).length > 0,
  { message: 'At least one field must be provided for update' }
);

export const DepositSchema = z.object({
  amount:       z.number().positive(),
  note:         z.string().optional(),
  date:         dateString.optional(),
  is_automatic: z.boolean().default(false),
});

export const WithdrawSchema = z.object({
  amount:    z.number().positive(),
  note:      z.string().optional(),
  date:      dateString.optional(),
  to_usable: z.boolean().default(false),
});

export const DeleteGoalSchema = z.object({
  confirm_withdrawal: z.boolean().optional(),
});

export const GoalQuerySchema = z.object({
  status: z.enum(['active', 'completed', 'cancelled']).optional(),
});

export const TxQuerySchema = z.object({
  page:  z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  type:  z.enum(['deposit', 'withdrawal']).optional(),
});