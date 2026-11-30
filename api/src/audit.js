// Writes one audit-trail row using the caller's transaction client.
export async function logAction(c, req, action, entity, entityId, data) {
  await c.query(
    'INSERT INTO audit_log (org_id, user_id, action, entity, entity_id, data) VALUES ($1,$2,$3,$4,$5,$6)',
    [req.ctx.orgId, req.user.id, action, entity, entityId ?? null, data ? JSON.stringify(data) : null],
  );
}
