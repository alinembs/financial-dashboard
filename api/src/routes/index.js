import { Router } from 'express';
import { validate, validateQuery } from '../middlewares/validate.js';
import { authenticate } from '../middlewares/auth.js';

import * as authCtrl     from '../controllers/auth.controller.js';
import * as catCtrl      from '../controllers/category.controller.js';
import * as pmCtrl       from '../controllers/paymentMethod.controller.js';
import * as txCtrl       from '../controllers/transaction.controller.js';
import * as dashCtrl     from '../controllers/dashboard.controller.js';
import * as instCtrl     from '../controllers/installments.controller.js';
import * as legalCtrl    from '../controllers/debts.legal.controller.js';
import * as physicalCtrl from '../controllers/debts.physical.controller.js';
import * as savingsCtrl  from '../controllers/savings.controller.js';
import * as incomeCtrl   from '../controllers/income.controller.js';

import { registerSchema, loginSchema, refreshSchema, changePasswordSchema }                        from '../validators/auth.validators.js';
import { createCategorySchema, updateCategorySchema }                        from '../validators/category.validators.js';
import { createPaymentMethodSchema, updatePaymentMethodSchema }              from '../validators/paymentMethod.validators.js';
import { createTransactionSchema, updateTransactionSchema, listTransactionsQuerySchema } from '../validators/transaction.validators.js';
import { CreateSchema as LegalCreate, UpdateSchema as LegalUpdate, PaymentSchema as LegalPay, ListQuerySchema as LegalListQuery, PaginationQuerySchema as LegalPagination } from '../validators/debts.legal.validators.js';
import { CreateSchema as PhysCreate, UpdateSchema as PhysUpdate, PaymentSchema as PhysPay, ListQuerySchema as PhysListQuery, PaginationQuerySchema as PhysPagination }      from '../validators/debts.physical.validators.js';
import { CreateGoalSchema, UpdateGoalSchema, DepositSchema, WithdrawSchema, DeleteGoalSchema, GoalQuerySchema, TxQuerySchema as SavingsTxQuery } from '../validators/savings.validators.js';
import { CreateSchema as IncCreate, UpdateSchema as IncUpdate, MarkReceivedSchema, ListQuerySchema as IncListQuery, CreateCategorySchema as IncCatCreate, UpdateCategorySchema as IncCatUpdate } from '../validators/income.validators.js';

const router = Router();

// ── Auth (público) ───────────────────────────────────────────
// Registro público DESABILITADO por padrão (ALLOW_REGISTRATION=true reativa).
// Quando desabilitado, responde 404 idêntico a rota inexistente para não
// revelar que o endpoint existe (oculta a superfície de ataque).
const registrationEnabled = process.env.ALLOW_REGISTRATION === 'true';
if (registrationEnabled) {
  router.post('/auth/register', validate(registerSchema), authCtrl.register);
} else {
  router.post('/auth/register', (_req, res) => res.status(404).json({ error: 'Route not found' }));
}
router.post('/auth/login',    validate(loginSchema),     authCtrl.login);
router.post('/auth/refresh',  validate(refreshSchema),   authCtrl.refresh);
router.post('/auth/logout',   validate(refreshSchema),   authCtrl.logout);

router.use(authenticate);

// ── Auth (protegido) ─────────────────────────────────────────
router.get('/auth/me',       authCtrl.me);
router.put('/auth/password', validate(changePasswordSchema), authCtrl.changePassword);

// ── Categories ───────────────────────────────────────────────
router.get   ('/categories',     catCtrl.list);
router.post  ('/categories',     validate(createCategorySchema), catCtrl.create);
router.put   ('/categories/:id', validate(updateCategorySchema), catCtrl.update);
router.delete('/categories/:id', catCtrl.remove);

// ── Payment Methods ──────────────────────────────────────────
router.get   ('/payment-methods',     pmCtrl.list);
router.post  ('/payment-methods',     validate(createPaymentMethodSchema), pmCtrl.create);
router.put   ('/payment-methods/:id', validate(updatePaymentMethodSchema), pmCtrl.update);
router.delete('/payment-methods/:id', pmCtrl.remove);

