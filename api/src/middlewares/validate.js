import { ZodError } from 'zod';

/**
 * Factory de middleware para validação de request bodies com Zod.
 *
 * - Faz parse do req.body com o schema fornecido.
 * - Em caso de sucesso: substitui req.body pelos dados parseados e tipados
 *   (remove campos extras, aplica defaults, converte tipos).
 * - Em caso de falha: passa o ZodError para o errorHandler, que retorna 400.
 *
 * @param {import('zod').ZodTypeAny} schema - Schema Zod para validar req.body
 * @returns {import('express').RequestHandler}
 *
 * @example
 * router.post('/categories', validate(createCategorySchema), categoryCtrl.create);
 */
export function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      // Passa o ZodError diretamente para o errorHandler centralizado
      return next(result.error);
    }

    // Substitui body pelos dados limpos/transformados pelo schema
    req.body = result.data;
    next();
  };
}

/**
 * Factory de middleware para validação de query params com Zod.
 *
 * @param {import('zod').ZodTypeAny} schema
 * @returns {import('express').RequestHandler}
 *
 * @example
 * router.get('/transactions', validateQuery(transactionQuerySchema), txCtrl.list);
 */
export function validateQuery(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.query);

    if (!result.success) {
      return next(result.error);
    }

    req.query = result.data;
    next();
  };
}

/**
 * Factory de middleware para validação de route params com Zod.
 *
 * @param {import('zod').ZodTypeAny} schema
 * @returns {import('express').RequestHandler}
 *
 * @example
 * router.get('/:id', validateParams(idParamSchema), ctrl.getOne);
 */
export function validateParams(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.params);

    if (!result.success) {
      return next(result.error);
    }

    req.params = result.data;
    next();
  };
}