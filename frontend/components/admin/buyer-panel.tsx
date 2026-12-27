"use client";

import { useEffect, useRef, useState } from "react";
import type { BuyerDetail, BuyerRow } from "@/lib/buyer-types";
import { swap } from "@/lib/focus";
import { AccessBadge, Badge, Email, KeyBadge, plural } from "./bits";
import { DateText } from "./date";
import { Drawer, Foot } from "./drawer";
import { K } from "./kit";
import { api, useToast } from "./shell";

// One purchase in a panel over the list: what the buyer got, how much of it they have used, and the actions that
// change their access. It opens with what the list already knows; the files and license keys follow.
export default function BuyerPanel({ row: listed, orderUrl, onClose, onChanged }: { row: BuyerRow; orderUrl: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<BuyerDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const [days, setDays] = useState("30");
  const [emailLink, setEmailLink] = useState(true);
  const access = useRef<HTMLElement>(null);
  const files = useRef<HTMLHeadingElement>(null);
  const row = detail?.row ?? listed;
  const revoked = row.status === "revoked";

  const load = () => {
    setFailed(false);
    api<{ buyer: BuyerDetail }>(`/buyers/${listed.id}`).then(
      (d) => setDetail(d.buyer),
      () => setFailed(true),
    );
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [listed.id]);

  // `key` names the button that shows it is working. `line` shows what changed, and gets the focus when that button goes.
  const run = async (key: string, body: Record<string, unknown>, line: Element | null = access.current) => {
    setBusy(key);
    try {
      const done = await api<{ message: string; buyer: BuyerDetail }>(`/buyers/${listed.id}`, body);
      swap(
        () => (setDetail(done.buyer), setFailed(false)),
        () => line,
      );
      toast(done.message);
      onChanged();
    } catch (error) {
      toast((error as Error).message, "danger");
    } finally {
      setBusy("");
    }
  };

  return (
    <Drawer
      label="Buyer"
      title={row.name ?? (row.email ? <Email value={row.email} /> : "Unknown buyer")}
      sub={
        (row.name && row.email) || row.guest ? (
          <span className="row">
            {row.name && (
              <span>
                <Email value={row.email} />
              </span>
            )}
            {row.guest && <Badge>Guest</Badge>}
          </span>
        ) : undefined
      }
      onClose={onClose}
      foot={
        <Foot
          risky={
            revoked
              ? undefined
              : {
                  label: "Revoke access",
                  ask: "The buyer loses the downloads and license keys at once.",
                  busy: busy === "revoke",
                  onConfirm: () => run("revoke", { action: "revoke_access" }),
                }
          }
        >
          {revoked && (
            <K as="swell-button" variant="secondary" loading={busy === "restore" || undefined} onClick={() => run("restore", { action: "restore_access" })}>
              Restore access
            </K>
          )}
          <K as="swell-button" variant="secondary" onClick={onClose}>
            Close
          </K>
        </Foot>
      }
    >
      <dl className="facts">
        <dt>Order</dt>
        <dd>
          <a className="linklike" href={orderUrl} target="_blank" rel="noreferrer">
            {row.order_number ? `#${row.order_number}` : "Open order"}
          </a>
        </dd>
        <dt>Product</dt>
        <dd>
          {row.product}
          {row.variant && <span className="muted"> · Only {row.variant}</span>}
        </dd>
        <dt>Access</dt>
        <dd tabIndex={-1} ref={access}>
          <AccessBadge status={row.status} />
        </dd>
        <dt>Access ends</dt>
        <dd>{row.expires ? <DateText iso={row.expires} /> : row.subscription ? "With the subscription" : "Never"}</dd>
        <dt>Last download</dt>
        <dd>
          <DateText iso={row.last_download} />
        </dd>
        {!failed && (
          <>
            <dt>Email sent</dt>
            <dd>{detail ? <DateText iso={detail.notified} /> : <span className="sk" style={{ width: 80, height: 19 }} />}</dd>
          </>
        )}
      </dl>

      <div>
        <h3 className="label" tabIndex={-1} ref={files}>
          Files
        </h3>
        {failed ? (
          <p role="alert">
            <span className="error-text">The files couldn&apos;t load.</span>{" "}
            <button type="button" className="linklike" onClick={() => swap(load, () => files.current)}>
              Try again
            </button>
          </p>
        ) : !detail ? (
          <span className="sk" style={{ height: 46 }} role="img" aria-label="Loading files" />
        ) : detail.files.length ? (
          <ul className="items">
            {detail.files.map((file) => (
              <li key={file.id}>
                <span className="grow ellipsis">{file.name}</span>
                <span className="muted tabular" tabIndex={-1}>{file.left === null ? `${plural(file.used, "download")}, no limit` : `${file.used} used, ${file.left} left`}</span>
                <K
                  as="swell-button"
                  size="small"
                  variant="secondary"
                  aria-label={`Reset the downloads of ${file.name}`}
                  disabled={!file.used || undefined}
                  loading={busy === `file ${file.id}` || undefined}
                  onClick={(e: { currentTarget: Element }) => run(`file ${file.id}`, { action: "reset_file", file_id: file.id }, e.currentTarget.previousElementSibling)}
                >
                  Reset
                </K>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">This product has no files{detail.keys.length ? ", only a license key" : ""}.</p>
        )}
      </div>

      {detail && detail.keys.length > 0 && (
        <div>
          <h3 className="label">License keys</h3>
          <ul className="items">
            {detail.keys.map((key) => (
              <li key={key.key} className="wrap">
                <code className="mono">{key.key}</code>
                {key.status !== "active" && <KeyBadge status={key.status} />}
                <span className="muted tabular" tabIndex={-1}>
                  {key.limit ? `${key.devices.length} of ${plural(key.limit, "device")}` : plural(key.devices.length, "device")}
                  {key.expires && key.status === "active" && (
                    <>
                      {" · until "}
                      <DateText iso={key.expires} />
                    </>
                  )}
                </span>
                {key.devices.length > 0 && (
                  <ul className="items">
                    {key.devices.map((device) => (
                      <li key={device.id}>
                        <span className="grow ellipsis second">
                          {device.name && `${device.name} · `}
                          {device.id}
                        </span>
                        <K
                          as="swell-button"
                          size="small"
                          variant="secondary"
                          aria-label={`Remove ${device.name || device.id}`}
                          loading={busy === `device ${key.key} ${device.id}` || undefined}
                          onClick={(e: { currentTarget: Element }) =>
                            run(`device ${key.key} ${device.id}`, { action: "remove_device", key: key.key, device: device.id }, e.currentTarget.closest(".wrap")!.querySelector(".tabular"))
                          }
                        >
                          Remove
                        </K>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="stack">
        <div>
          <h3 className="label">The whole order</h3>
          <p className="muted">These cover every digital product in the order, like the order&apos;s own Actions menu.</p>
        </div>
        <div className="row">
          <K as="swell-button" variant="secondary" disabled={revoked || undefined} loading={busy === "email" || undefined} onClick={() => run("email", { action: "resend_email" })}>
            Email downloads again
          </K>
          <K as="swell-button" variant="secondary" loading={busy === "reset" || undefined} onClick={() => run("reset", { action: "reset_counts" })}>
            Reset all download counts
          </K>
        </div>
        {row.expires && (
          <div className="row">
            <span>Extend access by</span>
            <K as="swell-input" type="number" size="small" min={1} max={3650} style={{ width: 72 }} aria-label="Days to add" value={days} on={{ input: (e) => setDays(e.currentTarget.value) }} />
            <span>days</span>
            <K as="swell-button" size="small" variant="secondary" loading={busy === "extend" || undefined} onClick={() => run("extend", { action: "extend_access", days: Number(days) })}>
              Extend
            </K>
          </div>
        )}
      </div>

      <details className="more">
        <summary>Replace downloads link</summary>
        <div className="stack">
          <p className="muted">Makes a new link to this order&apos;s downloads. The link in the emails already sent stops working.</p>
          {!revoked && <K as="swell-checkbox" label="Email the new link to the buyer" checked={emailLink || undefined} on={{ change: (e) => setEmailLink(e.currentTarget.checked) }} />}
          <div>
            <K as="swell-button" variant="secondary" loading={busy === "link" || undefined} onClick={() => run("link", { action: "replace_link", email: emailLink && !revoked })}>
              Replace link
            </K>
          </div>
        </div>
      </details>
    </Drawer>
  );
}
