/**
 * Utilitários de resposta HTTP padronizados.
 * Todos seguem o mesmo envelope para facilitar o consumo no frontend.
 *
 * Envelopes:
 *   200/201  →  { data: <payload> }          (ou o próprio payload quando é array)
 *   204      →  sem corpo
 *   4xx/5xx  →  { error: string, details?: any }  (tratado pelo errorHandler)
 */

/**
 * 200 OK
 * @param {import('express').Response} res
 * @param {any} data
 */
export function success(res, data) {
  return res.status(200).json(data);
}

/**
 * 201 Created
 * @param {import('express').Response} res
 * @param {any} data
 */
export function created(res, data) {
  return res.status(201).json(data);
}

/**
 * 204 No Content — sem corpo na resposta (DELETE bem-sucedido)
 * @param {import('express').Response} res
 */
export function noContent(res) {
  return res.status(204).send();
}

/**
 * Resposta paginada (para uso futuro)
 * @param {import('express').Response} res
 * @param {any[]}  items
 * @param {{ page: number, limit: number, total: number }} meta
 */
export function paginated(res, items, meta) {
  return res.status(200).json({
    data: items,
    meta: {
      page: meta.page,
      limit: meta.limit,
      total: meta.total,
      total_pages: Math.ceil(meta.total / meta.limit),
    },
  });
}