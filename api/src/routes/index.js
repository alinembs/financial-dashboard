import { Router } from 'express';
import { validate } from '../middlewares/validate.js';
import { authenticate } from '../middlewares/auth.js';
import * as authCtrl  from '../controllers/auth.controller.js';
import * as catCtrl   from '../controllers/category.controller.js';
import * as pmCtrl    from '../controllers/paymentMethod.controller.js';
import * as txCtrl    from '../controllers/transaction.controller.js';
import * as dashCtrl  from '../controllers/dashboard.controller.js';
import * as instCtrl  from '../controllers/installments.controller.js';
import * as legalDebtCtrl from '../controllers/debts.legal.controller.js';
import { registerSchema, loginSchema, refreshSchema } from '../validators/auth.validators.js';
import { createCategorySchema, updateCategorySchema } from '../validators/category.validators.js';
import { createPaymentMethodSchema, updatePaymentMethodSchema } from '../validators/paymentMethod.validators.js';
import { createTransactionSchema, updateTransactionSchema } from '../validators/transaction.validators.js';
import { CreateSchema,UpdateSchema,PaymentSchema} from '../validators/debts.legal.validators.js'

const router = Router();

// ── Auth (público) ──────────────────────────────────────────
router.post('/auth/register', validate(registerSchema),  authCtrl.register);
router.post('/auth/login',    validate(loginSchema),     authCtrl.login);
router.post('/auth/refresh',  validate(refreshSchema),   authCtrl.refresh);
router.post('/auth/logout',   validate(refreshSchema),   authCtrl.logout);

// ── Protegidos ──────────────────────────────────────────────
router.use(authenticate);

// Categories
router.get   ('/categories',     catCtrl.list);
router.post  ('/categories',     validate(createCategorySchema), catCtrl.create);
router.put   ('/categories/:id', validate(updateCategorySchema), catCtrl.update);
router.delete('/categories/:id', catCtrl.remove);

// Payment Methods
router.get   ('/payment-methods',     pmCtrl.list);
router.post  ('/payment-methods',     validate(createPaymentMethodSchema), pmCtrl.create);
router.put   ('/payment-methods/:id', validate(updatePaymentMethodSchema), pmCtrl.update);
router.delete('/payment-methods/:id', pmCtrl.remove);

// Transactions
router.get   ('/transactions',     txCtrl.list);
router.post  ('/transactions',     validate(createTransactionSchema), txCtrl.create);
router.put   ('/transactions/:id', validate(updateTransactionSchema), txCtrl.update);
router.delete('/transactions/:id', txCtrl.remove);
router.delete('/transactions/group/:installment_group_id', txCtrl.removeGroup);

// Dashboard
router.get('/dashboard/summary',            dashCtrl.summary);
router.get('/dashboard/monthly-variation',  dashCtrl.monthlyVariation);

// Installments
router.get('/installments', instCtrl.listByMonth);

// Legal Debts
router.get('/legal-debts', legalDebtCtrl.list);
router.post('/legal-debts', validate(CreateSchema), legalDebtCtrl.create);
router.put('/legal-debts/:id', validate(UpdateSchema), legalDebtCtrl.update);
router.delete('/legal-debts/:id', legalDebtCtrl.remove);
router.get('/legal-debts/:id', legalDebtCtrl.get);
router.post('/legal-debts/:id/pay', validate(PaymentSchema), legalDebtCtrl.pay);
router.get('/legal-debts/:id/payments', legalDebtCtrl.listPayments);
router.get('/legal-debts/:id/alerts', legalDebtCtrl.alert);
router.get('/legal-debts/filtros', legalDebtCtrl.get_filtros);
export default router;
