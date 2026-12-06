/** An error with the HTTP status (and readable message) to answer a request with. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
