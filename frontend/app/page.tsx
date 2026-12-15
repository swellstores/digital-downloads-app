import Link from "next/link";
import { formatDateTime, NotConnected, plural } from "@/components/admin/bits";
import { dashUrl } from "@/lib/admin";
import { overview, RECEIPT_PATH } from "@/lib/overview";
import { pageAdmin } from "@/lib/page";
import { PLACES } from "@/lib/labels";


function Check({ done }: { done: boolean }) {
  return (
    <span className={`check-dot${done ? " done" : ""}`} aria-hidden="true">
      {done && (
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 6.5 5 9l4.5-5.5" />
        </svg>
      )}
    </span>
  );
}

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
          <code>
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
          <p className="card-sub">{left ? `${plural(left, "step")} left` : "You're all set"}</p>
        </div>
      </div>
      <ol className="steps">
        {steps.map((step) => (
          <li key={step.title} className={step.done ? "done" : undefined}>
            <Check done={step.done} />
            <div className="grow">
              <div className="strong">
                {step.title}
                {step.optional && !step.done && <span className="muted"> · optional</span>}
              </div>
              <div className="muted">{step.text}</div>
            </div>
            {step.action}
          </li>
        ))}
      </ol>
    </div>
  );

  if (!started) return <div className="grid narrow">{checklist}</div>;

  const most = data.top[0]?.downloads ?? 0;
  return (
    <div className="grid">
      {data.owedKeys > 0 && (
        <div className="notice warn">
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
          <span className="stat-value">{stats.downloads.toLocaleString("en-US")}</span>
        </Link>
        <Link className="card stat" href="/buyers">
          <span className="stat-label">Buyers with access</span>
          <span className="stat-value">{stats.buyers.toLocaleString("en-US")}</span>
        </Link>
        <Link className="card stat" href="/files">
          <span className="stat-label">Digital products</span>
          <span className="stat-value">{stats.products.toLocaleString("en-US")}</span>
        </Link>
        <Link className="card stat" href="/files">
          <span className="stat-label">Files and links</span>
          <span className="stat-value">{stats.files.toLocaleString("en-US")}</span>
        </Link>
      </div>
      <div className="split">
        <div className="card">
          <div className="card-head">
            <h2>Recent downloads</h2>
            <Link className="linklike small" href="/buyers?view=log">
              See all
            </Link>
          </div>
          {data.recent.length ? (
            <div className="tbl-wrap" style={{ marginTop: 8 }}>
              <table className="tbl">
                <thead>
                  <tr>
                    <th>File</th>
                    <th>Order</th>
                    <th>From</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <td className="strong">{r.file}</td>
                      <td className="nowrap">
                        {r.order ? (
                          <a className="linklike" href={dashUrl(admin.context, `orders/${r.order_id}`)} target="_blank" rel="noreferrer">
                            #{r.order}
                          </a>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="nowrap muted">{PLACES[r.place ?? ""] ?? "Emailed link"}</td>
                      <td className="nowrap muted">{formatDateTime(r.date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty">
              <h3>No downloads yet</h3>
              <p className="muted">Downloads show up here as buyers open their files.</p>
            </div>
          )}
        </div>
        <div className="grid">
          {(left > 0 || !setup.storage || !setup.receipt) && checklist}
          <div className="card">
            <div className="card-head">
              <h2>Most downloaded</h2>
              <span className="muted small">Last 30 days</span>
            </div>
            <div className="card-body stack" style={{ gap: 10 }}>
              {!data.top.length && <p className="muted">Nothing downloaded in the last 30 days.</p>}
              {data.top.map((file) => (
                <div key={file.id} className="rank">
                  <div className="row spread" style={{ flexWrap: "nowrap" }}>
                    <span className="ellipsis">{file.name}</span>
                    <span className="muted tabular">{file.downloads.toLocaleString("en-US")}</span>
                  </div>
                  <span className="track">
                    <span className="fill" style={{ width: `${most ? Math.max(Math.round((file.downloads / most) * 100), 2) : 0}%` }} />
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
