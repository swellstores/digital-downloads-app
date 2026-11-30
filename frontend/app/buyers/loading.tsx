export default function Loading() {
  return (
    <div className="card" aria-busy="true" aria-label="Loading buyers">
      <div className="toolbar">
        <span className="sk" style={{ width: 190, height: 32 }} />
        <span className="sk" style={{ width: 330, height: 32 }} />
        <span className="sk" style={{ width: 240, height: 32 }} />
      </div>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="sk-row">
          <span style={{ flex: 1, display: "grid", gap: 6 }}>
            <span className="sk" style={{ width: "30%", height: 12 }} />
            <span className="sk" style={{ width: "42%", height: 10 }} />
          </span>
          <span className="sk" style={{ width: 52, height: 12 }} />
          <span className="sk" style={{ width: 170, height: 12 }} />
          <span className="sk" style={{ width: 64, height: 20 }} />
          <span className="sk" style={{ width: 80, height: 12 }} />
        </div>
      ))}
    </div>
  );
}
