"use client";

import { useState } from "react";
import type { KeyChange, KeyRow } from "@/lib/key-types";
import { formatDate, KeyBadge } from "./bits";
import { Drawer } from "./drawer";
import { K } from "./kit";
import { api, useToast } from "./shell";

// One license key in a panel over the list: copy it, see where it's activated and free a device, revoke or restore
// it. An imported key nobody has bought can be deleted instead.
export default function KeyPanel({ row: opened, orderUrl, onClose, onChanged }: { row: KeyRow; orderUrl: (id: string) => string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [row, setRow] = useState(opened);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const sold = row.status !== "available";

  // An action on the key: the answer is what it changed of the row
  const act = async (name: string, body: Record<string, unknown>, done: string) => {
    setBusy(name);
    try {
      const change = await api<KeyChange | { deleted: true }>(`/keys/${row.id}`, body);
      toast(done);
      onChanged();
      if ("deleted" in change) return onClose();
      setRow({ ...row, ...change });
      setConfirming(false);
    } catch (error) {
      toast((error as Error).message, "danger");
    } finally {
      setBusy("");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(row.key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The dashboard's frame may not allow it; the key selects whole with one click
      toast("Couldn't copy. Select the key and copy it.", "danger");
    }
  };

  return (
    <Drawer
      label="License key"
      title="License key"
      sub={[row.product?.name ?? "Deleted product", row.tier].filter(Boolean).join(" · ")}
      onClose={onClose}
      foot={
        <>
          <K as="swell-button" variant="secondary" onClick={onClose}>
            Close
          </K>
          <span className="grow" />
          {row.status === "revoked" ? (
            <K as="swell-button" loading={busy === "restore" || undefined} onClick={() => act("restore", { action: "restore" }, "Key restored. It works again.")}>
              Restore key
            </K>
          ) : confirming ? (
            <>
              <span className="muted small">{sold ? "Its buyer can no longer use it." : "This can't be undone."}</span>
              <K
                as="swell-button"
                variant="destructive"
                loading={busy === "revoke" || busy === "delete" || undefined}
                onClick={() => (sold ? act("revoke", { action: "revoke" }, "Key revoked.") : act("delete", { action: "delete" }, "Key deleted."))}
              >
                {sold ? "Revoke key" : "Delete key"}
              </K>
            </>
          ) : (
            <K as="swell-button" variant="destructive" appearance="plain" onClick={() => setConfirming(true)}>
              {sold ? "Revoke key…" : "Delete key…"}
            </K>
          )}
        </>
      }
    >
      <div className="picked">
        <code className="mono key-text grow">{row.key}</code>
        <K as="swell-button" size="small" variant="secondary" onClick={copy}>
          <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
        </K>
      </div>

      <dl className="facts">
        <dt>Status</dt>
        <dd>
          <KeyBadge status={row.status} />
        </dd>
        <dt>Product</dt>
        <dd>{row.product?.name ?? "Deleted product"}</dd>
        {row.tier && (
          <>
            <dt>Tier</dt>
            <dd>{row.tier}</dd>
          </>
        )}
        <dt>Order</dt>
        <dd>
          {row.order_id ? (
            <>
              <a className="linklike" href={orderUrl(row.order_id)} target="_blank" rel="noreferrer">
                {row.order ? `#${row.order}` : "Open order"}
              </a>
              {row.date_assigned && <span className="muted"> · {formatDate(row.date_assigned)}</span>}
            </>
          ) : (
            <span className="muted">{row.imported ? "Not sold yet" : "–"}</span>
          )}
        </dd>
        {sold && (
          <>
            <dt>{row.status === "expired" ? "Expired" : "Expires"}</dt>
            <dd>{formatDate(row.date_expires) || "Never"}</dd>
          </>
        )}
      </dl>

      {sold && (
        <div>
          <div className="section-label">
            Devices · {row.devices.length}
            {row.device_limit ? ` of ${row.device_limit}` : ""}
          </div>
          {row.devices.length ? (
            <ul className="timeline">
              {row.devices.map((device) => (
                <li key={device.id}>
                  <span style={{ minWidth: 0 }}>
                    <span className="block ellipsis">{device.name || device.id}</span>
                    <span className="muted small">{[device.name ? device.id : "", formatDate(device.date)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <K
                    as="swell-button"
                    size="small"
                    variant="secondary"
                    loading={busy === device.id || undefined}
                    onClick={() => act(device.id, { action: "remove_device", instance_id: device.id }, "Device removed. The buyer can activate another.")}
                  >
                    Remove
                  </K>
                </li>
              ))}
            </ul>
          ) : (
            <div className="muted">Not activated on a device yet.</div>
          )}
        </div>
      )}
    </Drawer>
  );
}
