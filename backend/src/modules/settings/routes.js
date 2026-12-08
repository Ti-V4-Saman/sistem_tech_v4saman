import { Router } from 'express';
import { query } from '../../db/pool.js';
import { asyncHandler, created, HttpError, ok } from '../../utils/http.js';
import { authenticate, requirePermission, requireAdmin } from '../../middleware/auth.js';
import { createId } from '../../utils/id.js';

export const settingsRoutes = Router();
settingsRoutes.use(authenticate, requireAdmin);

// Static allowlisted SQL statements per configuration type (prevents SQL injection)
const TABLE_QUERIES = {
  squads: {
    list: 'SELECT id, name, slug, created_at, updated_at FROM teams WHERE organization_id = ? ORDER BY name ASC',
    findDup: 'SELECT id FROM teams WHERE organization_id = ? AND slug = ? LIMIT 1',
    findDupExcludingId: 'SELECT id FROM teams WHERE organization_id = ? AND slug = ? AND id != ? LIMIT 1',
    insert: 'INSERT INTO teams (id, organization_id, name, slug) VALUES (?, ?, ?, ?)',
    findById: 'SELECT id, name, slug, created_at, updated_at FROM teams WHERE id = ? AND organization_id = ? LIMIT 1',
    update: 'UPDATE teams SET name = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?',
    remove: 'DELETE FROM teams WHERE id = ? AND organization_id = ?',
  },
  cargos: {
    list: 'SELECT id, name, slug, created_at, updated_at FROM job_roles WHERE organization_id = ? ORDER BY name ASC',
    findDup: 'SELECT id FROM job_roles WHERE organization_id = ? AND slug = ? LIMIT 1',
    findDupExcludingId: 'SELECT id FROM job_roles WHERE organization_id = ? AND slug = ? AND id != ? LIMIT 1',
    insert: 'INSERT INTO job_roles (id, organization_id, name, slug) VALUES (?, ?, ?, ?)',
    findById: 'SELECT id, name, slug, created_at, updated_at FROM job_roles WHERE id = ? AND organization_id = ? LIMIT 1',
    update: 'UPDATE job_roles SET name = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?',
    remove: 'DELETE FROM job_roles WHERE id = ? AND organization_id = ?',
  },
  senioridades: {
    list: 'SELECT id, name, slug, created_at, updated_at FROM seniorities WHERE organization_id = ? ORDER BY name ASC',
    findDup: 'SELECT id FROM seniorities WHERE organization_id = ? AND slug = ? LIMIT 1',
    findDupExcludingId: 'SELECT id FROM seniorities WHERE organization_id = ? AND slug = ? AND id != ? LIMIT 1',
    insert: 'INSERT INTO seniorities (id, organization_id, name, slug) VALUES (?, ?, ?, ?)',
    findById: 'SELECT id, name, slug, created_at, updated_at FROM seniorities WHERE id = ? AND organization_id = ? LIMIT 1',
    update: 'UPDATE seniorities SET name = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?',
    remove: 'DELETE FROM seniorities WHERE id = ? AND organization_id = ?',
  },
  areas: {
    list: 'SELECT id, name, slug, created_at, updated_at FROM areas WHERE organization_id = ? ORDER BY name ASC',
    findDup: 'SELECT id FROM areas WHERE organization_id = ? AND slug = ? LIMIT 1',
    findDupExcludingId: 'SELECT id FROM areas WHERE organization_id = ? AND slug = ? AND id != ? LIMIT 1',
    insert: 'INSERT INTO areas (id, organization_id, name, slug) VALUES (?, ?, ?, ?)',
    findById: 'SELECT id, name, slug, created_at, updated_at FROM areas WHERE id = ? AND organization_id = ? LIMIT 1',
    update: 'UPDATE areas SET name = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?',
    remove: 'DELETE FROM areas WHERE id = ? AND organization_id = ?',
  },
  'business-units': {
    list: 'SELECT id, name, slug, created_at, updated_at FROM business_units WHERE organization_id = ? ORDER BY name ASC',
    findDup: 'SELECT id FROM business_units WHERE organization_id = ? AND slug = ? LIMIT 1',
    findDupExcludingId: 'SELECT id FROM business_units WHERE organization_id = ? AND slug = ? AND id != ? LIMIT 1',
    insert: 'INSERT INTO business_units (id, organization_id, name, slug) VALUES (?, ?, ?, ?)',
    findById: 'SELECT id, name, slug, created_at, updated_at FROM business_units WHERE id = ? AND organization_id = ? LIMIT 1',
    update: 'UPDATE business_units SET name = ?, slug = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND organization_id = ?',
    remove: 'DELETE FROM business_units WHERE id = ? AND organization_id = ?',
  },
};

// Middleware to resolve allowlisted queries from path param
function resolveTable(req, res, next) {
  const queries = TABLE_QUERIES[req.params.type];
  if (!queries) {
    return next(new HttpError(404, 'Tipo de configuração inválido.'));
  }
  req.tableQueries = queries;
  next();
}

// GET all items of a type
settingsRoutes.get('/:type', requirePermission('users.view'), resolveTable, asyncHandler(async (req, res) => {
  const { rows } = await query(req.tableQueries.list, [req.user.organization_id]);
  ok(res, { data: rows });
}));

// POST create a new item
settingsRoutes.post('/:type', requirePermission('users.create'), resolveTable, asyncHandler(async (req, res) => {
  const { name, slug } = req.body || {};
  if (!name) throw new HttpError(400, 'Name is required.');

  // Slugify if not provided
  const itemSlug = slug || String(name)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');

  // Check uniqueness of slug
  const dupCheck = await query(req.tableQueries.findDup, [req.user.organization_id, itemSlug]);
  if (dupCheck.rows[0]) {
    throw new HttpError(400, `Item com o slug "${itemSlug}" já existe.`);
  }

  const id = createId();
  await query(req.tableQueries.insert, [id, req.user.organization_id, name, itemSlug]);

  const { rows } = await query(req.tableQueries.findById, [id, req.user.organization_id]);
  created(res, rows[0]);
}));

// PATCH update an item
settingsRoutes.patch('/:type/:id', requirePermission('users.update'), resolveTable, asyncHandler(async (req, res) => {
  const { name, slug } = req.body || {};

  const current = await query(req.tableQueries.findById, [req.params.id, req.user.organization_id]);
  if (!current.rows[0]) throw new HttpError(404, 'Item não encontrado.');
  const previous = current.rows[0];

  const nextName = name ?? previous.name;
  const nextSlug = slug ?? previous.slug;

  // Check unique slug if changed
  if (nextSlug !== previous.slug) {
    const dupCheck = await query(
      req.tableQueries.findDupExcludingId,
      [req.user.organization_id, nextSlug, req.params.id]
    );
    if (dupCheck.rows[0]) {
      throw new HttpError(400, `Item com o slug "${nextSlug}" já existe.`);
    }
  }

  await query(req.tableQueries.update, [nextName, nextSlug, req.params.id, req.user.organization_id]);

  const { rows } = await query(req.tableQueries.findById, [req.params.id, req.user.organization_id]);
  ok(res, rows[0]);
}));

// DELETE an item
settingsRoutes.delete('/:type/:id', requirePermission('users.disable'), resolveTable, asyncHandler(async (req, res) => {
  const current = await query(req.tableQueries.findById, [req.params.id, req.user.organization_id]);
  if (!current.rows[0]) throw new HttpError(404, 'Item não encontrado.');

  await query(req.tableQueries.remove, [req.params.id, req.user.organization_id]);
  ok(res, { ok: true });
}));
