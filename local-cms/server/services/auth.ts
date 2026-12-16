import crypto from 'node:crypto';
import { db, emitDbMutation } from '../db.js';
import type { AuditLogRecord, PublicUser, UserRecord, UserRole } from '../types.js';

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const VALID_ROLES = new Set<UserRole>(['admin', 'chief_editor', 'editor', 'viewer']);

export function hashPassword(password: string): string {
  const pwd = String(password || '');
  if (pwd.length < 6) throw new Error('Mật khẩu phải có ít nhất 6 ký tự.');
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pwd, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(String(password || ''), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function toPublicUser(row: UserRecord): PublicUser {
  let allowed: string[] = [];
  try {
    const parsed = JSON.parse(row.allowed_websites_json || '[]');
    if (Array.isArray(parsed)) allowed = parsed.map(String).filter(Boolean);
  } catch {
    allowed = [];
  }
  return {
    user_id: row.user_id,
    email: row.email,
    display_name: row.display_name,
    role: VALID_ROLES.has(row.role) ? row.role : 'editor',
    allowed_websites: allowed,
    status: row.status === 'disabled' ? 'disabled' : 'active',
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_login_at: row.last_login_at
  };
}

export function countUsers(): number {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  return Number(row?.cnt || 0);
}

export function isAuthEnabled(): boolean {
  return countUsers() > 0;
}

export function listUsers(): PublicUser[] {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all() as unknown as UserRecord[];
  return rows.map(toPublicUser);
}

export function getUserRecordById(userId: string): UserRecord | undefined {
  return db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId) as unknown as UserRecord | undefined;
}

export function getUserRecordByEmail(email: string): UserRecord | undefined {
  return db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').get(email.trim()) as unknown as UserRecord | undefined;
}

export function upsertUserFromSync(u: UserRecord): void {
  if (!u?.user_id || !u?.email) return;
  db.prepare(`
    INSERT INTO users (
      user_id, email, display_name, password_hash, role, allowed_websites_json, status,
      created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      email = excluded.email,
      display_name = excluded.display_name,
      password_hash = excluded.password_hash,
      role = excluded.role,
      allowed_websites_json = excluded.allowed_websites_json,
      status = excluded.status,
      updated_at = excluded.updated_at,
      last_login_at = excluded.last_login_at
  `).run(
    u.user_id,
    u.email.trim().toLowerCase(),
    u.display_name || u.email,
    u.password_hash || '',
    VALID_ROLES.has(u.role) ? u.role : 'editor',
    u.allowed_websites_json || '[]',
    u.status === 'disabled' ? 'disabled' : 'active',
    u.created_at || new Date().toISOString(),
    u.updated_at || new Date().toISOString(),
    u.last_login_at || ''
  );
  if (u.status === 'disabled') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.user_id);
  }
}

