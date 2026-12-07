export const View = (data) => (
  <Card>
    <Title>{data.title}</Title>
    <Value>{data.value}</Value>
    <Rows>
      {data.rows.map((row) => (
        <Row key={row}>{row}</Row>
      ))}
    </Rows>
    <Approve onPress={{ type: "approve", payload: { id: data.id } }}>
      Approve
    </Approve>
  </Card>
)
