export function View({ title, detail }) {
  return (
    <main
      style={{
        maxWidth: "32rem",
        margin: "15vh auto",
        padding: "0 1.5rem",
        fontFamily: "system-ui, sans-serif",
        color: "#36393f",
        overflowWrap: "anywhere",
      }}
    >
      <h1 style={{ margin: 0, fontSize: 20 }}>{title}</h1>
      <p style={{ lineHeight: 1.5, whiteSpace: "pre-wrap" }}>{detail}</p>
    </main>
  )
}
