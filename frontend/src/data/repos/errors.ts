/**
 * Erro dos repositórios locais. `status` espelha o código HTTP que a API usava
 * (400 validação, 404 não encontrado, 409 conflito), para o adaptador localApi
 * reproduzir o mesmo formato de erro que as telas já tratam.
 */
export class RepoError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "RepoError";
  }
}

export const notFound = (what = "Registro") => new RepoError(404, `${what} não encontrado`);
export const conflict = (message: string, details?: unknown) => new RepoError(409, message, details);
export const badRequest = (message: string, details?: unknown) => new RepoError(400, message, details);
