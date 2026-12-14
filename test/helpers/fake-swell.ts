/**
 * In-memory stand-in for the parts of the Swell API this app uses: record
 * reads and writes by path, `where` with $in/$gt/$ne/$or/$and, `$inc`/`$set`/
 * `$app` writes, unique checks, and `$notify` capture. Unsupported operators
 * throw so tests can't pass by accident.
 */

export const APP_ID = "digital_downloads";
export const APP_OBJECT_ID = "6ac0000000000000000000aa";

type Doc = { id: string; [key: string]: any };

export interface SentNotification {
  path: string;
  id: string;
  data?: Record<string, any>;
}

export interface FakeSwell {
  api: SwellAPI;
  seed(collection: string, record: Record<string, any>): Doc;
  all(collection: string): Doc[];
  find(collection: string, id: string): Doc | undefined;
  notifications: SentNotification[];
}

let counter = 0;

export function objectId(): string {
  counter++;
  return counter.toString(16).padStart(24, "0");
}

function getPath(object: any, path: string): any {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

/** A path's values, through arrays on the way (MongoDB style). */
function pathValues(object: any, path: string): any[] {
  let values = [object];

  for (const key of path.split(".")) {
    values = values.flatMap((value) => {
      const next = Array.isArray(value) ? value.map((item) => item?.[key]) : [value?.[key]];
      return next.flatMap((item) => (Array.isArray(item) ? item : [item]));
    });
  }

  return values;
}

function setPath(object: any, path: string, value: unknown) {
  const keys = path.split(".");
  let pointer = object;

  for (const key of keys.slice(0, -1)) {
    pointer[key] ??= {};
    pointer = pointer[key];
  }

  pointer[keys.at(-1)!] = value;
}

function deepMerge(target: any, source: any): any {
  for (const [key, value] of Object.entries(source ?? {})) {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      target[key] = deepMerge(target[key] ?? {}, value);
    } else {
      target[key] = value;
    }
  }

  return target;
}

export function matches(record: any, where: Record<string, any> = {}): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (key === "$or") {
      return condition.some((part: any) => matches(record, part));
    }

    if (key === "$and") {
      return condition.every((part: any) => matches(record, part));
    }

    const value = getPath(record, key);
    const values = pathValues(record, key);

    if (condition === null) {
      return value === null || value === undefined;
    }

    if (condition && typeof condition === "object" && !Array.isArray(condition)) {
      return Object.entries(condition).every(([operator, argument]: [string, any]) => {
        switch (operator) {
          case "$in":
            return key.includes(".") ? values.some((item) => argument.includes(item)) : argument.includes(value);
          case "$gt":
            return value > argument;
          case "$lt":
            return value < argument;
          case "$gte":
            return value >= argument;
          case "$lte":
            return value <= argument;
          case "$nin":
            return !argument.includes(value);
          case "$regex":
            return new RegExp(argument, (condition as any).$options ?? "").test(String(value ?? ""));
          case "$options":
            return true;
          case "$ne":
            if (argument === null) {
              return value !== null && value !== undefined;
            }
            return key.includes(".") ? !values.includes(argument) : value !== argument;
          case "$exists":
            // As in MongoDB, a field stored as null exists
            return (argument === true || argument === "true") === (value !== undefined);
          default:
            throw new Error(`fake swell: unsupported operator ${operator}`);
        }
      });
    }

    return key.includes(".") ? values.includes(condition) : value === condition;
  });
}

/**
 * Function GET queries travel as query strings, where null becomes the string
 * "null" and matches nothing, so a null in a query is a bug.
 */
function assertNoNull(value: unknown, path = "where") {
  if (value === null) {
    throw new Error(`fake swell: ${path} is null; use $exists instead`);
  }

  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      assertNoNull(child, `${path}.${key}`);
    }
  }
}

const UNIQUE: Record<string, string[][]> = {
  [`/apps/${APP_ID}/license-keys`]: [["key"]],
  [`/apps/${APP_ID}/grants`]: [["item_id", "order_id"]],
  [`/apps/${APP_ID}/signing-keys`]: [["slot"]],
  [`/apps/${APP_ID}/rate-limits`]: [["bucket"]],
  [`/apps/${APP_ID}/sends`]: [["bucket"]],
  [`/apps/${APP_ID}/tickets`]: [["ticket_id"]],
};

function uniqueError(field: string) {
  return Object.assign(new Error(`${field} must be unique`), {
    status: 400,
    body: { [field]: { code: "UNIQUE", message: "Must be unique" } },
  });
}