export function createUser(input: {
  email: string;
  displayName: string;
  password: string;
  role: UserRole;
  allowedWebsites?: string[];
}): PublicUser {
  const email = (input.email || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Email không hợp lệ.');
  }
  const displayName = (input.displayName || '').trim() || email.split('@')[0];
  const role: UserRole = VALID_ROLES.has(input.role) ? input.role : 'editor';
  if (getUserRecordByEmail(email)) {
    throw new Error(`Email "${email}" đã tồn tại trong hệ thống.`);
  }
  const passwordHash = hashPassword(input.password);
  const allowedWebsites = Array.isArray(input.allowedWebsites)
    ? [...new Set(input.allowedWebsites.map((s) => String(s).trim()).filter(Boolean))]
    : [];
  const now = new Date().toISOString();
  const userId = `USR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  db.prepare(`
    INSERT INTO users (
      user_id, email, display_name, password_hash, role, allowed_websites_json, status,
      created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, '')
  `).run(userId, email, displayName, passwordHash, role, JSON.stringify(allowedWebsites), now, now);

  emitDbMutation({ entityType: 'user', entityKey: userId });
  return toPublicUser(getUserRecordById(userId)!);
}

export function bootstrapFirstAdmin(input: { email: string; displayName: string; password: string }): PublicUser {
  if (countUsers() > 0) {
    throw new Error('Hệ thống đã có tài khoản Admin. Vui lòng đăng nhập bằng tài khoản Admin để tạo thêm user.');
  }
  return createUser({
    email: input.email,
    displayName: input.displayName,
    password: input.password,
    role: 'admin',
    allowedWebsites: []
  });
}

export function updateUser(
  userId: string,
  patch: {
    displayName?: string;
    role?: UserRole;
    allowedWebsites?: string[];
    status?: 'active' | 'disabled';
    password?: string;
  }
): PublicUser {
  const existing = getUserRecordById(userId);
  if (!existing) throw new Error(`Không tìm thấy user "${userId}".`);

  const nextRole: UserRole = patch.role && VALID_ROLES.has(patch.role) ? patch.role : existing.role;
  const nextStatus: 'active' | 'disabled' =
    patch.status === 'disabled' ? 'disabled' : patch.status === 'active' ? 'active' : existing.status;

  // Guard: never allow disabling or demoting the last active Admin
  if (existing.role === 'admin' && existing.status === 'active' && (nextRole !== 'admin' || nextStatus !== 'active')) {
    const otherAdmins = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'active' AND user_id != ?")
      .get(userId) as { cnt: number };
    if (Number(otherAdmins?.cnt || 0) === 0) {
      throw new Error('Không thể khóa hoặc hạ quyền Admin cuối cùng của hệ thống.');
    }
  }

  const nextName = patch.displayName !== undefined ? patch.displayName.trim() || existing.display_name : existing.display_name;
  const nextAllowed =
    patch.allowedWebsites !== undefined
      ? JSON.stringify([...new Set(patch.allowedWebsites.map((s) => String(s).trim()).filter(Boolean))])
      : existing.allowed_websites_json;
  const nextHash = patch.password && patch.password.trim() ? hashPassword(patch.password.trim()) : existing.password_hash;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE users
    SET display_name = ?, role = ?, allowed_websites_json = ?, status = ?, password_hash = ?, updated_at = ?
    WHERE user_id = ?
  `).run(nextName, nextRole, nextAllowed, nextStatus, nextHash, now, userId);

  if (nextStatus === 'disabled' || (patch.password && patch.password.trim())) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  emitDbMutation({ entityType: 'user', entityKey: userId });
  return toPublicUser(getUserRecordById(userId)!);
}

export function deleteUser(userId: string): void {
  const existing = getUserRecordById(userId);
  if (!existing) return;
  if (existing.role === 'admin' && existing.status === 'active') {
    const otherAdmins = db
      .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND status = 'active' AND user_id != ?")
      .get(userId) as { cnt: number };
    if (Number(otherAdmins?.cnt || 0) === 0) {
      throw new Error('Không thể xóa Admin cuối cùng của hệ thống.');
    }
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  db.prepare('DELETE FROM users WHERE user_id = ?').run(userId);
  emitDbMutation({ entityType: 'user', entityKey: userId, deleted: true });
}

export function loginWithPassword(
  email: string,
  password: string,
  userAgent = ''
): { token: string; user: PublicUser } {
  const rec = getUserRecordByEmail(email);
  if (!rec || !verifyPassword(password, rec.password_hash)) {
    throw new Error('Email hoặc mật khẩu không chính xác.');
  }
  if (rec.status === 'disabled') {
    throw new Error('Tài khoản này đã bị khóa bởi Quản trị viên.');
  }
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);

  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)').run(
    token,
    rec.user_id,
    now.toISOString(),
    expires.toISOString(),
    userAgent.slice(0, 200)
  );
  db.prepare('UPDATE users SET last_login_at = ? WHERE user_id = ?').run(now.toISOString(), rec.user_id);

  return { token, user: toPublicUser(getUserRecordById(rec.user_id)!) };
}

