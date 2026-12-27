"use client";

import { useRef, useState } from "react";
import { swap } from "@/lib/focus";
import type { KeyChange, KeyRow } from "@/lib/key-types";
import { KeyBadge } from "./bits";
import { DateText } from "./date";
import { Drawer, Foot } from "./drawer";
import { K } from "./kit";
import { api, useToast } from "./shell";

// One license key in a panel over the list: copy it, see where it's activated and free a device, revoke or restore
// it. An imported key nobody has bought can be deleted instead.
export default function KeyPanel({ row: opened, orderUrl, onClose, onChanged }: { row: KeyRow; orderUrl: (id: string) => string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [row, setRow] = useState(opened);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const status = useRef<HTMLElement>(null);
  const devices = useRef<HTMLHeadingElement>(null);
  const sold = row.status !== "available";

  // An action on the key: the answer is what it changed of the row. `line` shows it, and gets the focus when the action's
  // button goes.
  const act = async (name: string, body: Record<string, unknown>, done: string, line = status) => {
    setBusy(name);
    try {
      const change = await api<KeyChange | { deleted: true }>(`/keys/${row.id}`, body);
      toast(done);
      onChanged();
      if ("deleted" in change) return onClose();
      swap(
        () => setRow({ ...row, ...change }),
        () => line.current,
      );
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
      onClose={onClose}
      foot={
        <Foot
          risky={
            row.status === "revoked"
              ? undefined
              : sold
                ? { label: "Revoke key", ask: "Its buyer can no longer use it.", busy: busy === "revoke", onConfirm: () => act("revoke", { action: "revoke" }, "Key revoked.") }
                : { label: "Delete key", ask: "This can't be undone.", busy: busy === "delete", onConfirm: () => act("delete", { action: "delete" }, "Key deleted.") }
          }
        >
          {row.status === "revoked" && (
            <K as="swell-button" variant="secondary" loading={busy === "restore" || undefined} onClick={() => act("restore", { action: "restore" }, "Key restored. It works again.")}>
              Restore key
            </K>
          )}
          <K as="swell-button" variant="secondary" onClick={onClose}>
            Close
          </K>
        </Foot>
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
        <dd tabIndex={-1} ref={status}>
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
              {row.date_assigned && (
                <span className="muted">
                  {" · "}
                  <DateText iso={row.date_assigned} />
                </span>
              )}
            </>
          ) : (
            <span className="muted">{row.imported ? "Not sold yet" : "–"}</span>
          )}
        </dd>
        {sold && (
          <>
            <dt>{row.status === "expired" ? "Expired" : "Expires"}</dt>
            <dd>{row.date_expires ? <DateText iso={row.date_expires} /> : "Never"}</dd>
          </>
        )}
      </dl>

      {sold && (
        <div>
          <h3 className="label" tabIndex={-1} ref={devices}>
            Devices · {row.devices.length}
            {row.device_limit ? ` of ${row.device_limit}` : ""}
          </h3>
          {row.devices.length ? (
            <ul className="items">
              {row.devices.map((device) => (
                <li key={device.id}>
                  <span className="grow">
                    <span className="block ellipsis">{device.name || device.id}</span>
                    <span className="muted small">
                      {device.name && `${device.id} · `}
                      <DateText iso={device.date} />
                    </span>
                  </span>
                  <K
                    as="swell-button"
                    size="small"
                    variant="secondary"
                    aria-label={`Remove ${device.name || device.id}`}
                    loading={busy === device.id || undefined}
                    onClick={() => act(device.id, { action: "remove_device", instance_id: device.id }, "Device removed. The buyer can activate another.", devices)}
                  >
                    Remove
                  </K>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Not activated on a device yet.</p>
          )}
        </div>
      )}
    </Drawer>
  );
}