export function createFakeSwell(
  options: {
    settings?: Record<string, any>;
    /** The store's email branding (/settings/notifications) */
    branding?: Record<string, any>;
    /** The store's details (/:details): name, locale */
    details?: Record<string, any>;
  } = {},
): FakeSwell {
  const db = new Map<string, Doc[]>();
  const notifications: SentNotification[] = [];

  const collection = (path: string) => {
    if (!db.has(path)) {
      db.set(path, []);
    }
    return db.get(path)!;
  };

  const split = (url: string): [string, string | null] => {
    // Record ids are ObjectIds, except storefronts' short ids
    const match = url.match(/^(.*)\/([0-9a-f]{24})$/i) ?? url.match(/^(\/:storefronts)\/([A-Za-z0-9]{1,40})$/);
    return match ? [match[1], match[2]] : [url, null];
  };

  const clone = <T>(value: T): T => (value === undefined ? value : structuredClone(value));

  function seed(path: string, record: Record<string, any>): Doc {
    const doc = { id: objectId(), date_created: new Date().toISOString(), ...clone(record) } as Doc;
    collection(path).push(doc);
    return doc;
  }

  // Like Swell, the settings keep their translations ($locale) only when asked for a list of languages, and then only
  // those languages (a stored "es-MX" matches "es"; "es-MX" doesn't match a stored "es")
  const appSettings = (locale?: string) => {
    const { $locale: translations = {}, ...settings } = clone(options.settings ?? {}) as Record<string, any>;
    const asked = typeof locale === "string" && locale.includes(",") ? locale.split(",") : null;
    const kept = asked ? Object.fromEntries(Object.entries(translations).filter(([code]) => asked.includes(code) || asked.includes(code.split("-")[0]))) : null;

    return { id: APP_OBJECT_ID, ...settings, ...(kept ? { $locale: kept } : {}) };
  };

  const api = {
    get: (async (url: string, query: Record<string, any> = {}) => {
      if (url === "/settings/notifications") {
        return clone(options.branding ?? {});
      }

      if (url === "/:details") {
        return clone(options.details ?? {});
      }

      if (url.startsWith("/settings/")) {
        return appSettings(query.$locale);
      }

      const [path, id] = split(url);

      if (id) {
        return clone(collection(path).find((doc) => doc.id === id) ?? null);
      }

      assertNoNull(query.where);

      let results = collection(path).filter((doc) => matches(doc, query.where));

      // Like the API's own search, over the fields a person would type
      if (query.search) {
        const needle = String(query.search).toLowerCase();
        results = results.filter((doc) =>
          [doc.name, doc.sku, doc.slug, doc.email, doc.number, doc.key].some((value) => String(value ?? "").toLowerCase().includes(needle)),
        );
      }

      if (query.sort) {
        const [field, direction] = String(query.sort).split(" ");
        const value = (doc: Doc) => getPath(doc, field) ?? "";
        results = [...results].sort((a, b) =>
          (value(a) > value(b) ? 1 : value(a) < value(b) ? -1 : 0) * (direction === "desc" ? -1 : 1),
        );
      }

      const limit = Number(query.limit ?? 15);
      const start = (Math.max(Number(query.page ?? 1), 1) - 1) * limit;

      return { count: results.length, results: clone(results.slice(start, start + limit)) };
    }),

    post: (async (url: string, data: Record<string, any>) => {
      for (const fields of UNIQUE[url] ?? []) {
        if (collection(url).some((doc) => fields.every((field) => doc[field] === data[field]))) {
          throw uniqueError(fields[0]);
        }
      }

      return clone(seed(url, data));
    }),

    put: (async (url: string, data: Record<string, any>) => {
      const [path, id] = split(url);
      const doc = collection(path).find((candidate) => candidate.id === id);

      if (!doc) {
        throw Object.assign(new Error(`Not found: ${url}`), { status: 404 });
      }

      // As in the real API, a write with `where` happens only while the record matches
      if (data.where && !matches(doc, data.where)) {
        return null;
      }

      for (const [key, value] of Object.entries(data)) {
        if (key === "where") {
          continue;
        }
        if (key === "$notify") {
          notifications.push({ path: url, ...(value as { id: string }) });
        } else if (key === "$inc") {
          for (const [field, amount] of Object.entries(value as Record<string, number>)) {
            setPath(doc, field, (getPath(doc, field) ?? 0) + amount);
          }
        } else if (key === "$push") {
          for (const [field, item] of Object.entries(value as Record<string, unknown>)) {
            setPath(doc, field, [...(getPath(doc, field) ?? []), clone(item)]);
          }
        } else if (key === "$pull") {
          for (const [field, condition] of Object.entries(value as Record<string, any>)) {
            setPath(doc, field, (getPath(doc, field) ?? []).filter((item: any) => !matches(item, condition)));
          }
        } else if (key === "$set") {
          for (const [field, replacement] of Object.entries(value as Record<string, unknown>)) {
            setPath(doc, field, clone(replacement));
          }
        } else if (key === "$app") {
          doc.$app = deepMerge(doc.$app ?? {}, clone(value));
        } else if (key.startsWith("$")) {
          throw new Error(`fake swell: unsupported update operator ${key}`);
        } else {
          doc[key] = clone(value);
        }
      }

      return clone(doc);
    }),

    delete: (async (url: string) => {
      const [path, id] = split(url);
      const list = collection(path);
      const index = list.findIndex((candidate) => candidate.id === id);

      return index < 0 ? null : clone(list.splice(index, 1)[0]);
    }),

    // Like the real record, settings carry the installed app's id
    settings: (async () => appSettings()),
  };

  return {
    api: api as unknown as SwellAPI,
    seed,
    all: (path) => collection(path),
    find: (path, id) => collection(path).find((doc) => doc.id === id),
    notifications,
  };
}