export function getSessionUser(token: string): PublicUser | null {
  const clean = (token || '').trim();
  if (!clean) return null;
  const sess = db
    .prepare('SELECT token, user_id, expires_at FROM sessions WHERE token = ?')
    .get(clean) as { token: string; user_id: string; expires_at: string } | undefined;
  if (!sess) return null;
  if (sess.expires_at && new Date(sess.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(clean);
    return null;
  }
  const rec = getUserRecordById(sess.user_id);
  if (!rec || rec.status === 'disabled') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(clean);
    return null;
  }
  return toPublicUser(rec);
}

export function logoutSession(token: string): void {
  const clean = (token || '').trim();
  if (!clean) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(clean);
}

export function canAccessWebsite(user: PublicUser | null, websiteId: string): boolean {
  if (!user) return true; // Legacy open mode when auth not yet enabled
  if (user.role === 'admin') return true;
  if (!user.allowed_websites || user.allowed_websites.length === 0) return true;
  return user.allowed_websites.includes(websiteId);
}

export function formatActorLabel(user: PublicUser | null): string {
  if (!user) return 'Admin (Local)';
  return `${user.display_name} (${user.email})`;
}

export function recordAuditLog(input: {
  actor: PublicUser | null;
  action: string;
  entityType?: string;
  entityId?: string;
  websiteId?: string;
  summary: string;
  changes?: Record<string, unknown>;
}): AuditLogRecord {
  const logId = `LOG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  const actorId = input.actor?.user_id || 'local-admin';
  const actorName = input.actor?.display_name || 'Admin (Local)';
  const actorEmail = input.actor?.email || '';
  const actorRole = input.actor?.role || 'admin';
  const changesJson = JSON.stringify(input.changes || {});

  db.prepare(`
    INSERT INTO audit_logs (
      log_id, actor_id, actor_name, actor_email, actor_role, action,
      entity_type, entity_id, website_id, summary, changes_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    logId,
    actorId,
    actorName,
    actorEmail,
    actorRole,
    input.action,
    input.entityType || '',
    input.entityId || '',
    input.websiteId || '',
    input.summary,
    changesJson,
    now
  );

  emitDbMutation({ entityType: 'audit_log', entityKey: logId });
  return {
    log_id: logId,
    actor_id: actorId,
    actor_name: actorName,
    actor_email: actorEmail,
    actor_role: actorRole,
    action: input.action,
    entity_type: input.entityType || '',
    entity_id: input.entityId || '',
    website_id: input.websiteId || '',
    summary: input.summary,
    changes_json: changesJson,
    created_at: now
  };
}

export function upsertAuditLogFromSync(log: AuditLogRecord): void {
  if (!log?.log_id) return;
  db.prepare(`
    INSERT OR IGNORE INTO audit_logs (
      log_id, actor_id, actor_name, actor_email, actor_role, action,
      entity_type, entity_id, website_id, summary, changes_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    log.log_id,
    log.actor_id || '',
    log.actor_name || '',
    log.actor_email || '',
    log.actor_role || '',
    log.action || '',
    log.entity_type || '',
    log.entity_id || '',
    log.website_id || '',
    log.summary || '',
    log.changes_json || '{}',
    log.created_at || new Date().toISOString()
  );
}

export function listAuditLogs(filter?: {
  actorId?: string;
  websiteId?: string;
  action?: string;
  search?: string;
  limit?: number;
}): AuditLogRecord[] {
  const clauses: string[] = [];
  const params: Array<string | number> = [];

  if (filter?.actorId) {
    clauses.push('actor_id = ?');
    params.push(filter.actorId);
  }
  if (filter?.websiteId) {
    clauses.push('website_id = ?');
    params.push(filter.websiteId);
  }
  if (filter?.action) {
    clauses.push('action = ?');
    params.push(filter.action);
  }
  if (filter?.search && filter.search.trim()) {
    const q = `%${filter.search.trim().toLowerCase()}%`;
    clauses.push('(LOWER(summary) LIKE ? OR LOWER(actor_name) LIKE ? OR LOWER(actor_email) LIKE ? OR LOWER(entity_id) LIKE ?)');
    params.push(q, q, q, q);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(filter?.limit) || 200, 1), 1000);
  params.push(limit);

  return db
    .prepare(`SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT ?`)
    .all(...params) as unknown as AuditLogRecord[];
}
