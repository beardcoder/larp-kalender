/** Calls to the server's JSON endpoints, with its German error messages. */

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status = 0,
    /** The body of the answer, for errors that carry more than a message. */
    readonly body: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError("Keine Verbindung. Bitte später erneut versuchen.");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new ApiError(data.error ?? "Das hat nicht geklappt. Bitte erneut versuchen.", res.status, data as Record<string, unknown>);
  return data;
}

export const errorText = (err: unknown) => (err instanceof ApiError ? err.message : "Das hat nicht geklappt. Bitte erneut versuchen.");
