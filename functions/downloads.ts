import { pressDownload, viewDownloads, type PageAnswer } from "./lib/downloads-page";
import { htmlResponse } from "./lib/html";
import { formInput } from "./lib/http";

export const config: SwellConfig = {
  description: "Buyer downloads page: lists an order's files, links and keys, and redirects each download after checking access",
  route: {
    methods: ["get", "post"],
    public: true,
    cache: { timeout: 0 },
  },
};

/** Opening the page from the email link. Viewing never counts as a download. */
export async function get(req: SwellRequest) {
  return send(await viewDownloads(req, req.data));
}

/**
 * A Download/Open button. The gateway drops query parameters when there's a
 * body, so the form sends everything.
 */
export async function post(req: SwellRequest) {
  return send(await pressDownload(req, formInput(req.body)));
}

function send(answer: PageAnswer) {
  if (answer.kind === "html") {
    return htmlResponse(answer.html, answer.status);
  }

  return new SwellResponse(undefined, {
    status: 303,
    headers: {
      Location: answer.location,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
