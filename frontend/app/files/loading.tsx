export default function Loading() {
  return (
    <div className="card" aria-busy="true" aria-label="Loading files">
      <div className="toolbar">
        <span className="sk" style={{ width: 210, height: 32 }} />
        <span className="sk" style={{ width: 240, height: 32 }} />
        <span className="grow" />
        <span className="sk" style={{ width: 200, height: 32 }} />
      </div>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="sk-row">
          <span className="sk" style={{ width: 32, height: 32 }} />
          <span style={{ flex: 1, display: "grid", gap: 6 }}>
            <span className="sk" style={{ width: "34%", height: 12 }} />
            <span className="sk" style={{ width: "22%", height: 10 }} />
          </span>
          <span className="sk" style={{ width: 150, height: 12 }} />
          <span className="sk" style={{ width: 56, height: 12 }} />
          <span className="sk" style={{ width: 80, height: 12 }} />
        </div>
      ))}
    </div>
  );
}
