"use client";

import { useEffect, useRef, useState } from "react";
import type { ProductOption } from "@/lib/types";
import { Thumb } from "./bits";
import { K } from "./kit";
import { api } from "./shell";

// Choosing a product by typing its name or SKU. Shows the chosen product as a row with "Change".
export function ProductPicker({
  value,
  onChange,
  label = "Product",
  compact,
}: {
  value: ProductOption | null;
  onChange: (product: ProductOption | null) => void;
  label?: string;
  compact?: boolean;
}) {
  const [text, setText] = useState("");
  const [options, setOptions] = useState<ProductOption[]>([]);
  const latest = useRef(0);

  useEffect(() => {
    if (value) return;
    const run = ++latest.current;
    const timer = setTimeout(
      () =>
        api<{ products: ProductOption[] }>(`/products?search=${encodeURIComponent(text.trim())}`).then(
          (d) => run === latest.current && setOptions(d.products),
          () => {},
        ),
      text ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [text, value]);

  // Choosing and "Change" swap the field and the chosen row: the focus goes from one to the other
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const choose = (product: ProductOption | null) => {
    touched.current = true;
    onChange(product);
  };
  useEffect(() => {
    if (touched.current) box.current?.querySelector<HTMLElement>("button, input")?.focus();
    touched.current = false;
  }, [value]);

  return (
    <div ref={box}>
      {value ? (
        <div className={`picked${compact ? " compact" : ""}`}>
          <Thumb src={value.image} />
          <span className="grow ellipsis">
            {value.name}
            {value.sku && !compact && <span className="muted"> · {value.sku}</span>}
          </span>
          <button type="button" className="linklike small" aria-label={`Change the product, now ${value.name}`} onClick={() => choose(null)}>
            Change
          </button>
        </div>
      ) : (
        <K
          as="swell-lookup"
          label={compact ? undefined : label}
          aria-label={label}
          placeholder="Search products by name or SKU"
          value={text}
          on={{ input: (e) => setText(e.currentTarget.value) }}
        >
          <K as="swell-lookup-list">
            {options.map((product) => (
              <K
                as="swell-lookup-option"
                key={product.id}
                value={product.id}
                hint={product.sku ?? undefined}
                onClick={(event: { preventDefault: () => void }) => {
                  // The field would write the label into itself; the picked row replaces the field instead
                  event.preventDefault();
                  setText("");
                  choose(product);
                }}
              >
                {product.name}
              </K>
            ))}
          </K>
        </K>
      )}
    </div>
  );
}
