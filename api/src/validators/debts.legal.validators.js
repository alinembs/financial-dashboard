import { z } from "zod";

const dateString = z
  .string()
  .regex(
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
    "date must be in YYYY-MM-DD format",
  );

const DEBT_TYPES = ["loan", "credit_card", "overdraft", "other", "financing"];
const STATUS_TYPES = [
  "active",
  "paid",
  "defaulted",
  "cancelled",
  "renegotiated",
];

export const CreateSchema = z.object({
  institution_name: z.string().min(1),
  debt_type: z.enum(DEBT_TYPES,{
    required_error: "debt_type is required",
    invalid_type_error: `debt_type must be one of: ${DEBT_TYPES.join(", ")}`,
  }),
  contracted_amount: z.number().positive(),
  total_installments: z.number().int().positive(),
  installment_amount: z.number().positive(),
  due_day: z.number().int().min(1).max(31),
  interest_rate: z.number().min(0).optional(),
  status: z.enum(STATUS_TYPES, {
    required_error: "status is required",
    invalid_type_error: `status must be one of: ${STATUS_TYPES.join(", ")}`,
  }),
  notes: z.string().optional(),
});

export const UpdateSchema = z.object({
  institution_name: z.string().min(1).optional(),
  debt_type: z.enum(DEBT_TYPES, {
    invalid_type_error: `debt_type must be one of: ${DEBT_TYPES.join(", ")}`,
  }).optional(),
  contracted_amount: z.number().positive().optional(),
  total_installments: z.number().int().positive().optional(),
  installment_amount: z.number().positive().optional(),
  due_day: z.number().int().min(1).max(31).optional(),
  interest_rate: z.number().min(0).optional(),
  status: z.enum(STATUS_TYPES, {
    invalid_type_error: `status must be one of: ${STATUS_TYPES.join(", ")}`,
  }).optional(),
  notes: z.string().optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided for update" },
);


export const PaymentSchema = z.object({
  installment_number: z.number().int().positive(),
  amount_paid: z.number().positive(),
  payment_date: z.string().date().optional(),
  note: z.string().optional(),
});

export const UpdatePaymentSchema = z.object({  
    installment_number: z.number().int().positive().optional(),
    amount_paid: z.number().positive().optional(),
    payment_date: z.string().date().optional(),
    note: z.string().optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: "At least one field must be provided for update" },
);