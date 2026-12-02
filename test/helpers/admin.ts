import type { Admin } from "../../frontend/lib/admin";
import { APP_ID, type FakeSwell } from "./fake-swell";
import { request, STORE } from "./fixtures";

/** What a frontend admin route works with, over the fake store. */
export function adminFor(fake: FakeSwell): Admin {
  return {
    context: { appId: APP_ID, storeId: STORE.id, adminUrl: "https://test-store.swell.store", environmentId: "test" },
    user: { userId: "u1", storeId: STORE.id },
    backend: fake.api,
    req: request(fake),
  } as unknown as Admin;
}
