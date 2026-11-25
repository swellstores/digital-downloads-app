import { grantsPath, listGrants } from "./lib/grants";

export const config: SwellConfig = {
  description: "End downloads when a subscription canceled at its period's end runs out",
  model: {
    // Swell fires only subscription.updated when such a subscription turns inactive
    events: ["subscription.updated"],
    conditions: { active: false, canceled: true },
  },
};

export default async function (req: SwellRequest) {
  // Only when this update is the one that turned it inactive
  if (!req.data.$event?.data || !("active" in req.data.$event.data)) {
    return;
  }

  const grants = await listGrants(req, { subscription_id: req.data.id });

  await Promise.all(
    grants
      .filter((grant) => grant.status === "active")
      .map((grant) =>
        req.swell.put(`${grantsPath(req)}/${grant.id}`, { status: "suspended", reason: "subscription_canceled" }),
      ),
  );
}
