import { z } from 'zod';

const dateString = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, 'date must be in YYYY-MM-DD format');

const INCOME_TYPES = ['salary', 'freelance', 'investment', 'rental', 'pension', 'gift', 'other'];
const FREQUENCIES  = ['weekly', 'monthly', 'quarterly', 'yearly'];
const APPLY_SCOPES = ['this', 'this_and_future', 'all'];

export const CreateSchema = z.object({
  category_id:          z.string().uuid().optional(),
  type:                 z.enum(INCOME_TYPES),
  description:          z.string().min(1),
  source:               z.string().optional(),
  amount:               z.number().positive(),
  received_date:        dateString.optional(),
  is_recurring:         z.boolean().default(false),
  recurrence_frequency: z.enum(FREQUENCIES).optional(),
  is_received:          z.boolean().default(false),
  expected_date:        dateString.optional(),
  notes:                z.string().optional(),
}).refine(
  d => !d.is_recurring || d.recurrence_frequency,
  { message: 'recurrence_frequency is required when is_recurring is true' }
);

export const UpdateSchema = z.object({
  category_id:          z.string().uuid().optional(),
  type:                 z.enum(INCOME_TYPES).optional(),
  description:          z.string().min(1).optional(),
  source:               z.string().optional(),
  amount:               z.number().positive().optional(),
  received_date:        dateString.optional(),
  is_recurring:         z.boolean().optional(),
  recurrence_frequency: z.enum(FREQUENCIES).optional(),
  is_received:          z.boolean().optional(),
  expected_date:        dateString.optional(),
  notes:                z.string().optional(),
  apply_to:             z.enum(APPLY_SCOPES).optional(),
}).refine(d => Object.keys(d).length > 0, { message: 'At least one field must be provided' });

export const MarkReceivedSchema = z.object({
  received_date: dateString.optional(),
  amount:        z.number().positive().optional(),
});

export const ListQuerySchema = z.object({
  month:       z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  type:        z.enum(INCOME_TYPES).optional(),
  is_received: z.enum(['true','false']).optional(),
});

export const CreateCategorySchema = z.object({
  name:  z.string().min(1),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
  icon:  z.string().optional(),
});

export const UpdateCategorySchema = CreateCategorySchema.partial()
  .refine(d => Object.keys(d).length > 0, { message: 'At least one field must be provided' });