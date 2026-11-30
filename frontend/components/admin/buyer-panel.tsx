"use client";

import { useEffect, useState } from "react";
import type { BuyerDetail, BuyerRow } from "@/lib/buyer-types";
import { AccessBadge, Badge, Email, formatDate, KeyBadge, plural } from "./bits";
import { Drawer } from "./drawer";
import { K } from "./kit";
import { api, useToast } from "./shell";

// One purchase in a panel over the list: what the buyer got, how much of it they have used, and the actions that
// change their access. It opens with what the list already knows; the files and license keys follow.
export default function BuyerPanel({ row: listed, orderUrl, onClose, onChanged }: { row: BuyerRow; orderUrl: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<BuyerDetail | null>(null);
  const [failed, setFailed] = useState("");
  const [busy, setBusy] = useState("");
  const [days, setDays] = useState("30");
  const [revoking, setRevoking] = useState(false);
  const [emailLink, setEmailLink] = useState(true);
  const row = detail?.row ?? listed;
  const revoked = row.status === "revoked";

  useEffect(() => {
    let current = true;
    api<{ buyer: BuyerDetail }>(`/buyers/${listed.id}`).then(
      (d) => current && setDetail(d.buyer),
      (error) => current && setFailed((error as Error).message),
    );
    return () => {
      current = false;
    };
  }, [listed.id]);

  // `key` names the button that shows it is working
  const run = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    try {
      const done = await api<{ message: string; buyer: BuyerDetail }>(`/buyers/${listed.id}`, body);
      setDetail(done.buyer);
      toast(done.message);
      onChanged();
    } catch (error) {
      toast((error as Error).message, "danger");
    } finally {
      setBusy("");
      setRevoking(false);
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
        revoking && !revoked ? (
          // The confirmation takes the whole row, so nothing wraps
          <>
            <K as="swell-button" variant="destructive" loading={busy === "revoke" || undefined} onClick={() => run("revoke", { action: "revoke_access" })}>
              Revoke access
            </K>
            <K as="swell-button" variant="secondary" onClick={() => setRevoking(false)}>
              Cancel
            </K>
            <span className="muted small grow">The buyer loses the downloads and license keys at once.</span>
          </>
        ) : (
        <>
          <K as="swell-button" variant="secondary" onClick={onClose}>
            Close
          </K>
          <span className="grow" />
          {revoked ? (
            <K as="swell-button" variant="secondary" loading={busy === "restore" || undefined} onClick={() => run("restore", { action: "restore_access" })}>
              Restore access
            </K>
          ) : (
            <K as="swell-button" variant="destructive" appearance="plain" onClick={() => setRevoking(true)}>
              Revoke access…
            </K>
          )}
        </>
        )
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
        <dd>
          <AccessBadge status={row.status} />
        </dd>
        <dt>Access ends</dt>
        <dd>{row.expires ? formatDate(row.expires) : row.subscription ? "With the subscription" : "Never"}</dd>
        <dt>Last download</dt>
        <dd>{formatDate(row.last_download) || "–"}</dd>
        <dt>Email sent</dt>
        <dd>{detail ? formatDate(detail.notified) || "–" : ""}</dd>
      </dl>

      <div>
        <div className="section-label">Files</div>
        {!detail ? (
          failed ? (
            <p className="muted">{failed}</p>
          ) : (
            <span className="sk" style={{ height: 43 }} aria-label="Loading files" />
          )
        ) : detail.files.length ? (
          <ul className="buyer-list">
            {detail.files.map((file) => (
              <li key={file.id}>
                <span className="grow ellipsis">{file.name}</span>
                <span className="muted small meta">{file.left === null ? `${plural(file.used, "download")}, no limit` : `${file.used} used, ${file.left} left`}</span>
                <K
                  as="swell-button"
                  size="small"
                  variant="secondary"
                  disabled={!file.used || undefined}
                  loading={busy === `file ${file.id}` || undefined}
                  onClick={() => run(`file ${file.id}`, { action: "reset_file", file_id: file.id })}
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
          <div className="section-label">License keys</div>
          <ul className="buyer-list">
            {detail.keys.map((key) => (
              <li key={key.key} className="buyer-key">
                <div className="row">
                  <code className="buyer-mono">{key.key}</code>
                  {key.status !== "active" && <KeyBadge status={key.status} />}
                  <span className="muted small meta">
                    {key.limit ? `${key.devices.length} of ${plural(key.limit, "device")}` : plural(key.devices.length, "device")}
                    {key.expires && key.status === "active" && ` · until ${formatDate(key.expires)}`}
                  </span>
                </div>
                {key.devices.map((device) => (
                  <div key={device.id} className="buyer-device">
                    <span className="grow ellipsis">
                      {device.name && `${device.name} · `}
                      {device.id}
                    </span>
                    <K
                      as="swell-button"
                      size="small"
                      variant="secondary"
                      loading={busy === `device ${key.key} ${device.id}` || undefined}
                      onClick={() => run(`device ${key.key} ${device.id}`, { action: "remove_device", key: key.key, device: device.id })}
                    >
                      Remove
                    </K>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="stack">
        <div>
          <div className="section-label">Actions</div>
          <p className="muted small">These cover every digital product in the order, like the order&apos;s own Actions menu.</p>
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
            <K as="swell-input" type="number" size="small" min={1} max={3650} className="buyer-days" aria-label="Days to add" value={days} on={{ input: (e) => setDays(e.currentTarget.value) }} />
            <span>days</span>
            <K as="swell-button" size="small" variant="secondary" loading={busy === "extend" || undefined} onClick={() => run("extend", { action: "extend_access", days: Number(days) })}>
              Extend
            </K>
          </div>
        )}
        <div className="callout">
          <div className="strong">Replace downloads link</div>
          <p className="muted">Makes a new link to this order&apos;s downloads. The link in the emails already sent stops working.</p>
          {!revoked && <K as="swell-checkbox" label="Email the new link to the buyer" checked={emailLink || undefined} on={{ change: (e) => setEmailLink(e.currentTarget.checked) }} />}
          <div>
            <K as="swell-button" variant="secondary" loading={busy === "link" || undefined} onClick={() => run("link", { action: "replace_link", email: emailLink && !revoked })}>
              Replace link
            </K>
          </div>
        </div>
      </div>
    </Drawer>
  );
}
