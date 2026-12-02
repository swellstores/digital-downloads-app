/**
 * A request body as an object. Form posts usually arrive re-serialized as JSON,
 * but raw form text (WordPress's wp_remote_post sends form-encoded bodies by
 * default) is parsed too.
 */
export function formInput(body: unknown): Record<string, any> {
  if (typeof body === "string") {
    const input: Record<string, string> = {};
    new URLSearchParams(body).forEach((value, key) => {
      input[key] = value;
    });
    return input;
  }

  return body && typeof body === "object" ? (body as Record<string, any>) : {};
}
