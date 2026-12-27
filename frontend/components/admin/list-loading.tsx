// A list on its way: its bar, then rows as wide apart as the ones that will replace them
export function ListLoading({ label, bar, columns }: { label: string; bar: number[]; columns: number[] }) {
  return (
    <div className="card" role="img" aria-busy="true" aria-label={label}>
      <div className="toolbar">
        {bar.map((width, i) => (
          <span key={i} className="sk" style={{ width, height: 34 }} />
        ))}
      </div>
      {Array.from({ length: 12 }, (_, row) => (
        <div key={row} className="sk-row">
          {columns.map((width, i) => (
            <span key={i} className={`sk${i ? " hide-s" : " grow"}`} style={{ width, height: 12 }} />
          ))}
          <span className="sk" style={{ width: 56, height: 12 }} />
        </div>
      ))}
    </div>
  );
}
