import Link from "next/link";
import { CheckDot, NotConnected, number, plural } from "@/components/admin/bits";
import { DateText } from "@/components/admin/date";
import { dashUrl } from "@/lib/admin";
import { overview, RECEIPT_PATH } from "@/lib/overview";
import { pageAdmin } from "@/lib/page";
import { PLACES } from "@/lib/labels";

// Overview: what to set up first, then what needs attention, then how downloads are going. Rendered on the server.
export default async function OverviewPage() {
  const admin = await pageAdmin();
  if (!admin) return <NotConnected />;
  const data = await overview(admin);
  const { setup, stats } = data;
  const settingsUrl = dashUrl(admin.context, `apps/${admin.context.appId}`);
  const started = setup.files || setup.orders;
  const steps = [
    {
      done: setup.files,
      title: "Add a file or a link to a product",
      text: "Buyers get everything on a product right after they pay. Adding a file also turns off shipping for the product.",
      action: (
        <Link className={`btn${setup.files ? "" : " primary"} sm`} href="/files">
          {setup.files ? "See your files" : "Add files"}
        </Link>
      ),
    },
    {
      done: setup.storage,
      optional: true,
      title: "Connect your file storage",
      text: "Needed to upload files. Skip it if you only sell links (Dropbox, Google Drive, Vimeo or any other https address).",
      action: (
        <a className="btn sm" href={settingsUrl} target="_blank" rel="noreferrer">
          {setup.storage ? "Storage settings" : "Connect storage"}
        </a>
      ),
    },
    {
      done: setup.receipt,
      optional: true,
      title: "Show downloads right after checkout",
      text: (
        <>
          On Wave storefronts, buyers can see their files as soon as they pay. In Checkout › Advanced, turn on the
          receipt page and enter your storefront&apos;s address followed by:
          <code className="mono block">
            {RECEIPT_PATH.replace("{checkout_id}", "")}
            <wbr />
            {"{checkout_id}"}
          </code>
        </>
      ),
      action: (
        <a className="btn sm" href={dashUrl(admin.context, "settings/checkout")} target="_blank" rel="noreferrer">
          Checkout
        </a>
      ),
    },
    {
      done: setup.orders,
      title: "Place a test order",
      text: "Buy the product yourself to see the email and the downloads page your buyers get.",
      action: null,
    },
  ];
  const left = steps.filter((s) => !s.done && !s.optional).length;

  const checklist = (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>{started ? "Finish setting up" : "Start selling downloads"}</h2>
          <p className="card-sub">{left ? `${plural(left, "step")} left` : "Only optional steps left"}</p>
        </div>
      </div>
      <ol className="steps">
        {steps.map((step) => (
          <li key={step.title} className={step.done ? "done" : undefined}>
            <CheckDot done={step.done} />
            <div className="step-text">
              <div>
                {step.done ? (
                  step.title
                ) : (
                  <>
                    <span className="strong">{step.title}</span>
                    {step.optional && <span className="muted"> · optional</span>}
                    <div className="muted">{step.text}</div>
                  </>
                )}
              </div>
              {step.action}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );

  if (!started) return <div className="narrow">{checklist}</div>;

  const most = data.top[0]?.downloads ?? 0;
  return (
    <div className="grid overview">
      {data.owedKeys > 0 && (
        <div className="callout warn">
          <span>
            <span className="strong">{plural(data.owedKeys, "order")}</span> {data.owedKeys === 1 ? "is" : "are"} still owed license keys, because a product ran out of
            imported keys. Import more, then resend the downloads email from each order.
          </span>
          <Link className="btn primary" href="/keys">
            Import keys
          </Link>
        </div>
      )}
      <div className="stats">
        <Link className="card stat" href="/buyers?view=log">
          <span className="stat-label">Downloads, last 30 days</span>
          <span className="stat-value">{number(stats.downloads)}</span>
        </Link>
        <Link className="card stat" href="/buyers">
          <span className="stat-label">Buyers with access</span>
          <span className="stat-value">{number(stats.buyers)}</span>
        </Link>
        <Link className="card stat" href="/files">
          <span className="stat-label">Digital products</span>
          <span className="stat-value">{number(stats.products)}</span>
        </Link>
        <Link className="card stat" href="/files">
          <span className="stat-label">Files and links</span>
          <span className="stat-value">{number(stats.files)}</span>
        </Link>
      </div>
      <div className="split">
        <div className="card">
          <div className="card-head">
            <h2>Recent downloads</h2>
            <Link className="linklike" href="/buyers?view=log" aria-label="See all downloads">
              See all
            </Link>
          </div>
          {data.recent.length ? (
            <table className="tbl">
              <thead>
                <tr>
                  <th className="name">File</th>
                  <th>Order</th>
                  <th className="hide-s">From</th>
                  <th className="hide-s">When</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((r) => {
                  const when = <DateText iso={r.date} time />;
                  const place = PLACES[r.place ?? ""] ?? "Emailed link";
                  return (
                    <tr key={r.id}>
                      <td className="name">
                        {r.file}
                        <div className="at-s muted small">
                          {when} · {place}
                        </div>
                      </td>
                      <td>
                        {r.order ? (
                          <a className="linklike" href={dashUrl(admin.context, `orders/${r.order_id}`)} target="_blank" rel="noreferrer">
                            #{r.order}
                          </a>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="hide-s">{place}</td>
                      <td className="hide-s muted">{when}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <div className="empty">
              <h3>No downloads in the last 30 days</h3>
            </div>
          )}
        </div>
        <div className="grid">
          {left > 0 && checklist}
          <div className="card">
            <div className="card-head">
              <h2>Most downloaded</h2>
              <span className="muted small">Last 30 days</span>
            </div>
            <div className="card-body stack">
              {!data.top.length && <p className="muted">Nothing downloaded in the last 30 days.</p>}
              {data.top.map((file) => (
                <div key={file.id} className="rank">
                  <div>
                    <span className="ellipsis">{file.name}</span>
                    <span className="muted tabular">{number(file.downloads)}</span>
                  </div>
                  <span className="track">
                    <span style={{ width: `${most ? Math.max(Math.round((file.downloads / most) * 100), 2) : 0}%` }} />
                  </span>
                </div>
              ))}
            </div>
          </div>
          {!left && (!setup.storage || !setup.receipt) && checklist}
        </div>
      </div>
    </div>
  );
}