// ── Transactions ─────────────────────────────────────────────
router.get   ('/transactions',     validateQuery(listTransactionsQuerySchema), txCtrl.list);
router.post  ('/transactions',     validate(createTransactionSchema), txCtrl.create);
router.put   ('/transactions/:id', validate(updateTransactionSchema), txCtrl.update);
router.delete('/transactions/:id', txCtrl.remove);
router.delete('/transactions/group/:installment_group_id', txCtrl.removeGroup);

// ── Dashboard ────────────────────────────────────────────────
router.get('/dashboard/summary',           dashCtrl.summary);
router.get('/dashboard/monthly-variation', dashCtrl.monthlyVariation);

// ── Installments ─────────────────────────────────────────────
router.get('/installments', instCtrl.listByMonth);

// ── Legal Debts ──────────────────────────────────────────────
// rotas fixas ANTES de /:id
router.get ('/legal-debts/summary',          legalCtrl.summary);
router.get ('/legal-debts/alerts/upcoming',  legalCtrl.alerts);

router.get   ('/legal-debts',          validateQuery(LegalListQuery), legalCtrl.list);
router.post  ('/legal-debts',          validate(LegalCreate),         legalCtrl.create);
router.get   ('/legal-debts/:id',                                     legalCtrl.get);
router.put   ('/legal-debts/:id',      validate(LegalUpdate),         legalCtrl.update);
router.delete('/legal-debts/:id',                                     legalCtrl.remove);
router.post  ('/legal-debts/:id/pay',  validate(LegalPay),            legalCtrl.pay);
router.get   ('/legal-debts/:id/payments', validateQuery(LegalPagination), legalCtrl.listPayments);

// ── Physical Debts ───────────────────────────────────────────
// rotas fixas ANTES de /:id
router.get ('/physical-debts/alerts/upcoming', physicalCtrl.alerts);

router.get   ('/physical-debts',               validateQuery(PhysListQuery),  physicalCtrl.list);
router.post  ('/physical-debts',               validate(PhysCreate),          physicalCtrl.create);
router.get   ('/physical-debts/:id',                                          physicalCtrl.get);
router.put   ('/physical-debts/:id',           validate(PhysUpdate),          physicalCtrl.update);
router.delete('/physical-debts/:id',                                          physicalCtrl.remove);
router.post  ('/physical-debts/:id/pay',       validate(PhysPay),             physicalCtrl.pay);
router.get   ('/physical-debts/:id/payments',  validateQuery(PhysPagination), physicalCtrl.listPayments);

// ── Savings Goals ────────────────────────────────────────────
router.get   ('/savings',                       validateQuery(GoalQuerySchema),  savingsCtrl.listGoals);
router.post  ('/savings',                       validate(CreateGoalSchema),      savingsCtrl.createGoal);
router.get   ('/savings/:id',                                                    savingsCtrl.getGoal);
router.put   ('/savings/:id',                   validate(UpdateGoalSchema),      savingsCtrl.updateGoal);
router.delete('/savings/:id',                   validate(DeleteGoalSchema),      savingsCtrl.deleteGoal);
router.post  ('/savings/:id/deposit',           validate(DepositSchema),         savingsCtrl.deposit);
router.post  ('/savings/:id/withdraw',          validate(WithdrawSchema),        savingsCtrl.withdraw);
router.get   ('/savings/:id/transactions',      validateQuery(SavingsTxQuery),   savingsCtrl.listTx);

// ── Incomes ──────────────────────────────────────────────────
// rotas fixas ANTES de /:id
router.get ('/incomes/categories',       incomeCtrl.listCategories);
router.post('/incomes/categories',       validate(IncCatCreate), incomeCtrl.createCategory);
router.put ('/incomes/categories/:id',   validate(IncCatUpdate), incomeCtrl.updateCategory);
router.delete('/incomes/categories/:id',                         incomeCtrl.deleteCategory);
router.get ('/incomes/summary',          incomeCtrl.summary);
router.get ('/incomes/forecast',         incomeCtrl.forecast);

router.get   ('/incomes',      validateQuery(IncListQuery), incomeCtrl.list);
router.post  ('/incomes',      validate(IncCreate),         incomeCtrl.create);
router.get   ('/incomes/:id',                               incomeCtrl.get);
router.put   ('/incomes/:id',  validate(IncUpdate),         incomeCtrl.update);
router.delete('/incomes/:id',                               incomeCtrl.remove);
router.patch ('/incomes/:id/mark-received', validate(MarkReceivedSchema), incomeCtrl.markReceived);

export default router;